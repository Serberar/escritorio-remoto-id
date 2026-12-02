'use strict';
/* Gestor de archivos de una sesión: navegar por el otro equipo, descargar y subir archivos o carpetas. */
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
let cwd = '', selected = null, busy = false;

const size = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB');
const parent = (p) => { const t = p.replace(/[\\/]+$/, ''); const i = t.lastIndexOf('\\'); return i <= 2 && /^[A-Za-z]:/.test(t) ? (t.length > 3 ? t.slice(0, 3) : '') : t.slice(0, i); };

async function open(p) {
  if (busy) return;
  busy = true;
  $('ferr').textContent = '';
  try {
    const r = await api.invoke('files:list', p);
    if (r.error) { $('ferr').textContent = r.error; return; }
    cwd = r.path || '';
    $('path').value = cwd;
    selected = null;
    $('get').disabled = true;
    $('up').disabled = !cwd;
    $('putFiles').disabled = $('putDir').disabled = !cwd; // en Inicio no hay carpeta donde dejar nada
    $('list').replaceChildren(...r.entries.map((e) => {
      const tr = el('tr', { className: e.dir ? 'fdir' : '', tabIndex: 0 },
        el('td', { textContent: e.name, title: e.path }),
        el('td', { textContent: e.dir ? '' : size(e.size) }),
        el('td', { textContent: e.mtime ? new Date(e.mtime).toLocaleString('es') : '' }));
      tr.onclick = () => { for (const x of $('list').children) x.classList.remove('sel'); tr.classList.add('sel'); selected = e; $('get').disabled = !!e.place && !e.dir; };
      tr.ondblclick = () => { if (e.dir) open(e.path); };
      tr.onkeydown = (k) => { if (k.key === 'Enter' && e.dir) open(e.path); };
      return tr;
    }));
    if (!r.entries.length) $('ferr').textContent = 'Carpeta vacía.';
  } finally { busy = false; }
}

$('up').onclick = () => open(parent(cwd));
$('places').onclick = () => open('');
$('reload').onclick = () => open(cwd);
$('path').onkeydown = (k) => { if (k.key === 'Enter') open($('path').value.trim()); };
$('get').onclick = async () => {
  if (!selected) return;
  $('fstat').textContent = 'Preparando ' + selected.name + '...';
  const r = await api.invoke('files:get', selected.path);
  $('fstat').textContent = r.error ? r.error : `Descargando ${r.count} archivo${r.count === 1 ? '' : 's'} (${size(r.size || 0)}) a tu carpeta de Descargas.`;
};
const put = async (kind) => {
  const r = await api.invoke('files:put', cwd, kind);
  if (r) $('fstat').textContent = r.error || (r.count ? `Subiendo ${r.count} archivo${r.count === 1 ? '' : 's'} a ${cwd}.` : '');
};
$('putFiles').onclick = () => put('files');
$('putDir').onclick = () => put('folder');
$('local').onclick = () => api.send('files:folder');

const active = new Map();
api.on('files:progress', (u) => {
  if (['done', 'failed', 'rejected'].includes(u.state)) active.delete(u.key); else active.set(u.key, u);
  const n = active.size;
  if (n) $('fstat').textContent = `${n} en curso · ${u.dir === 'in' ? 'recibiendo' : 'enviando'} ${u.name} ${Math.floor((u.done / (u.size || 1)) * 100)} %`;
  else if (u.state === 'done') { $('fstat').textContent = 'Terminado.'; if (u.dir === 'out') open(cwd); }
});
api.on('files:brand', ({ brand, theme, title }) => { applyBrand(brand); applyTheme(theme); document.title = title; });
api.send('files:ready');
open('');
