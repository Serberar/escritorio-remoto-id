'use strict';
/* Equipo controlado: captura y codifica la pantalla. Ventana oculta; quién está conectado se ve en la principal. */
const PRESET = {
  sharp: { w: 4096, h: 2304, fps: 30, max: 20e6 },
  balanced: { w: 1920, h: 1200, fps: 30, max: 8e6 },
  fast: { w: 1280, h: 800, fps: 15, max: 2e6 },
};
const WINDOW = 6, MIN_RATE = 600e3;

class Capture {
  constructor(o) {
    this.o = o;
    this.p = PRESET[o.quality] || PRESET.balanced;
    this.rate = this.p.max / 2;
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
      } finally { this.stream?.getTracks().forEach((t) => t.stop()); }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  async capture() {
    if (this.o.external) return new Promise((r) => { this.idleExternal = r; }); // imágenes del escritorio seguro, por fuera
    if (this.o.parts) return this.captureAll();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: this.o.sourceId, maxWidth: this.p.w, maxHeight: this.p.h, maxFrameRate: this.p.fps } },
    });
    if (!this.alive) return this.stream.getTracks().forEach((t) => t.stop());
    const [track] = this.stream.getVideoTracks();
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    while (this.alive) {
      const { value, done } = await reader.read();
      if (done) return;
      await this.offer(value);
    }
  }
  /** Todos los monitores en una imagen, cada uno en su sitio. Se envía como mucho a la velocidad del ajuste de calidad. */
  async captureAll() {
    const { parts, width, height } = this.o, n = parts.length;
    const k = Math.min(1, Math.min(4096, this.p.w * n) / width, Math.min(2304, this.p.h * n) / height);
    const canvas = new OffscreenCanvas(Math.round(width * k) & ~1, Math.round(height * k) & ~1);
    const g = canvas.getContext('2d', { alpha: false });
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    this.stream = new MediaStream();
    for (const p of parts) {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: p.sourceId, maxWidth: Math.ceil(p.width * k), maxHeight: Math.ceil(p.height * k), maxFrameRate: this.p.fps } },
      });
      for (const t of s.getTracks()) this.stream.addTrack(t);
      if (!this.alive) return;
    }
    let dirty = false, failed = null, ended = false;
    this.stream.getVideoTracks().forEach((track, i) => {
      const p = parts[i], reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      (async () => {
        while (this.alive && !ended) {
          const { value, done } = await reader.read();
          if (done) break;
          g.drawImage(value, p.x * k, p.y * k, p.width * k, p.height * k);
          value.close();
          dirty = true;
        }
      })().catch((e) => { failed = e; }).finally(() => { ended = true; });
    });
    while (this.alive && !ended) {
      await new Promise((r) => setTimeout(r, 1000 / this.p.fps));
      if (!dirty) continue;
      dirty = false;
      await this.offer(new VideoFrame(canvas, { timestamp: Math.round(performance.now() * 1000) }));
    }
    if (failed) throw failed;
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
      api.send('panel:config', this.o.sid, { codec: c.codec, w, h });
      return;
    }
    throw new Error('No hay códec de vídeo compatible');
  }
  out(chunk) {
    const buf = new Uint8Array(5 + chunk.byteLength);
    buf[0] = chunk.type === 'key' ? 1 : 0;
    new DataView(buf.buffer).setUint32(1, ++this.sent);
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
    const next = r > 0.3 ? Math.max(MIN_RATE, this.rate * 0.7) : r < 0.05 ? Math.min(this.p.max, this.rate * 1.2) : this.rate;
    if (Math.abs(next - this.rate) / this.rate < 0.05) return;
    this.rate = next;
    this.conf.bitrate = Math.round(next);
    try { this.enc.configure(this.conf); } catch { this.needKey = true; }
  }
  stop() {
    this.alive = false;
    this.idleExternal?.();
    clearInterval(this.tick);
    clearTimeout(this.idle);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.pending?.close();
    this.last?.close();
    if (this.enc && this.enc.state !== 'closed') this.enc.close();
  }
}

/** Sonido del sistema (lo que suena en el equipo), en Opus. Uno por sesión que lo pida. */
class AudioCapture {
  constructor(sid, sourceId) { this.sid = sid; this.sourceId = sourceId; this.alive = true; this.run(); }
  async run() {
    try {
      // Chromium solo da el sonido del sistema junto con una captura de pantalla: se pide pequeña y se para.
      const s = this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { mandatory: { chromeMediaSource: 'desktop' } },
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: this.sourceId, maxWidth: 160, maxHeight: 120, maxFrameRate: 1 } },
      });
      s.getVideoTracks().forEach((t) => t.stop());
      const [track] = s.getAudioTracks();
      if (!track || !this.alive) return this.stop();
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      while (this.alive) {
        const { value, done } = await reader.read();
        if (done) break;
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
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.enc && this.enc.state !== 'closed') this.enc.close();
  }
}
const audios = new Map();
api.on('panel:audio-start', ({ sid, sourceId }) => { audios.get(sid)?.stop(); audios.set(sid, new AudioCapture(sid, sourceId)); });
api.on('panel:audio-stop', ({ sid }) => { audios.get(sid)?.stop(); audios.delete(sid); });

const caps = new Map();
api.on('panel:start', (o) => {
  const old = caps.get(o.sid);
  const c = new Capture(o);
  if (old) { c.sent = c.acked = old.sent; old.stop(); }
  caps.set(o.sid, c);
});
api.on('panel:extframe', ({ sid, w, h, buf }) => caps.get(sid)?.external(w, h, buf));
api.on('panel:ack', ({ sid, seq }) => caps.get(sid)?.ack(seq));
api.on('panel:key', ({ sid }) => caps.get(sid)?.key());
api.on('panel:stop', ({ sid }) => { caps.get(sid)?.stop(); caps.delete(sid); audios.get(sid)?.stop(); audios.delete(sid); });

setInterval(() => api.send('panel:beat'), 2000);
api.send('panel:ready');
