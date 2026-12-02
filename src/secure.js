'use strict';
/**
 * Escritorio seguro (avisos de UAC, pantalla de bloqueo, inicio de sesión), desde el núcleo como SYSTEM.
 *
 * Lo hace el agente nativo (service/Agente.cs), que sigue el escritorio activo, lo captura cuando no es el normal y
 * aplica ahí el ratón y el teclado. Ctrl + Alt + Supr solo lo puede generar un servicio: se pide al servicio por su
 * tubería, que solo abre SYSTEM.
 *
 * Eventos: desk({ name, rect }), frame(ancho, alto, BGRA).
 */
const { spawn } = require('node:child_process');
const net = require('node:net');
const { EventEmitter } = require('node:events');

const SAS_PIPE = '\\\\.\\pipe\\EscritorioRemotoID-sas';

class SecureDesktop extends EventEmitter {
  constructor({ exe, note }) {
    super();
    this.exe = exe;
    this.note = note;
    this.name = 'Default';
    this.rect = null;
    this.cap = null;
    this.restarts = [];
  }
  /** ¿Está activo un escritorio que no es el normal? */
  get secure() { return !!this.name && this.name !== 'Default'; }
  start() {
    if (this.stopped) return;
    const p = this.proc = spawn(this.exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let buf = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= 5) {
        const len = buf.readUInt32LE(0);
        if (buf.length < 5 + len) break;
        const type = buf[4], body = buf.subarray(5, 5 + len);
        buf = buf.subarray(5 + len);
        if (type === 0) this._control(body);
        else if (type === 1 && body.length > 4) this.emit('frame', body.readUInt16LE(0), body.readUInt16LE(2), body.subarray(4));
      }
    });
    p.stdin.on('error', () => {});
    p.on('error', (e) => this.note('agente', e));
    p.on('exit', (code) => {
      if (this.proc !== p || this.stopped) return;
      this.proc = null;
      this.note('agente', 'terminó con ' + code);
      // Como mucho 5 arranques por minuto.
      const now = Date.now();
      this.restarts = this.restarts.filter((t) => now - t < 60_000).concat(now);
      setTimeout(() => this.start(), this.restarts.length > 5 ? 30_000 : 1000);
    });
    if (this.cap) this.capture(this.cap);
  }
  _control(body) {
    let m;
    try { m = JSON.parse(body.toString('utf8')); } catch { return; }
    if (typeof m.desk !== 'string') return;
    this.rect = { x: m.x, y: m.y, width: m.w, height: m.h };
    if (m.desk !== this.name) { this.name = m.desk; this.emit('desk', { name: m.desk, rect: this.rect }); }
  }
  _send(type, body) {
    if (!this.proc?.stdin.writable) return;
    const h = Buffer.alloc(5);
    h.writeUInt32LE(body.length); h[4] = type;
    this.proc.stdin.write(Buffer.concat([h, body]));
  }
  /** Captura del escritorio seguro: null para dejar de capturar, o { w, h, fps }. */
  capture(o) {
    this.cap = o;
    this._send(0, Buffer.from(JSON.stringify(o ? { cap: true, w: o.w, h: o.h, fps: o.fps } : { cap: false })));
  }
  /** Estructuras INPUT (40 bytes cada una) para SendInput en el escritorio activo. */
  input(buf) { if (buf.length && buf.length % 40 === 0) this._send(1, buf); }
  /** Ctrl + Alt + Supr, por medio del servicio. */
  sas() {
    return new Promise((resolve) => {
      const s = net.connect(SAS_PIPE, () => { s.end('sas'); resolve(true); });
      s.on('error', (e) => { this.note('ctrl+alt+supr', e.message); resolve(false); });
    });
  }
  stop() { this.stopped = true; this.proc?.kill(); }
}

module.exports = { SecureDesktop };
