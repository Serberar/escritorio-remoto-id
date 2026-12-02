'use strict';
/**
 * Canal local entre la interfaz (usuario) y el núcleo (SYSTEM, lanzado por el servicio).
 *
 *  - TCP solo en 127.0.0.1. El primer mensaje de la interfaz es la clave que el núcleo deja en un archivo que solo
 *    pueden leer el usuario de la sesión, SYSTEM y los administradores. Sin ella se corta.
 *  - Tramas: [longitud u32][tipo u8][datos]. Tipo 0: JSON. Tipo 1: imagen del visor ([vid u32][imagen]).
 *  - JSON: { c, m, a } llamada; { r, v } o { r, e } respuesta; { ev, a } aviso. Llaman los dos lados.
 */
const crypto = require('node:crypto');
const net = require('node:net');
const { EventEmitter } = require('node:events');

const MAX = 64 * 1024 * 1024;
const VERSION = 1;
/** Lo que la interfaz puede pedir al núcleo. Nada más se atiende. */
const CORE_METHODS = new Set([
  'state', 'checkTarget', 'viewerOpen', 'viewerClose', 'viewerFocus', 'viewerAsk', 'viewerPassword', 'viewerMsg', 'viewerSendFiles', 'viewerConnect', 'viewerFsList', 'viewerFsGet', 'viewerFsPut',
  'hostDecide', 'hostEnd', 'hostPerm', 'hostSay', 'hostSendFiles', 'setPassword', 'setSettings', 'setTheme', 'setAlias', 'forget', 'wake', 'totpSetup', 'totpConfirm', 'totpDisable', 'auditAll', 'viewerOtp', 'updateCheck', 'updateApply',
]);
/** Avisos del núcleo que se reenvían a la interfaz. */
const CORE_EVENTS = ['state', 'viewer', 'host-chat', 'host-file', 'attention'];

/** Une un socket con tramas; emite 'json' y 'frame'. */
class Wire extends EventEmitter {
  constructor(sock) {
    super();
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    sock.setNoDelay(true);
    sock.on('data', (d) => this._data(d));
    sock.on('close', () => this.emit('close'));
    sock.on('error', () => {});
  }
  _data(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.buf.length >= 5) {
      const len = this.buf.readUInt32BE(0);
      if (len > MAX) return this.sock.destroy();
      if (this.buf.length < 5 + len) return;
      const type = this.buf[4], body = this.buf.subarray(5, 5 + len);
      this.buf = this.buf.subarray(5 + len);
      if (type === 0) { let m; try { m = JSON.parse(body.toString('utf8')); } catch { return this.sock.destroy(); } this.emit('json', m); }
      else if (type === 1 && body.length >= 4) this.emit('frame', body.readUInt32BE(0), body.subarray(4));
      else if (type === 2 && body.length >= 4) this.emit('audio', body.readUInt32BE(0), body.subarray(4));
    }
  }
  json(m) { this._write(0, Buffer.from(JSON.stringify(m))); }
  frame(vid, buf, type = 1) { const h = Buffer.alloc(4); h.writeUInt32BE(vid); this._write(type, Buffer.concat([h, buf])); }
  _write(type, body) {
    if (this.sock.destroyed) return;
    const h = Buffer.alloc(5);
    h.writeUInt32BE(body.length); h[4] = type;
    this.sock.write(Buffer.concat([h, body]));
  }
  close() { this.sock.destroy(); }
}

/** Llamadas con respuesta sobre un Wire, en los dos sentidos. */
class Peer extends EventEmitter {
  constructor(wire, handlers) {
    super();
    this.wire = wire;
    this.handlers = handlers; // (método, args) -> Promise
    this.pending = new Map();
    this.next = 0;
    wire.on('json', (m) => this._json(m));
    wire.on('frame', (vid, buf) => this.emit('frame', vid, buf));
    wire.on('audio', (vid, buf) => this.emit('audio', vid, buf));
    wire.on('close', () => {
      for (const p of this.pending.values()) p.reject(new Error('core_lost'));
      this.pending.clear();
      this.emit('close');
    });
  }
  call(m, ...a) {
    return new Promise((resolve, reject) => {
      const c = ++this.next;
      this.pending.set(c, { resolve, reject });
      this.wire.json({ c, m, a });
    });
  }
  async _json(m) {
    if (m.r) {
      const p = this.pending.get(m.r);
      if (!p) return;
      this.pending.delete(m.r);
      return m.e !== undefined ? p.reject(new Error(m.e)) : p.resolve(m.v);
    }
    if (m.ev) return this.emit('event', m.ev, m.a || []);
    if (m.c) {
      try { this.wire.json({ r: m.c, v: await this.handlers(m.m, Array.isArray(m.a) ? m.a : []) }); } catch (e) { this.wire.json({ r: m.c, e: String(e?.message || e) }); }
    }
  }
}

/**
 * Lado del núcleo. Atiende a una interfaz a la vez (la del usuario de la sesión): si se conecta otra, la anterior
 * se cierra. Los visores pertenecen a la interfaz que los abrió y se cierran si se va.
 */
class RpcServer extends EventEmitter {
  constructor(core, { token }) {
    super();
    this.core = core;
    this.token = Buffer.from(token);
    this.client = null;
    this.vids = new Set();
    for (const ev of CORE_EVENTS) core.on(ev, (...a) => this.client?.wire.json({ ev, a }));
    core.on('frame', (vid, buf) => { if (this.vids.has(vid)) this.client?.wire.frame(vid, buf); });
    core.on('audio', (vid, buf) => { if (this.vids.has(vid)) this.client?.wire.frame(vid, buf, 2); });
    core.ui = { askFile: (vid, f) => (this.client && this.vids.has(vid) ? this.client.call('askFile', vid, f).catch(() => false) : false) };
  }
  listen() {
    this.srv = net.createServer((sock) => this._accept(sock));
    return new Promise((resolve, reject) => {
      this.srv.once('error', reject);
      this.srv.listen(0, '127.0.0.1', () => resolve(this.srv.address().port));
    });
  }
  _accept(sock) {
    const wire = new Wire(sock);
    const timer = setTimeout(() => wire.close(), 5000);
    wire.once('json', (m) => {
      clearTimeout(timer);
      const got = Buffer.from(String(m?.hello || ''));
      if (m?.v !== VERSION || got.length !== this.token.length || !crypto.timingSafeEqual(got, this.token)) return wire.close();
      this.client?.wire.close();
      this._closeViewers();
      const peer = new Peer(wire, (method, a) => this._handle(method, a));
      this.client = peer;
      peer.on('close', () => { if (this.client === peer) { this.client = null; this._closeViewers(); } });
      wire.json({ ok: true });
      this.emit('client', m);
    });
  }
  async _handle(method, a) {
    if (!CORE_METHODS.has(method)) throw new Error('no permitido');
    const v = await this.core[method](...a);
    if (method === 'viewerOpen') this.vids.add(v);
    if (method === 'viewerClose') this.vids.delete(a[0]);
    return v;
  }
  /** Clave nueva: se echa a la interfaz conectada (cambió el usuario de la sesión). */
  rotate(token) { this.token = Buffer.from(token); this.client?.wire.close(); }
  _closeViewers() { for (const vid of this.vids) this.core.viewerClose(vid).catch(() => {}); this.vids.clear(); }
  close() { this.srv?.close(); this.client?.wire.close(); }
}

/**
 * Lado de la interfaz: se comporta como el núcleo (mismos métodos y avisos). Si se pierde el contacto, reintenta
 * y avisa con 'link' (true/false). find() devuelve { port, token } o null.
 */
class RpcClient extends EventEmitter {
  constructor({ find, ui }) {
    super();
    this.find = find;
    this.ui = ui; // peticiones del núcleo: askFile
    this.peer = null;
    this.linked = false;
    for (const m of CORE_METHODS) this[m] = (...a) => (this.peer ? this.peer.call(m, ...a) : Promise.reject(new Error('core_lost')));
  }
  start() { this._try(); return this; }
  _try() {
    if (this.stopped) return;
    const at = this.find();
    if (!at) return this._retry();
    const sock = net.connect(at.port, '127.0.0.1');
    const wire = new Wire(sock);
    const fail = () => { wire.close(); this._retry(); };
    sock.once('error', fail);
    sock.once('connect', () => {
      sock.off('error', fail);
      wire.json({ hello: at.token, v: VERSION });
      wire.once('json', (m) => {
        if (!m?.ok) return fail();
        const peer = this.peer = new Peer(wire, async (method, a) => {
          if (method === 'askFile') return this.ui.askFile(...a);
          throw new Error('no permitido');
        });
        peer.on('event', (ev, a) => this.emit(ev, ...a));
        peer.on('frame', (vid, buf) => this.emit('frame', vid, buf));
        peer.on('audio', (vid, buf) => this.emit('audio', vid, buf));
        peer.on('close', () => { if (this.peer === peer) { this.peer = null; this._link(false); this._retry(); } });
        this._link(true);
        this.emit('state');
      });
      wire.once('close', () => { if (!this.peer) this._retry(); });
    });
  }
  _retry() { clearTimeout(this.timer); if (!this.stopped) this.timer = setTimeout(() => this._try(), 1500); }
  _link(on) { if (this.linked !== on) { this.linked = on; this.emit('link', on); } }
  stop() { this.stopped = true; clearTimeout(this.timer); this.peer?.wire.close(); }
}

module.exports = { RpcServer, RpcClient, CORE_METHODS, Wire };
