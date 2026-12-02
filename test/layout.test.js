'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { layoutAll, toPhysical } = require('../src/layout');

test('lado a lado: se igualan en altura', () => {
  // como un portátil 1920x1080 a la derecha de un monitor 2560x1440
  const big = { x: -2560, y: 0, width: 2560, height: 1440 }, small = { x: 0, y: 0, width: 1920, height: 1080 };
  const l = layoutAll([small, big]);
  assert.equal(l.height, 1440);
  assert.equal(l.width, 2560 + 2560);
  assert.deepEqual(l.parts.map((p) => p.rect), [big, small]); // de izquierda a derecha
  assert.deepEqual(l.parts[1].c, { x: 2560, y: 0, width: 2560, height: 1440 });
  // el centro de cada mitad cae en el centro de su monitor
  const a = toPhysical(l, 0.25, 0.5), b = toPhysical(l, 0.75, 0.5);
  assert.ok(Math.abs(a.x - (-1280)) < 2 && Math.abs(a.y - 720) < 2);
  assert.ok(Math.abs(b.x - 960) < 2 && Math.abs(b.y - 540) < 2);
  // las esquinas no se salen
  assert.deepEqual(toPhysical(l, 0, 0), { x: -2560, y: 0 });
  assert.deepEqual(toPhysical(l, 1, 1), { x: 1919, y: 1079 });
});

test('uno encima de otro: se igualan en anchura', () => {
  const top = { x: 0, y: -1440, width: 2560, height: 1440 }, bottom = { x: 0, y: 0, width: 1920, height: 1080 };
  const l = layoutAll([bottom, top]);
  assert.equal(l.width, 2560);
  assert.equal(l.height, 2880);
  const b = toPhysical(l, 0.5, 0.75);
  assert.ok(Math.abs(b.x - 960) < 2 && Math.abs(b.y - 540) < 2);
});

test('colocación irregular: tal cual, y los huecos llevan al monitor más cercano', () => {
  const a = { x: 0, y: 0, width: 1000, height: 1000 }, b = { x: 500, y: 1000, width: 1000, height: 500 }; // solapan en horizontal y en vertical no
  const c = { x: 1500, y: 0, width: 200, height: 200 };
  const l = layoutAll([a, b, c]);
  assert.equal(l.width, 1700);
  assert.equal(l.height, 1500);
  const p = toPhysical(l, 1700 * 0.0001 / 1700 + 0.9, 0.9); // abajo a la derecha, fuera de c, cerca de b
  assert.ok(p.x >= b.x && p.y >= b.y);
});
