'use strict';
/* global fmt, applyBrand, applyTheme */
function fmt(id) { return String(id).replace(/(\d{3})(?=\d)/g, '$1 '); }
/** Tema elegido en Ajustes: 'system' sigue a Windows; 'light' y 'dark' lo fuerzan. */
function applyTheme(t) {
  const r = document.documentElement;
  if (t === 'light' || t === 'dark') r.dataset.theme = t; else delete r.dataset.theme;
}
function applyBrand(b) {
  if (!b || applyBrand.done) return;
  applyBrand.done = true;
  const r = document.documentElement.style;
  r.setProperty('--brand', `light-dark(${b.color}, ${b.colorDark || b.color})`);
  r.setProperty('--on-brand', `light-dark(${b.onColor || '#fff'}, ${b.onColorDark || b.onColor || '#fff'})`);
  if (!document.title) document.title = b.appName;
  for (const e of document.querySelectorAll('.logo')) e.textContent = b.appName;
}
