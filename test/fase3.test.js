'use strict';
// Control del equipo: pase para volver a entrar tras reiniciar, permisos de las órdenes y Wake-on-LAN.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), dgram = require('node:dgram');
const { createIdentity, loadIdentity, deriveNetKey } = require('../src/channel');
const { HostServer, ViewerSession, PasswordGate } = require('../src/sessions');
const { Discovery, macs } = require('../src/discovery');

const KEY = deriveNetKey('clave-fase3-123456');
const me = loadIdentity(createIdentity()), other = loadIdentity(createIdentity());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function host(t, over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-f3-')), id = loadIdentity(createIdentity());
  const events = [];
  let approve = { control: true, clipboard: false, files: false };
  const deps = {
    password: () => null, allowApproval: () => true, gate: new PasswordGate(), unattendedPerms: () => ({}),
    askApproval: () => ({ cancel() {}, result: Promise.resolve(approve) }), injector: { handle() {}, release() {} }, screens: () => [],
    downloadsDir: () => dir, audit: () => {}, caps: () => ({ power: ['restart'], privacy: true, reconnect: true }), ...over,
  };
  const s = new HostServer({ identity: id, netKey: KEY, name: 'H', deps });
  s.on('session', (x) => { x.start(); x.on('power', (a) => events.push(['power', a])); x.on('privacy', (on) => events.push(['privacy', on])); });
  const port = await s.listen(0, '127.0.0.1');
  t.after(() => { s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { s, port, events, setApprove: (p) => { approve = p; } };
}
const connect = (h, identity = me) => ViewerSession.connect({ host: '127.0.0.1', port: h.port, identity, netKey: KEY, name: 'V', downloadsDir: () => os.tmpdir(), acceptFile: () => false });
async function viaAsk(h, identity) {
  const v = await connect(h, identity);
  const g = new Promise((r) => v.once('granted', r));
  v.once('welcome', () => v.ask());
  v.start();
  return { v, granted: await g };
}

test('las órdenes de equipo y la privacidad solo con permiso de ratón y teclado', async (t) => {
  const h = await host(t);
  h.setApprove({ control: false, clipboard: true, files: true });
  const a = await viaAsk(h);
  a.v.send({ t: 'power', a: 'restart' });
  a.v.send({ t: 'privacy', on: true });
  await wait(200);
  assert.deepEqual(h.events, []);
  a.v.end();
  h.setApprove({ control: true, clipboard: false, files: false });
  const b = await viaAsk(h);
  assert.deepEqual(b.granted.caps, { power: ['restart'], privacy: true, reconnect: true });
  b.v.send({ t: 'power', a: 'restart' });
  b.v.send({ t: 'privacy', on: true });
  await wait(200);
  assert.deepEqual(h.events, [['power', 'restart'], ['privacy', true]]);
  b.v.end();
});

test('el pase para volver a entrar vale una vez, para el mismo equipo y con los mismos permisos', async (t) => {
  // Pase como lo guarda el núcleo: solo para "me".
  const store = new Map([[me.id, { token: 'pase-bueno', perms: { control: true, clipboard: false, files: true } }]]);
  const h = await host(t, {
    allowApproval: () => false, // nadie delante: sin pase no se entra
    resume: (peer, token) => { const r = store.get(peer); if (!r || r.token !== token) return null; store.delete(peer); return r.perms; },
  });
  const tryResume = async (identity, token) => {
    const v = await connect(h, identity);
    const r = new Promise((res) => { v.once('granted', (m) => res(m)); v.once('denied', (x) => res('denied:' + x)); });
    v.once('welcome', () => v.resume(token));
    v.start();
    const out = await r;
    v.end();
    return out;
  };
  assert.equal(await tryResume(other, 'pase-bueno'), 'denied:resume_failed'); // otro equipo con el mismo pase
  assert.equal(await tryResume(me, 'pase-malo'), 'denied:resume_failed');
  const ok = await tryResume(me, 'pase-bueno');
  assert.deepEqual(ok.perms, { control: true, clipboard: false, files: true });
  assert.equal(await tryResume(me, 'pase-bueno'), 'denied:resume_failed'); // ya usado
});

test('el equipo controlado entrega el pase y el visor lo recibe', async (t) => {
  const h = await host(t);
  let session;
  h.s.on('session', (x) => { session = x; });
  const { v } = await viaAsk(h);
  const got = new Promise((r) => v.once('resume-token', r));
  session.sendResume('pase-123');
  assert.equal(await got, 'pase-123');
  v.end();
});

test('Wake-on-LAN: paquete mágico correcto a todas las redes', async (t) => {
  assert.ok(Array.isArray(macs()));
  const d = new Discovery({ netKey: KEY, id: '123456789', name: 'x', port: 1, udpPort: 0, silent: true });
  const sent = [];
  d.sock = { send: (buf, port, addr) => sent.push({ buf, port, addr }) };
  d.wake(['aa:bb:cc:dd:ee:ff', 'no-es-una-mac']);
  assert.ok(sent.length > 0);
  const p = sent[0].buf;
  assert.equal(p.length, 102);
  assert.deepEqual([...p.subarray(0, 6)], [255, 255, 255, 255, 255, 255]);
  for (let i = 0; i < 16; i++) assert.equal(p.subarray(6 + i * 6, 12 + i * 6).toString('hex'), 'aabbccddeeff');
  assert.ok(sent.every((x) => x.buf.equals(p)), 'la dirección no válida se ignora');
  assert.ok(sent.some((x) => x.port === 9) && sent.some((x) => x.addr === '255.255.255.255'));
  void dgram; void t;
});
