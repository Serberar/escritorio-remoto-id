'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const { RpcServer, RpcClient, Wire } = require('../src/rpc');

/** Núcleo falso con unos pocos métodos. */
function fakeCore() {
  const c = new EventEmitter();
  c.calls = [];
  c.state = async () => ({ id: '123456789' });
  c.viewerOpen = async () => 7;
  c.viewerClose = async (vid) => { c.calls.push(['close', vid]); };
  c.shutdown = async () => { c.calls.push(['shutdown']); };
  return c;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function setup() {
  const core = fakeCore(), srv = new RpcServer(core, { token: 'clave-buena-123' });
  const port = await srv.listen();
  return { core, srv, port };
}

test('con la clave buena: llamadas, avisos, imágenes y peticiones a la interfaz', async () => {
  const { core, srv, port } = await setup();
  const asked = [];
  const cli = new RpcClient({ find: () => ({ port, token: 'clave-buena-123' }), ui: { askFile: async (vid, f) => { asked.push([vid, f.name]); return true; } } }).start();
  try {
    await new Promise((r) => cli.once('link', r));
    assert.deepEqual(await cli.state(), { id: '123456789' });
    const got = new Promise((r) => cli.once('viewer', r));
    core.emit('viewer', { vid: 1, k: 'status' });
    assert.deepEqual(await got, { vid: 1, k: 'status' });
    const vid = await cli.viewerOpen('x');
    const frame = new Promise((r) => cli.once('frame', (v, b) => r([v, b.toString()])));
    core.emit('frame', vid, Buffer.from('imagen'));
    core.emit('frame', 99, Buffer.from('de otro')); // visor que no es suyo: no le llega
    assert.deepEqual(await frame, [7, 'imagen']);
    assert.equal(await core.ui.askFile(vid, { name: 'a.txt' }), true);
    assert.equal(await core.ui.askFile(99, { name: 'b.txt' }), false);
    assert.deepEqual(asked, [[7, 'a.txt']]);
  } finally { cli.stop(); srv.close(); }
  await wait(100);
  assert.deepEqual(core.calls, [['close', 7]]); // al irse la interfaz se cierran sus visores
});

test('sin la clave buena no se atiende nada', async () => {
  const { srv, port } = await setup();
  try {
    const sock = net.connect(port, '127.0.0.1');
    const wire = new Wire(sock);
    await new Promise((r) => sock.once('connect', r));
    const closed = new Promise((r) => wire.once('close', r));
    let answer = null;
    wire.on('json', (m) => { answer = m; });
    wire.json({ hello: 'clave-mala-1234', v: 1 });
    wire.json({ c: 1, m: 'state', a: [] });
    await closed;
    assert.equal(answer, null);
  } finally { srv.close(); }
});

test('solo se atienden los métodos de la lista', async () => {
  const { core, srv, port } = await setup();
  const sock = net.connect(port, '127.0.0.1');
  const wire = new Wire(sock);
  try {
    await new Promise((r) => sock.once('connect', r));
    const msgs = [];
    wire.on('json', (m) => msgs.push(m));
    wire.json({ hello: 'clave-buena-123', v: 1 });
    wire.json({ c: 1, m: 'shutdown', a: [] });
    wire.json({ c: 2, m: 'constructor', a: [] });
    await wait(150);
    assert.deepEqual(msgs.filter((m) => m.r).map((m) => m.e), ['no permitido', 'no permitido']);
    assert.deepEqual(core.calls, []);
  } finally { wire.close(); srv.close(); }
});
