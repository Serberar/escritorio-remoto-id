'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { Updater, verifyManifest, compareVersions } = require('../src/updater');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PUB = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const APP = 'com.prueba.app';
const payload = crypto.randomBytes(300_000);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function manifest(over = {}, key = privateKey) {
  const body = Buffer.from(JSON.stringify({ appId: APP, version: '1.2.0', files: { installer: { name: 'setup.exe', sha256: sha(payload), size: payload.length } }, ...over }));
  return { body, sig: crypto.sign(null, body, key).toString('base64') };
}

/** Servidor de pruebas: sirve lo que haya en routes. */
async function serve(routes) {
  const srv = http.createServer((req, res) => {
    const r = routes[req.url];
    if (r === undefined) { res.statusCode = 404; return res.end(); }
    res.end(r);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { srv, base: `http://127.0.0.1:${srv.address().port}` };
}
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rd-upd-'));
const updater = (base, over = {}) => new Updater({ repo: 'x/y', publicKey: PUB, appId: APP, current: '1.1.0', kind: 'installer', dir: dir(), fetch, base, ...over });

test('versiones', () => {
  assert.equal(compareVersions('1.2.10', '1.2.9'), 1);
  assert.equal(compareVersions('1.2', '1.2.0'), 0);
  assert.equal(compareVersions('0.9.9', '1.0.0'), -1);
});

test('manifiesto: firma, programa y versión', () => {
  const ok = manifest();
  assert.equal(verifyManifest({ ...ok, publicKey: PUB, appId: APP, current: '1.1.0' }).newer, true);
  assert.equal(verifyManifest({ ...ok, publicKey: PUB, appId: APP, current: '1.2.0' }).newer, false); // nada de volver atrás
  const tampered = Buffer.from(ok.body.toString().replace('1.2.0', '9.9.9'));
  assert.throws(() => verifyManifest({ body: tampered, sig: ok.sig, publicKey: PUB, appId: APP, current: '1.0.0' }), /bad_signature/);
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  assert.throws(() => verifyManifest({ ...manifest({}, other), publicKey: PUB, appId: APP, current: '1.0.0' }), /bad_signature/);
  assert.throws(() => verifyManifest({ ...manifest({ appId: 'otro' }), publicKey: PUB, appId: APP, current: '1.0.0' }), /other_app/);
  assert.throws(() => verifyManifest({ ...manifest({ files: { installer: { name: '../x.exe', sha256: sha(payload), size: 1 } } }), publicKey: PUB, appId: APP, current: '1.0.0' }), /bad_manifest/);
  assert.throws(() => verifyManifest({ body: ok.body, sig: 'basura', publicKey: PUB, appId: APP, current: '1.0.0' }), /bad_signature/);
});

test('descarga y comprueba la versión nueva', async () => {
  const m = manifest();
  const { srv, base } = await serve({ '/latest.json': m.body, '/latest.json.sig': m.sig, '/setup.exe': payload });
  try {
    const u = updater(base);
    assert.equal(await u.check(), true);
    assert.equal(u.state, 'ready');
    assert.deepEqual(fs.readFileSync(u.ready.file), payload);
    assert.equal(await u.verifyReady(), true);
    fs.appendFileSync(u.ready.file, 'x'); // alguien lo toca después de descargarlo
    assert.equal(await u.verifyReady(), false);
  } finally { srv.close(); }
});

test('sin versión nueva, sin publicaciones o para otro tipo de instalación no descarga', async () => {
  const m = manifest();
  const { srv, base } = await serve({ '/latest.json': m.body, '/latest.json.sig': m.sig, '/setup.exe': payload });
  const empty = await serve({});
  try {
    assert.equal(await updater(base, { current: '1.2.0' }).check(), false);
    assert.equal(await updater(base, { kind: 'portable' }).check(), false);
    assert.equal(await updater(empty.base).check(), false);
  } finally { srv.close(); empty.srv.close(); }
});

test('rechaza archivo cambiado, manifiesto sin firma o firma falsa', async () => {
  const m = manifest();
  const evil = Buffer.from(payload); evil[10] ^= 1;
  const cases = [
    [{ '/latest.json': m.body, '/latest.json.sig': m.sig, '/setup.exe': evil }, /bad_hash/],
    [{ '/latest.json': m.body, '/latest.json.sig': m.sig, '/setup.exe': Buffer.concat([payload, Buffer.from('extra')]) }, /too_big/],
    [{ '/latest.json': m.body, '/setup.exe': payload }, /bad_signature/],
    [{ '/latest.json': m.body, '/latest.json.sig': manifest({}, crypto.generateKeyPairSync('ed25519').privateKey).sig, '/setup.exe': payload }, /bad_signature/],
  ];
  for (const [routes, why] of cases) {
    const { srv, base } = await serve(routes);
    try {
      const u = updater(base);
      await assert.rejects(u.check(), why);
      assert.equal(u.ready, null);
      assert.deepEqual(fs.readdirSync(u.dir).filter((f) => f.endsWith('.exe')), []); // no queda nada que se pueda ejecutar
    } finally { srv.close(); }
  }
});

test('la clave pública del programa es válida', () => {
  const brand = require('../branding/branding.json');
  assert.ok(brand.updateRepo && /^[\w.-]+\/[\w.-]+$/.test(brand.updateRepo));
  assert.equal(crypto.createPublicKey({ key: Buffer.from(brand.updateKey, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyType, 'ed25519');
});

test('dos búsquedas a la vez (la automática y la pedida a mano) comparten una sola descarga', async () => {
  const m = manifest();
  let gets = 0;
  const { srv, base } = await serve({ '/latest.json': m.body, '/latest.json.sig': m.sig, '/setup.exe': payload });
  try {
    const u = updater(base, { fetch: (url) => { if (url.endsWith('setup.exe')) gets++; return fetch(url); } });
    const [a, b] = await Promise.all([u.check(), u.check()]);
    assert.equal(a, true); assert.equal(b, true);
    assert.equal(gets, 1);
    assert.equal(await u.check(), true); // ya lista: no vuelve a descargar
    assert.equal(gets, 1);
  } finally { srv.close(); }
});
