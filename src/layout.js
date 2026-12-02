'use strict';
/**
 * Cómo se juntan varios monitores en una sola imagen ("Todas las pantallas").
 *
 * Si están uno al lado de otro, se igualan en altura; si están uno encima de otro, en anchura. Así un monitor de
 * menos resolución no se ve más pequeño. En cualquier otra colocación se respetan tal cual.
 * Cada parte guarda dónde va en la imagen (c) y su rectángulo real en píxeles físicos (rect) para llevar el ratón.
 */
const GAP = 8; // tolerancia de solape entre monitores, en píxeles

function layoutAll(rects) {
  const row = [...rects].sort((a, b) => a.x - b.x), col = [...rects].sort((a, b) => a.y - b.y);
  const apart = (l, pos, size) => l.every((r, i) => !i || r[pos] >= l[i - 1][pos] + l[i - 1][size] - GAP);
  if (apart(row, 'x', 'width')) return line(row, 'height', 'width', 'x', 'y');
  if (apart(col, 'y', 'height')) return line(col, 'width', 'height', 'y', 'x');
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  return {
    width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y,
    parts: rects.map((rect) => ({ rect, c: { x: rect.x - x, y: rect.y - y, width: rect.width, height: rect.height } })),
  };
}
/** En fila (o columna): misma altura (o anchura) para todos, uno tras otro. */
function line(list, same, grow, along, across) {
  const size = Math.max(...list.map((r) => r[same]));
  let at = 0;
  const parts = list.map((rect) => {
    const len = Math.round((rect[grow] * size) / rect[same]);
    const c = { [along]: at, [across]: 0, [grow]: len, [same]: size };
    at += len;
    return { rect, c };
  });
  return { [grow]: at, [same]: size, parts };
}

/** Punto de la imagen (0..1) -> píxel físico. Fuera de las partes (huecos) se lleva a la más cercana. */
function toPhysical(layout, nx, ny) {
  const px = nx * layout.width, py = ny * layout.height;
  let best = null, dist = Infinity;
  for (const p of layout.parts) {
    const dx = Math.max(p.c.x - px, 0, px - (p.c.x + p.c.width)), dy = Math.max(p.c.y - py, 0, py - (p.c.y + p.c.height));
    const d = dx * dx + dy * dy;
    if (d < dist) { dist = d; best = p; }
  }
  const cl = (n) => Math.max(0, Math.min(1, n));
  const u = cl((px - best.c.x) / best.c.width), v = cl((py - best.c.y) / best.c.height);
  return { x: best.rect.x + u * (best.rect.width - 1), y: best.rect.y + v * (best.rect.height - 1) };
}

module.exports = { layoutAll, toPhysical };
