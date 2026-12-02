'use strict';
/* Equipo que controla: descodifica la imagen y envia raton y teclado. */
const $ = (id) => document.getElementById(id);
const canvas = $('screen'), ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
const CODECS = ['avc1.640033', 'avc1.42E033', 'vp09.00.51.08', 'vp8'];
let live = false, perms = {}, dec = null, conf = null, waitKey = true, frames = 0, bytes = 0, viewOnly = false;
const msg = (m) => api.send('viewer:msg', m);

// ---------------------------------------------------------------- video
function newDecoder() {
  if (dec && dec.state !== 'closed') dec.close();
  waitKey = true;
  const d = new VideoDecoder({
    output: (f) => {
      if (dec === d) {
        if (canvas.width !== f.displayWidth || canvas.height !== f.displayHeight) { canvas.width = f.displayWidth; canvas.height = f.displayHeight; layout(); }
        ctx.drawImage(f, 0, 0);
        frames++;
      }
      f.close();
    },
    error: () => { if (dec === d) { newDecoder(); msg({ t: 'v-key' }); } },
  });
  dec = d;
  d.configure({ codec: conf.codec, optimizeForLatency: true });
}
/**
 * Varios monitores: un vídeo por monitor, cada uno con su descodificador, pintado en su sitio de la imagen (igualados
 * de tamaño por el otro equipo). parts[i] = { x, y, w, h, codec, dec, waitKey }.
 */
let parts = [];
function partConfig(c) {
  if (canvas.width !== c.total.w || canvas.height !== c.total.h) {
    canvas.width = c.total.w; canvas.height = c.total.h;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    layout();
  }
  if (dec && dec.state !== 'closed') dec.close();
  dec = null;
  const i = c.part.i, old = parts[i];
  if (old?.dec && old.dec.state !== 'closed') old.dec.close();
  const p = parts[i] = { ...c.part, codec: c.codec, waitKey: true };
  const d = p.dec = new VideoDecoder({
    output: (f) => { if (p.dec === d) { ctx.drawImage(f, p.x, p.y, p.w, p.h); frames++; } f.close(); },
    error: () => { if (p.dec === d) { partConfig(c); msg({ t: 'v-key' }); } },
  });
  d.configure({ codec: c.codec, optimizeForLatency: true });
  parts.length = c.part.n;
}
function dropParts() { for (const p of parts) if (p?.dec && p.dec.state !== 'closed') p.dec.close(); parts = []; }
api.on('viewer:frame', (buf) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const seq = new DataView(u.buffer, u.byteOffset).getUint32(1), key = (u[0] & 1) === 1, part = u[0] >> 1;
  bytes += u.byteLength;
  if (part) { // uno de varios monitores
    const p = parts[part - 1];
    if (!p?.dec || p.dec.state !== 'configured') return msg({ t: 'v-ack', seq });
    if (p.waitKey && !key) return msg({ t: 'v-ack', seq });
    p.waitKey = false; waitKey = false;
    try { p.dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: seq * 1000, data: u.subarray(5) })); } catch { p.waitKey = true; msg({ t: 'v-ack', seq }); msg({ t: 'v-key' }); return; }
    const ackP = () => (p.dec && p.dec.decodeQueueSize > 3 ? setTimeout(ackP, 15) : msg({ t: 'v-ack', seq }));
    return ackP();
  }
  if (!conf || !dec) return;
  if (waitKey && !key) { msg({ t: 'v-ack', seq }); return; }
  waitKey = false;
  try { dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: seq * 1000, data: u.subarray(5) })); } catch { waitKey = true; msg({ t: 'v-ack', seq }); msg({ t: 'v-key' }); return; }
  // Si el descodificador se atrasa se retrasa la confirmacion y el otro equipo baja el ritmo.
  const ack = () => (dec && dec.decodeQueueSize > 3 ? setTimeout(ack, 15) : msg({ t: 'v-ack', seq }));
  ack();
});
// Zoom: 'fit' ajusta a la ventana; un número es la escala sobre los píxeles reales del otro equipo (1 = 100 %).
let zoom = 'fit';
const fitScale = () => { const b = $('stage'); return Math.min(b.clientWidth / canvas.width, b.clientHeight / canvas.height); };
function layout() {
  if (!canvas.width) return;
  setTimeout(placeInk);
  const k = zoom === 'fit' ? fitScale() : zoom / devicePixelRatio;
  $('stage').classList.toggle('zoomed', zoom !== 'fit');
  canvas.style.width = Math.floor(canvas.width * k) + 'px';
  canvas.style.height = Math.floor(canvas.height * k) + 'px';
}
/** Cambia el zoom dejando quieto el punto (x, y) de la ventana. */
function setZoom(z, x, y) {
  const st = $('stage'), before = canvas.getBoundingClientRect(), box = st.getBoundingClientRect();
  x ??= box.left + box.width / 2; y ??= box.top + box.height / 2;
  const fx = (x - before.left) / before.width, fy = (y - before.top) / before.height;
  zoom = z === 'fit' || z / devicePixelRatio <= fitScale() * 1.01 ? 'fit' : Math.min(z, 4);
  const sel = $('zoom'), custom = sel.querySelector('[value=custom]');
  const named = [...sel.options].find((o) => o.value === String(zoom));
  custom.hidden = !!named;
  if (named) sel.value = named.value; else { custom.textContent = Math.round(zoom * 100) + ' %'; sel.value = 'custom'; }
  layout();
  if (zoom === 'fit') return;
  const after = canvas.getBoundingClientRect();
  st.scrollLeft += after.left + fx * after.width - x;
  st.scrollTop += after.top + fy * after.height - y;
}
new ResizeObserver(layout).observe($('stage'));
setInterval(() => {
  if (live) $('stats').textContent = `${Math.round(frames / (parts.length || 1))} fps · ${((bytes * 8) / 1e6).toFixed(1)} Mbps`; // por monitor
  frames = bytes = 0;
}, 1000);

// ---------------------------------------------------------------- pizarra
// Modo pizarra: arrastrar dibuja (no se envía como ratón). Los trazos se ven aquí y en el otro equipo, y se borran solos.
const ink = $('ink'), ig = ink.getContext('2d'), inkStrokes = [];
let drawing = false, inkStroke = null, inkSeq = 0, inkPending = [];
function placeInk() {
  const st = $('stage'), r = canvas.getBoundingClientRect(), s = st.getBoundingClientRect();
  Object.assign(ink.style, { left: r.left - s.left + st.scrollLeft + 'px', top: r.top - s.top + st.scrollTop + 'px', width: r.width + 'px', height: r.height + 'px' });
  ink.width = Math.round(r.width * devicePixelRatio); ink.height = Math.round(r.height * devicePixelRatio);
}
function inkFrame() {
  const now = performance.now();
  ig.clearRect(0, 0, ink.width, ink.height);
  ig.lineCap = ig.lineJoin = 'round'; ig.strokeStyle = '#e11d48'; ig.lineWidth = 3 * devicePixelRatio;
  for (let i = inkStrokes.length - 1; i >= 0; i--) {
    const st = inkStrokes[i], age = now - st.last;
    if (age > 9500) { inkStrokes.splice(i, 1); continue; }
    ig.globalAlpha = age > 8000 ? 1 - (age - 8000) / 1500 : 1;
    ig.beginPath();
    st.p.forEach(([x, y], j) => (j ? ig.lineTo(x * ink.width, y * ink.height) : ig.moveTo(x * ink.width, y * ink.height)));
    ig.stroke();
  }
  requestAnimationFrame(inkFrame);
}
requestAnimationFrame(inkFrame);
setInterval(() => { // los puntos viajan en tandas, como mucho 20 veces por segundo
  if (!inkPending.length || !inkStroke) return;
  msg({ t: 'ink', s: inkStroke.id, p: inkPending.flat().map((v) => Math.round(v * 10000) / 10000) });
  inkPending = [];
}, 50);
$('draw').onclick = () => {
  drawing = !drawing;
  $('draw').classList.toggle('on', drawing);
  canvas.classList.toggle('drawing', drawing);
  if (!drawing && inkStrokes.length) { inkStrokes.length = 0; msg({ t: 'ink-clear' }); }
  canvas.focus();
};
canvas.addEventListener('pointerdown', (e) => {
  if (!drawing || e.button !== 0 || !perms.control) return;
  inkStroke = { id: ++inkSeq, p: [pos(e)].map((q) => [q.x, q.y]), last: performance.now() };
  inkStrokes.push(inkStroke);
  inkPending.push(inkStroke.p[0]);
}, true);
canvas.addEventListener('pointermove', (e) => {
  if (!drawing || !inkStroke) return;
  const q = pos(e), pt = [q.x, q.y];
  inkStroke.p.push(pt); inkStroke.last = performance.now();
  inkPending.push(pt);
}, true);
canvas.addEventListener('pointerup', () => { if (inkStroke && inkPending.length) { msg({ t: 'ink', s: inkStroke.id, p: inkPending.flat() }); inkPending = []; } inkStroke = null; }, true);

// ---------------------------------------------------------------- sonido
let audioCtx = null, audioDec = null, audioNext = 0, soundOn = true, audioPackets = 0;
function audioConfig(c) {
  if (audioDec && audioDec.state !== 'closed') audioDec.close();
  audioCtx ??= new AudioContext({ latencyHint: 'interactive' });
  audioDec = new AudioDecoder({
    output: (d) => {
      try {
        if (!soundOn) return;
        const b = audioCtx.createBuffer(d.numberOfChannels, d.numberOfFrames, d.sampleRate);
        for (let ch = 0; ch < d.numberOfChannels; ch++) {
          const f = new Float32Array(d.numberOfFrames);
          d.copyTo(f, { planeIndex: ch, format: 'f32-planar' });
          b.copyToChannel(f, ch);
        }
        const src = audioCtx.createBufferSource();
        src.buffer = b;
        src.connect(audioCtx.destination);
        // Un pequeño colchón (80 ms) para que no se corte; si se va retrasando, se vuelve a ajustar.
        const now = audioCtx.currentTime;
        if (audioNext < now + 0.02 || audioNext > now + 0.5) audioNext = now + 0.08;
        src.start(audioNext);
        audioNext += b.duration;
      } finally { d.close(); }
    },
    error: () => { audioDec = null; },
  });
  audioDec.configure({ codec: 'opus', sampleRate: c.sampleRate, numberOfChannels: c.channels });
}
api.on('viewer:audio', (buf) => {
  audioPackets++;
  if (!audioDec || audioDec.state !== 'configured') return;
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try { audioDec.decode(new EncodedAudioChunk({ type: 'key', timestamp: audioPackets * 20000, data: u })); } catch { /* paquete suelto */ }
});
$('sound').onclick = () => {
  soundOn = !soundOn;
  $('sound').textContent = 'Sonido: ' + (soundOn ? 'sí' : 'no');
  msg({ t: soundOn ? 'a-start' : 'a-stop' });
  if (soundOn) audioCtx?.resume();
  canvas.focus();
};

// ---------------------------------------------------------------- estados
function overlay(text, { auth, again } = {}) {
  $('overlay').hidden = false;
  $('status').textContent = text;
  $('auth').hidden = !auth;
  $('again').hidden = !again;
}
const DENIED = { bad_otp: 'Código incorrecto. Escribe el que muestra ahora la app.', not_allowed: 'Ese equipo solo admite conexiones de equipos autorizados.', bad_password: 'Contraseña incorrecta.', locked: 'Demasiados intentos. Espera 10 minutos.', busy: 'Ese equipo no admite más peticiones por ahora. Espera unos minutos.', approval_disabled: 'Este equipo solo admite contraseña.', password_disabled: 'Este equipo no tiene contraseña configurada.' };
const on = {
  brand: (e) => { applyBrand(e.brand); applyTheme(e.theme); $('rec').hidden = !e.recording; },
  recording: (e) => { $('rec').hidden = !e.on; if (!e.on) stopRec(); },
  theme: (e) => applyTheme(e.theme),
  status: (e) => overlay(e.text),
  // Doble factor: tras la contraseña, el código de 6 cifras de la app de autenticación.
  otp: () => {
    otpMode = true;
    overlay('Escribe el código de 6 cifras de la app de autenticación.', { auth: true });
    $('pw').type = 'text'; $('pw').placeholder = 'Código de 6 cifras'; $('pw').value = ''; $('pw').focus();
  },
  welcome: (e) => {
    otpMode = false; $('pw').type = 'password'; $('pw').placeholder = 'Contraseña del equipo';
    const t = e.approval ? `Esperando a que ${e.name} acepte...` : e.password ? `Escribe la contraseña de ${e.name}.` : `${e.name} no admite conexiones ahora.`;
    overlay(t, { auth: e.password, again: !e.approval && !e.password });
    if (e.approval) api.send('viewer:ask');
    if (e.password) $('pw').focus();
  },
  denied: (e) => { $('status').textContent = DENIED[e.reason] || 'Acceso denegado.'; $('pw').value = ''; },
  granted: async (e) => {
    live = true;
    $('overlay').hidden = true;
    $('bar').hidden = barHidden; $('showbar').hidden = !barHidden;
    $('pw').value = '';
    on.perms({ data: e });
    on.screens({ data: e });
    // Lo que el otro equipo deja hacer (con el servicio instalado, también modo seguro y reconexión).
    const allowed = e.caps?.power || [];
    for (const o of $('power').options) if (o.value) o.hidden = !allowed.includes(o.value);
    $('power').hidden = !allowed.length;
    $('privacyBox').hidden = !e.caps?.privacy;
    $('privacy').checked = false;
    const codecs = [];
    for (const codec of CODECS) if ((await VideoDecoder.isConfigSupported({ codec, optimizeForLatency: true }).catch(() => ({}))).supported) codecs.push(codec);
    msg({ t: 'v-start', codecs, quality: 'balanced' });
    if (soundOn) msg({ t: 'a-start' });
    canvas.focus();
  },
  privacy: (e) => {
    $('privacy').checked = !!e.data.on;
    if (e.data.on && !e.data.blocked) toast('Pantalla negra activada. No se pudo bloquear el ratón y el teclado del otro equipo.');
  },
  notice: (e) => toast(e.data.text),
  'a-config': (e) => audioConfig(e.data),
  saved: (e) => toast('Grabación guardada en ' + e.file),
  perms: (e) => { perms = e.data.perms; $('fileman').disabled = !perms.files; $('noctl').hidden = perms.control; $('file').disabled = !perms.files; },
  screens: (e) => {
    const cur = $('screens').value;
    $('screens').replaceChildren(...e.data.screens.map((s) => new Option(s.label + (s.primary ? ' (principal)' : ''), s.id)));
    if (e.data.screens.some((s) => s.id === cur)) $('screens').value = cur;
    $('screens').hidden = e.data.screens.length < 2;
  },
  'v-config': (e) => {
    if (e.data.error) { toast('El equipo remoto no puede capturar la pantalla: ' + e.data.error); return; }
    if (!CODECS.includes(e.data.codec)) return;
    conf = e.data;
    if (e.data.part) return partConfig(e.data); // varios monitores
    dropParts();
    newDecoder();
  },
  chat: (e) => { say('Remoto', e.text); $('side').hidden = false; layout(); },
  file: ({ u }) => fileRow(u),
  closed: (e) => {
    stopRec();
    live = false;
    if (document.fullscreenElement) document.exitFullscreen();
    $('bar').hidden = true; $('showbar').hidden = true;
    if (dec && dec.state !== 'closed') dec.close();
    dropParts();
    dec = conf = null;
    overlay(e.text, { again: true });
  },
};
api.on('viewer:event', (e) => on[e.k]?.(e));
let otpMode = false;
$('auth').onsubmit = (e) => { e.preventDefault(); if ($('pw').value) api.send(otpMode ? 'viewer:otp' : 'viewer:password', $('pw').value); };
$('again').onclick = () => { $('again').hidden = true; api.send('viewer:reconnect'); };

// ---------------------------------------------------------------- raton y teclado
const can = () => live && perms.control && !viewOnly && !drawing;
const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
let mv = null;
canvas.onpointermove = (e) => {
  if (!can() || pan) return;
  if (!mv) requestAnimationFrame(() => { if (mv) { msg({ t: 'in', k: 'move', ...mv }); mv = null; } });
  mv = pos(e);
};
// Con zoom, arrastrar mueve la zona que se ve: con el botón izquierdo en "Solo ver"; controlando,
// con el central o con Ctrl + izquierdo (el izquierdo solo es un clic en el otro equipo).
let pan = null;
const panStart = (e) => !drawing && zoom !== 'fit' && (e.button === 1 || (e.button === 0 && (!can() || e.ctrlKey)));
canvas.addEventListener('pointerdown', (e) => {
  if (!panStart(e)) return;
  const st = $('stage');
  pan = { x: e.clientX, y: e.clientY, left: st.scrollLeft, top: st.scrollTop };
  canvas.classList.add('panning');
});
canvas.addEventListener('pointermove', (e) => {
  if (!pan) return;
  $('stage').scrollLeft = pan.left - (e.clientX - pan.x);
  $('stage').scrollTop = pan.top - (e.clientY - pan.y);
});
// Se suelta después del mouseup, para que ese clic tampoco llegue al otro equipo.
const panEnd = () => { if (pan) setTimeout(() => { pan = null; canvas.classList.remove('panning'); }); };
canvas.addEventListener('pointerup', panEnd);
canvas.addEventListener('pointercancel', panEnd);
// Con un boton ya pulsado, los demas llegan como pointermove: se usan los eventos de raton.
canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); };
canvas.onmousedown = (e) => { e.preventDefault(); canvas.focus(); if (can() && !pan) { mv = null; msg({ t: 'in', k: 'btn', b: e.button, down: true, ...pos(e) }); } };
canvas.onmouseup = (e) => { e.preventDefault(); if (can() && !pan) { mv = null; msg({ t: 'in', k: 'btn', b: e.button, down: false, ...pos(e) }); } };
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onauxclick = (e) => e.preventDefault();
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey) { // Ctrl + rueda: ampliar aquí (no se envía al otro equipo)
    const now = zoom === 'fit' ? fitScale() * devicePixelRatio : zoom;
    return setZoom(now * Math.pow(1.0015, -e.deltaY), e.clientX, e.clientY);
  }
  const f = e.deltaMode === 1 ? 40 : 1.2;
  if (can()) msg({ t: 'in', k: 'wheel', dx: e.deltaX * f, dy: e.deltaY * f });
}, { passive: false });

const held = new Set();
function key(e, down) {
  if (!can() || document.activeElement !== canvas) return;
  e.preventDefault();
  // Traducir: un carácter imprimible sin Ctrl/Alt/Windows viaja como texto, no como tecla.
  if ($('translate').checked && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (down) msg({ t: 'in', k: 'text', text: e.key });
    return;
  }
  if (down) held.add(e.code); else if (!held.delete(e.code)) return;
  msg({ t: 'in', k: 'key', code: e.code, down });
}
$('translate').onchange = () => { releaseAll(); canvas.focus(); };
addEventListener('keydown', (e) => key(e, true));
addEventListener('keyup', (e) => key(e, false));
function releaseAll() { if (held.size || live) { held.clear(); msg({ t: 'in', k: 'release' }); } }
addEventListener('blur', releaseAll);
canvas.addEventListener('blur', releaseAll);
function combo(codes) {
  if (!can()) return;
  for (const c of codes) msg({ t: 'in', k: 'key', code: c, down: true });
  for (const c of [...codes].reverse()) msg({ t: 'in', k: 'key', code: c, down: false });
  canvas.focus();
}
$('keys').onchange = () => {
  const v = $('keys').value;
  $('keys').value = '';
  if (v === 'SAS') { if (can()) msg({ t: 'in', k: 'sas' }); canvas.focus(); } // lo genera el servicio del otro equipo
  else if (v) combo(v.split('+'));
};

// ---------------------------------------------------------------- barra
$('screens').onchange = () => { msg({ t: 'v-screen', id: $('screens').value }); canvas.focus(); };
const ASK = {
  logoff: '¿Cerrar la sesión de Windows del otro equipo? Se perderá lo que no esté guardado.',
  restart: '¿Reiniciar el otro equipo? Se perderá lo que no esté guardado.',
  safemode: '¿Reiniciar el otro equipo en modo seguro con red? El siguiente reinicio volverá a ser normal.',
  shutdown: '¿Apagar el otro equipo? No se podrá volver a conectar hasta que alguien lo encienda.',
};
$('power').onchange = () => {
  const a = $('power').value;
  $('power').value = '';
  if (a && can() && (!ASK[a] || confirm(ASK[a]))) msg({ t: 'power', a });
  canvas.focus();
};
$('privacy').onchange = () => { if (can()) msg({ t: 'privacy', on: $('privacy').checked }); else $('privacy').checked = false; canvas.focus(); };
$('zoom').onchange = () => { const v = $('zoom').value; setZoom(v === 'fit' ? 'fit' : Number(v)); canvas.focus(); };
$('viewonly').onchange = () => { viewOnly = $('viewonly').checked; releaseAll(); canvas.classList.toggle('watch', viewOnly); canvas.focus(); };
$('file').onclick = () => api.send('viewer:files');
$('fileman').onclick = () => api.send('viewer:fileman');
// Barra: se puede ocultar para ver más pantalla; queda una pestaña arriba para volver a mostrarla.
let barHidden = false;
function setBar(hidden) {
  barHidden = hidden;
  $('bar').hidden = hidden || !live;
  $('showbar').hidden = !hidden || !live;
  layout();
  canvas.focus();
}
$('hidebar').onclick = () => setBar(true);
$('showbar').onclick = () => setBar(false);
// El menú Más se cierra al elegir algo o al hacer clic fuera.
document.addEventListener('click', (e) => { const m = $('more'); if (m.open && (!m.contains(e.target) || e.target.closest('.pop button'))) m.open = false; });
// Grabación: el vídeo que se ve, a un .webm en Descargas (lo escribe la interfaz). El otro equipo lo ve en su tarjeta.
let rec = null;
function stopRec() {
  if (!rec) return;
  rec.stop();
  rec = null;
  $('rec').textContent = 'Grabar';
  $('rec').classList.remove('danger');
  msg({ t: 'rec', on: false });
}
$('rec').onclick = () => {
  if (rec) return stopRec();
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const r = new MediaRecorder(canvas.captureStream(15), { mimeType: type, videoBitsPerSecond: 4e6 });
  api.send('viewer:rec-start');
  r.ondataavailable = async (e) => { if (e.data.size) api.send('viewer:rec-data', new Uint8Array(await e.data.arrayBuffer())); };
  r.onstop = () => setTimeout(() => api.send('viewer:rec-end'), 300); // tras el último trozo
  r.start(1000);
  rec = r;
  $('rec').textContent = 'Parar grabación';
  $('rec').classList.add('danger');
  msg({ t: 'rec', on: true });
};
$('folder').onclick = () => api.send('viewer:folder');
$('chat').onclick = () => { $('side').hidden = !$('side').hidden; layout(); };
$('end').onclick = () => api.send('viewer:end');
$('full').onclick = async () => {
  if (document.fullscreenElement) return document.exitFullscreen();
  await document.documentElement.requestFullscreen();
  // En pantalla completa Alt+Tab, Windows, Esc... van al equipo remoto. Mantener Esc para salir.
  await navigator.keyboard?.lock?.().catch(() => {});
  canvas.focus();
  toast('Mantén pulsada Esc para salir de pantalla completa.');
};
function say(who, text) { const p = document.createElement('p'), b = document.createElement('b'); b.textContent = who + ': '; p.append(b, text); $('log').append(p); $('log').scrollTop = 1e9; }
$('form').onsubmit = (e) => { e.preventDefault(); const t = $('text').value.trim(); if (!t) return; msg({ t: 'chat', text: t }); say('Tú', t); $('text').value = ''; };
const rows = new Map();
const ST = { waiting: 'esperando', done: 'completado', failed: 'falló', rejected: 'rechazado' };
function fileRow(u) {
  $('side').hidden = false;
  let r = rows.get(u.key);
  if (!r) { r = document.createElement('p'); rows.set(u.key, r); $('files').append(r); layout(); }
  r.textContent = `${u.dir === 'in' ? 'Recibir' : 'Enviar'} ${u.name}: ${ST[u.state] || Math.floor((u.done / (u.size || 1)) * 100) + ' %'}`;
  if (['done', 'failed', 'rejected'].includes(u.state)) rows.delete(u.key);
}
let tt;
function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('toast').hidden = true; }, 5000); }
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (live && perms.files) api.send('viewer:files', [...e.dataTransfer.files].map((f) => api.filePath(f)).filter(Boolean)); });
api.send('viewer:ready');
