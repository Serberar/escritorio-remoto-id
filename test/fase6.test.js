'use strict';
// Administración y seguridad: lista de equipos autorizados y doble factor tras la contraseña.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { createIdentity, loadIdentity, deriveNetKey } = require('../src/channel');
const { HostServer, ViewerSession, PasswordGate, makePassword } = require('../src/sessions');
const totp = require('../src/totp');

const KEY = deriveNetKey('clave-fase6-123456');
const me = loadIdentity(createIdentity()), other = loadIdentity(createIdentity());

async function host(t, over) {
  const id = loadIdentity(createIdentity()), audit = [];
  const deps = {
    password: () => null, allowApproval: () => true, gate: new PasswordGate(), unattendedPerms: () => ({ control: true, clipboard: true, files: true }),
    askApproval: () => ({ cancel() {}, result: Promise.resolve({ control: true }) }), injector: { handle() {}, release() {} }, screens: () => [],
    downloadsDir: () => os.tmpdir(), audit: (e, d) => audit.push({ e, ...d }), ...over,
  };
  const s = new HostServer({ identity: id, netKey: KEY, name: 'H', deps });
  const port = await s.listen(0, '127.0.0.1');
  t.after(() => s.close());
  return { port, audit };
}
const connect = (h, identity = me) => ViewerSession.connect({ host: '127.0.0.1', port: h.port, identity, netKey: KEY, name: 'V', downloadsDir: () => os.tmpdir(), acceptFile: () => false });
/** Espera el primer desenlace: welcome, granted, denied, otp o cierre. */
const next = (v, names) => new Promise((r) => { for (const n of names) v.once(n, (x) => r([n, x])); });

test('lista de equipos autorizados: el que no está no puede ni pedir acceso', async (t) => {
  const h = await host(t, { allowedPeer: (id) => id === me.id });
  const bad = await connect(h, other);
  const outcome = next(bad, ['welcome', 'denied', 'close']);
  bad.start();
  assert.deepEqual((await outcome)[0], 'denied');
  assert.ok(h.audit.some((a) => a.e === 'not_allowed' && a.peer === other.id));
  const good = await connect(h, me);
  const w = next(good, ['welcome', 'denied']);
  good.start();
  assert.equal((await w)[0], 'welcome');
  good.end();
});

test('doble factor: con la contraseña sola no se entra; con el código, sí; un código malo se rechaza', async (t) => {
  const pw = await makePassword('Clave-Segura-2026'), secret = totp.newSecret();
  let last = -1;
  const h = await host(t, {
    password: () => pw, allowApproval: () => false, totp: () => true,
    checkTotp: (c) => { const n = totp.verify(secret, c, last); if (n === null) return false; last = n; return true; },
  });
  const v = await connect(h);
  v.once('welcome', () => v.password('Clave-Segura-2026'));
  const first = next(v, ['otp', 'granted', 'denied']);
  v.start();
  assert.equal((await first)[0], 'otp', 'tras la contraseña pide el código');
  const bad = next(v, ['granted', 'denied']);
  v.otp('000000');
  assert.deepEqual(await bad, ['denied', 'bad_otp']);
  assert.ok(h.audit.some((a) => a.e === 'bad_otp'));
  // Un código malo no gasta el paso: se vuelve a dar la contraseña y el código bueno.
  v.password('Clave-Segura-2026');
  await new Promise((r) => v.once('otp', r));
  const ok = next(v, ['granted', 'denied']);
  v.otp(totp.code(secret, totp.counterAt(Date.now())));
  const [what, m] = await ok;
  assert.equal(what, 'granted');
  assert.deepEqual(m.perms, { control: true, clipboard: true, files: true });
  v.end();
});
