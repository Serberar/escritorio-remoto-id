'use strict';
/**
 * Disco del equipo controlado para el gestor de archivos: listar carpetas, recorrer una carpeta para enviarla entera
 * y comprobar una carpeta de destino. Todo pasa por asUser: con el núcleo como SYSTEM, Windows comprueba los permisos
 * como si lo hiciera el usuario de la sesión, así que nadie ve ni escribe más de lo que vería él.
 */
const fs = require('node:fs');
const path = require('node:path');

const MAX_LIST = 3000, MAX_FILES = 20000, MAX_DEPTH = 32;

/**
 * @param {Function} asUser   asUser(fn): fn síncrona con los permisos del usuario
 * @param {Function} folders  () => [{ name, path }] carpetas del usuario (Escritorio, Documentos, Descargas)
 */
function makeFs(asUser, folders) {
  const abs = (p) => { if (!path.isAbsolute(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return path.resolve(p); };
  return {
    /** '' -> carpetas del usuario y unidades. Si no, el contenido: carpetas primero. */
    async list(p) {
      if (!p) {
        const drives = asUser(() => 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => l + ':\\').filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }));
        return [...folders().filter((f) => f.path).map((f) => ({ name: f.name, path: f.path, dir: true, place: true })), ...drives.map((d) => ({ name: 'Disco ' + d.slice(0, 2), path: d, dir: true, place: true }))];
      }
      const dir = abs(p);
      return asUser(() => {
        const out = [];
        for (const e of fs.readdirSync(dir, { withFileTypes: true }).slice(0, MAX_LIST)) {
          const full = path.join(dir, e.name);
          try {
            const st = fs.lstatSync(full);
            if (st.isSymbolicLink()) continue; // enlaces y uniones: pueden dar vueltas
            out.push({ name: e.name, path: full, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs });
          } catch { /* sin permiso para verlo: se omite */ }
        }
        return out.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
      });
    },
    /** Archivos a enviar: uno, o todos los de una carpeta con su ruta relativa ("carpeta/sub/a.txt"). */
    async walk(p) {
      const start = abs(p);
      return asUser(() => {
        const st = fs.statSync(start);
        if (!st.isDirectory()) return [{ file: start, rel: path.basename(start), size: st.size }];
        const out = [], top = path.basename(start) || 'disco';
        const visit = (dir, rel, depth) => {
          if (depth > MAX_DEPTH) return;
          let list;
          try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
          for (const e of list) {
            const full = path.join(dir, e.name);
            let s;
            try { s = fs.lstatSync(full); } catch { continue; }
            if (s.isSymbolicLink()) continue;
            if (s.isDirectory()) visit(full, rel + '/' + e.name, depth + 1);
            else if (s.isFile()) {
              if (out.length >= MAX_FILES) throw Object.assign(new Error('too_many'), { code: 'too_many' });
              out.push({ file: full, rel: rel + '/' + e.name, size: s.size });
            }
          }
        };
        visit(start, top, 0);
        return out;
      });
    },
    isDir(p) {
      try { return path.isAbsolute(p) && asUser(() => fs.statSync(p).isDirectory()); } catch { return false; }
    },
  };
}

module.exports = { makeFs };
