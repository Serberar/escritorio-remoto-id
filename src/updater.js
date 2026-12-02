'use strict';
/**
 * Actualizaciones automáticas.
 *
 *  - Cada versión publicada lleva un latest.json (qué versión es y la huella sha256 de cada archivo) y su firma
 *    Ed25519 en latest.json.sig. La clave privada solo la tiene quien publica; el programa lleva la pública.
 *    Sin firma válida no se descarga nada, y lo descargado se comprueba contra la huella antes de usarlo.
 *  - Solo se acepta una versión mayor que la actual: no se puede forzar una vuelta atrás.
 *  - No sabe nada de Electron: recibe fetch y decide main.js cuándo aplicar.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const MAX_MANIFEST = 64 * 1024, MAX_FILE = 400 * 1024 * 1024;
const FIRST = 2 * 60_000, EVERY = 6 * 3600_000, RETRY = 30 * 60_000;

/** -1, 0 o 1. Solo números separados por puntos ("1.2.10" > "1.2.9"). */
function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}
const VERSION = /^\d{1,5}(\.\d{1,5}){1,3}$/;
const NAME = /^[\w.-]{1,120}$/;

/** Comprueba firma y contenido del manifiesto. Devuelve el manifiesto o lanza con el motivo. */
function verifyManifest({ body, sig, publicKey, appId, current }) {
  const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
  const signature = Buffer.from(String(sig).trim(), 'base64');
  if (signature.length !== 64 || !crypto.verify(null, body, key, signature)) throw new Error('bad_signature');
  const m = JSON.parse(body.toString('utf8'));
  if (m.appId !== appId) throw new Error('other_app');
  if (!VERSION.test(m.version)) throw new Error('bad_manifest');
  for (const f of Object.values(m.files || {})) {
    if (!NAME.test(f?.name) || !/^[0-9a-f]{64}$/.test(f.sha256) || !(f.size > 0 && f.size <= MAX_FILE)) throw new Error('bad_manifest');
  }
  m.newer = compareVersions(m.version, current) > 0;
  return m;
}

async function sha256File(file) {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

/** eventos: change() cuando cambia state. state: idle | checking | downloading | ready | error */
class Updater extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.repo        "usuario/repositorio" de GitHub con las versiones
   * @param {string} o.publicKey   clave pública Ed25519 (SPKI DER en base64)
   * @param {string} o.appId
   * @param {string} o.current     versión instalada
   * @param {'installer'|'portable'} o.kind
   * @param {string} o.dir         carpeta para las descargas
   * @param {Function} o.fetch
   * @param {string} [o.base]      solo pruebas: sustituye a GitHub
   * @param {number} [o.first]     espera antes de la primera comprobación
   */
  constructor(o) {
    super();
    Object.assign(this, o);
    this.state = 'idle';
    this.ready = null; // { version, file }
  }
  url(name, version) {
    if (this.base) return `${this.base}/${name}`;
    const r = `https://github.com/${this.repo}/releases`;
    return version ? `${r}/download/v${version}/${name}` : `${r}/latest/download/${name}`;
  }
  start() {
    this.timer = setTimeout(() => this._loop(), this.first ?? FIRST);
    return this;
  }
  stop() { clearTimeout(this.timer); this.stopped = true; }
  async _loop() {
    let wait = EVERY;
    try { await this.check(); } catch (e) { this.error = e.message; this._set('error'); this.emit('problem', e); wait = RETRY; }
    if (!this.stopped && !this.ready) this.timer = setTimeout(() => this._loop(), wait);
  }
  _set(s) { if (this.state !== s) { this.state = s; this.emit('change'); } }

  async _get(url, limit) {
    const res = await this.fetch(url);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('http_' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > limit) throw new Error('too_big');
    return buf;
  }
  /**
   * Busca una versión nueva y, si la hay, la descarga y la deja lista. Devuelve true si hay algo que aplicar.
   * Si ya hay una búsqueda en marcha (la automática o la pedida a mano), se espera a esa.
   */
  check() {
    if (this.ready) return Promise.resolve(true);
    this.inflight ??= this._check().finally(() => { this.inflight = null; });
    return this.inflight;
  }
  async _check() {
    this._set('checking');
    const body = await this._get(this.url('latest.json'), MAX_MANIFEST);
    if (!body) { this._set('idle'); return false; } // aún no hay versiones publicadas
    const sig = await this._get(this.url('latest.json.sig'), 1024);
    if (!sig) throw new Error('bad_signature');
    const m = verifyManifest({ body, sig, publicKey: this.publicKey, appId: this.appId, current: this.current });
    const f = m.files?.[this.kind];
    if (!m.newer || !f) { this._set('idle'); return false; }
    this.version = m.version;
    this._set('downloading');
    fs.mkdirSync(this.dir, { recursive: true });
    for (const old of fs.readdirSync(this.dir)) fs.rmSync(path.join(this.dir, old), { force: true, recursive: true });
    const file = path.join(this.dir, f.name), part = file + '.part';
    await this._download(this.url(f.name, m.version), part, f);
    fs.renameSync(part, file);
    this.ready = { version: m.version, file, sha256: f.sha256 };
    this._set('ready');
    return true;
  }
  async _download(url, file, f) {
    const res = await this.fetch(url);
    if (!res.ok || !res.body) throw new Error('http_' + res.status);
    const hash = crypto.createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        if (size > f.size) return cb(new Error('too_big'));
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(file));
      if (size !== f.size || hash.digest('hex') !== f.sha256) throw new Error('bad_hash');
    } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  }
  /** Vuelve a comprobar el archivo justo antes de usarlo. */
  async verifyReady() {
    if (!this.ready) return false;
    try { return (await sha256File(this.ready.file)) === this.ready.sha256; } catch { return false; }
  }
}

module.exports = { Updater, verifyManifest, compareVersions, sha256File };
