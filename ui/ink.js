'use strict';
/* Pizarra en el equipo controlado: trazos que dibuja quien controla, sobre este monitor. Se borran solos. */
const c = document.getElementById('c'), g = c.getContext('2d');
const strokes = new Map(); // id -> { p: [x, y, ...] en DIP de pantalla, last }
const KEEP = 8000, FADE = 1500;

function resize() { c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; }
addEventListener('resize', resize);
resize();

api.on('ink:draw', ({ s, p }) => {
  const st = strokes.get(s) || { p: [] };
  st.p.push(...p);
  st.last = performance.now();
  strokes.set(s, st);
});
api.on('ink:clear', () => strokes.clear());

function frame() {
  const now = performance.now();
  g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, -screenX * devicePixelRatio, -screenY * devicePixelRatio);
  g.clearRect(screenX, screenY, innerWidth, innerHeight);
  g.lineCap = g.lineJoin = 'round';
  for (const [id, st] of strokes) {
    const age = now - st.last;
    if (age > KEEP + FADE) { strokes.delete(id); continue; }
    g.globalAlpha = age > KEEP ? 1 - (age - KEEP) / FADE : 1;
    g.strokeStyle = '#e11d48';
    g.lineWidth = 4;
    g.beginPath();
    for (let i = 0; i + 1 < st.p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, st.p[i], st.p[i + 1]);
    g.stroke();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
