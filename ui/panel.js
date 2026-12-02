'use strict';
/* Equipo controlado: captura y codifica la pantalla. Ventana oculta; quién está conectado se ve en la principal. */
const PRESET = {
  sharp: { w: 4096, h: 2304, fps: 30, max: 20e6 },
  balanced: { w: 1920, h: 1200, fps: 30, max: 8e6 },
  fast: { w: 1280, h: 800, fps: 15, max: 2e6 },
};
const WINDOW = 6, MIN_RATE = 600e3;

class Capture {
  /**
   * o.part (con varios monitores): este es uno de ellos, con su sitio en la imagen que compone el visor; comparte
   * con los demás la numeración de las imágenes (o.shared) para confirmar y controlar el ritmo.
   */
  constructor(o) {
    this.o = o;
    this.p = PRESET[o.quality] || PRESET.balanced;
    this.max = this.p.max / (o.part ? o.part.n : 1);
    this.rate = this.max / 2;
    this.sent = 0; this.acked = 0; this.frames = 0; this.held = 0;
    this.needKey = true;
    this.bad = new Set();
    this.alive = true;
    this.tick = setInterval(() => this.adapt(), 2000);
    this.run();
  }
  async run() {
    while (this.alive) {
      try { await this.capture(); } catch (e) {
        if (!this.alive) return;
        api.send('panel:error', this.o.sid, 'captura: ' + e.message);
      } finally { this.stream?.getTracks().forEach((t) => t.stop()); this.audio?.stop(); this.audio = null; }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  async capture() {
    if (this.o.external) return new Promise((r) => { this.idleExternal = r; }); // imágenes del escritorio seguro, por fuera
    const part = this.o.part;
    const ask = (audio) => navigator.mediaDevices.getUserMedia({
      audio: audio ? { mandatory: { chromeMediaSource: 'desktop' } } : false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: this.o.sourceId, maxWidth: part ? part.w : this.p.w, maxHeight: part ? part.h : this.p.h, maxFrameRate: this.p.fps } },
    });
    try { this.stream = await ask(this.o.audio); } catch (e) {
      // Sin sonido disponible (sin dispositivo de salida, o el de Windows no deja): se sigue con la imagen sola.
      if (!this.o.audio) throw e;
      this.o.audio = false;
      api.send('panel:error', this.o.sid, 'sonido: ' + e.message);
      this.stream = await ask(false);
    }
    if (!this.alive) return this.stream.getTracks().forEach((t) => t.stop());
    this.startAudio(this.stream);
    const [track] = this.stream.getVideoTracks();
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    while (this.alive) {
      const { value, done } = await reader.read();
      if (done) return;
      await this.offer(value);
    }
  }
  /** Sonido del sistema que viene en la misma captura que el vídeo. */
  startAudio(stream) {
    const [track] = stream.getAudioTracks();
    if (!track) return;
    this.audio?.stop();
    this.audio = new AudioPipe(this.o.sid, track);
  }
  /** Imagen del escritorio seguro, que llega del núcleo en BGRA. */
  external(w, h, buf) {
    if (!this.o.external || !this.alive) return;
    this.offer(new VideoFrame(new Uint8Array(buf), { format: 'BGRA', codedWidth: w, codedHeight: h, timestamp: Math.round(performance.now() * 1000) }));
  }
  async offer(frame) {
    this.frames++;
    if (!this.alive) return frame.close();
    // Si la red va por detras se guarda solo la imagen mas reciente.
    if (this.sent - this.acked >= WINDOW || (this.enc && this.enc.encodeQueueSize > 1)) {
      this.held++;
      this.pending?.close();
      this.pending = frame;
      return;
    }
    await this.encode(frame);
  }
  // De uno en uno: un cambio de tamano no puede configurar dos codificadores a la vez.
  encode(frame) { return (this.chain = (this.chain || Promise.resolve()).then(() => this.encodeOne(frame)).catch((e) => { frame.close(); if (this.alive) api.send('panel:error', this.o.sid, e.message); })); }
  async encodeOne(frame) {
    const w = frame.codedWidth & ~1, h = frame.codedHeight & ~1;
    if (!this.enc || this.enc.state !== 'configured' || this.w !== w || this.h !== h) {
      try { await this.configure(w, h); } catch (e) { frame.close(); api.send('panel:error', this.o.sid, e.message); return; }
    }
    if (!this.alive) return frame.close();
    this.last?.close();
    this.last = frame;
    this.push();
    clearTimeout(this.idle);
    this.refine = 0;
    this.scheduleRefine();
  }
  push() {
    const f = new VideoFrame(this.last, { timestamp: Math.round(performance.now() * 1000) });
    try { this.enc.encode(f, { keyFrame: this.needKey }); this.needKey = false; } finally { f.close(); }
  }
  // Con la pantalla quieta no llegan imagenes nuevas: se repite la ultima para ganar nitidez.
  scheduleRefine() {
    this.idle = setTimeout(() => {
      if (!this.alive || !this.last || this.enc?.state !== 'configured' || this.refine >= 4) return;
      this.refine++;
      try { if (this.sent - this.acked < WINDOW) this.push(); } catch { return; } // el codificador acaba de cerrarse
      this.scheduleRefine();
    }, 250);
  }
  async configure(w, h) {
    const cands = [
      { codec: 'avc1.640033', avc: { format: 'annexb' } }, { codec: 'avc1.42E033', avc: { format: 'annexb' } },
      { codec: 'vp09.00.51.08' }, { codec: 'vp8' },
    ].filter((c) => this.o.codecs.includes(c.codec) && !this.bad.has(c.codec));
    for (const c of cands) {
      const conf = { ...c, width: w, height: h, bitrate: Math.round(this.rate), framerate: this.p.fps, latencyMode: 'realtime', bitrateMode: 'variable' };
      const ok = await VideoEncoder.isConfigSupported(conf).then((r) => r.supported, () => false);
      if (!ok) continue;
      if (!this.alive) return;
      if (this.enc && this.enc.state !== 'closed') this.enc.close();
      const enc = new VideoEncoder({
        output: (chunk) => { if (this.enc === enc) this.out(chunk); },
        error: () => { if (this.enc === enc) { this.bad.add(c.codec); this.enc = null; this.needKey = true; if (this.last) this.offer(this.last.clone()); } },
      });
      enc.configure(conf);
      this.enc = enc; this.conf = conf; this.w = w; this.h = h;
      this.needKey = true;
      const part = this.o.part;
      api.send('panel:config', this.o.sid, { codec: c.codec, w, h, ...(part && { part: { i: part.i, n: part.n, x: part.x, y: part.y, w: part.w, h: part.h }, total: { w: part.tw, h: part.th } }) });
      return;
    }
    throw new Error('No hay códec de vídeo compatible');
  }
  out(chunk) {
    const buf = new Uint8Array(5 + chunk.byteLength);
    // Primer byte: bit 0, imagen clave; el resto, el monitor (0 = imagen única, 1.. = monitor 1..).
    buf[0] = (chunk.type === 'key' ? 1 : 0) | ((this.o.part ? this.o.part.i + 1 : 0) << 1);
    this.sent = this.o.shared ? ++this.o.shared.n : this.sent + 1;
    new DataView(buf.buffer).setUint32(1, this.sent);
    chunk.copyTo(buf.subarray(5));
    api.send('panel:frame', this.o.sid, buf);
  }
  ack(seq) {
    if (seq > this.acked && seq <= this.sent) this.acked = seq;
    if (this.pending && this.sent - this.acked < WINDOW) { const f = this.pending; this.pending = null; this.encode(f); }
  }
  key() { this.needKey = true; this.acked = this.sent; if (this.last && this.enc?.state === 'configured') this.push(); }
  adapt() {
    if (!this.enc || this.enc.state !== 'configured' || this.frames < 5) { this.frames = this.held = 0; return; }
    const r = this.held / this.frames;
    this.frames = this.held = 0;
    const next = r > 0.3 ? Math.max(MIN_RATE, this.rate * 0.7) : r < 0.05 ? Math.min(this.max, this.rate * 1.2) : this.rate;
    if (Math.abs(next - this.rate) / this.rate < 0.05) return;
    this.rate = next;
    this.conf.bitrate = Math.round(next);
    try { this.enc.configure(this.conf); } catch { this.needKey = true; }
  }
  stop() {
    this.alive = false;
    this.idleExternal?.();
    this.audio?.stop();
    clearInterval(this.tick);
    clearTimeout(this.idle);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.pending?.close();
    this.last?.close();
    if (this.enc && this.enc.state !== 'closed') this.enc.close();
  }
}

/**
 * Sonido del sistema (lo que suena en el equipo), en Opus. La pista sale de la misma captura que el vídeo: pedir una
 * segunda captura solo para el sonido hacía que Chromium compartiera el dispositivo y el vídeo se hundiera.
 */
class AudioPipe {
  constructor(sid, track) { this.sid = sid; this.track = track; this.alive = true; this.run(); }
  async run() {
    try {
      const reader = new MediaStreamTrackProcessor({ track: this.track }).readable.getReader();
      while (this.alive) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!this.alive) { value.close(); break; }
        if (!this.enc) {
          this.enc = new AudioEncoder({
            output: (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); api.send('panel:audio', this.sid, b); },
            error: (e) => api.send('panel:error', this.sid, 'sonido: ' + e.message),
          });
          this.enc.configure({ codec: 'opus', sampleRate: value.sampleRate, numberOfChannels: value.numberOfChannels, bitrate: 96000 });
          api.send('panel:audio-config', this.sid, { sampleRate: value.sampleRate, channels: value.numberOfChannels });
        }
        this.enc.encode(value);
        value.close();
      }
    } catch (e) { if (this.alive) api.send('panel:error', this.sid, 'sonido: ' + e.message); }
  }
  stop() {
    this.alive = false;
    try { this.track.stop(); } catch { /* ya parada */ }
    if (this.enc && this.enc.state !== 'closed') this.enc.close();
  }
}

/**
 * Varios monitores: cada uno con su captura y su codificador (la vía rápida, directa de la captura). El visor los
 * coloca en su imagen. Juntarlos aquí en un lienzo obligaba a una conversión lenta y el vídeo bajaba a 7 img/s.
 */
class Multi {
  constructor(o) {
    const p = PRESET[o.quality] || PRESET.balanced, n = o.parts.length;
    // Tope del conjunto: lo de siempre por monitor, y en total como mucho 3840 de ancho.
    const k = Math.min(1, Math.min(3840, p.w * n) / o.width, p.h / Math.max(...o.parts.map((x) => x.height)));
    const tw = Math.round(o.width * k) & ~1, th = Math.round(o.height * k) & ~1;
    this.shared = { n: 0 };
    this.children = o.parts.map((x, i) => new Capture({
      ...o, parts: undefined, sourceId: x.sourceId, audio: o.audio && i === 0, shared: this.shared,
      part: { i, n, x: Math.round(x.x * k), y: Math.round(x.y * k), w: Math.max(2, Math.round(x.width * k) & ~1), h: Math.max(2, Math.round(x.height * k) & ~1), tw, th },
    }));
  }
  get sent() { return this.shared.n; }
  /** Sigue la numeración de la captura anterior, para que el visor no se confunda al cambiar. */
  resume(n) { this.shared.n = n; for (const c of this.children) c.sent = c.acked = n; }
  ack(seq) { for (const c of this.children) c.ack(seq); }
  key() { for (const c of this.children) c.key(); }
  external() {}
  stop() { for (const c of this.children) c.stop(); }
}

const caps = new Map();
api.on('panel:start', (o) => {
  const old = caps.get(o.sid);
  const c = o.parts ? new Multi(o) : new Capture(o);
  if (old) { if (c.resume) c.resume(old.sent); else c.sent = c.acked = old.sent; old.stop(); }
  caps.set(o.sid, c);
});
api.on('panel:extframe', ({ sid, w, h, buf }) => caps.get(sid)?.external(w, h, buf));
api.on('panel:ack', ({ sid, seq }) => caps.get(sid)?.ack(seq));
api.on('panel:key', ({ sid }) => caps.get(sid)?.key());
api.on('panel:stop', ({ sid }) => { caps.get(sid)?.stop(); caps.delete(sid); });

setInterval(() => api.send('panel:beat'), 2000);
api.send('panel:ready');
