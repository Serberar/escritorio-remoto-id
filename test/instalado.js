'use strict';
/**
 * Prueba de la versión instalada en este equipo (servicio + núcleo como SYSTEM). Un visor de desarrollo se conecta
 * a 127.0.0.1:47600; alguien tiene que pulsar Aceptar en la ventana del programa. Después, sin tocar nada:
 *   1. ratón dentro del Administrador de tareas (ventana de administrador),
 *   2. aviso de UAC visto y cerrado con Esc desde la sesión,
 *   3. Ctrl + Alt + Supr generado desde la sesión y cerrado con Esc.
 * Uso: npm run instalado   (SHOTS=carpeta guarda lo que se vio)
 */
const { _electron } = require('playwright-core');
const koffi = require('koffi');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { layoutAll } = require('../src/layout');

const root = path.join(__dirname, '..'), shots = process.env.SHOTS;
const u32 = koffi.load('user32.dll');
u32.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t v)')(-4); // píxeles reales en todos los monitores
const POINT = koffi.struct('POINT', { x: 'int32', y: 'int32' }), RECT = koffi.struct('RECT', { l: 'int32', t: 'int32', r: 'int32', b: 'int32' });
const GetCursorPos = u32.func('bool __stdcall GetCursorPos(_Out_ POINT *p)');
const FindWindowW = u32.func('void * __stdcall FindWindowW(const char16_t *cls, const char16_t *name)');
const GetWindowRect = u32.func('bool __stdcall GetWindowRect(void *h, _Out_ RECT *r)');
const SetForegroundWindow = u32.func('bool __stdcall SetForegroundWindow(void *h)');
const PostMessageW = u32.func('bool __stdcall PostMessageW(void *h, uint32_t msg, uintptr_t w, intptr_t l)');
void POINT; void RECT;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(200); } };
let failed = 0;
const step = (ok, text) => { if (!ok) failed++; console.log((ok ? 'ok  ' : 'MAL ') + text); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-inst-'));
  const a = await _electron.launch({ executablePath: require('electron'), args: [root], cwd: root, env: { ...process.env, RD_PROFILE: dir, RD_PORT: '47895', RD_UDP: '47896' } });
  try {
    const home = await until(() => a.windows().find((w) => w.url().endsWith('home.html')), 30000);
    await home.waitForFunction(() => document.getElementById('myid').textContent.length > 8);
    await home.fill('#target', '127.0.0.1:47600');
    await home.click('#cform .primary');
    const viewer = await until(() => a.windows().find((w) => w.url().endsWith('viewer.html')), 15000);
    console.log('Pulsa Aceptar en la ventana de Escritorio Remoto ID y no toques nada hasta el final.');
    if (!(await until(() => viewer.evaluate(() => !document.getElementById('bar').hidden), 120000))) throw new Error('no se aceptó: ' + await viewer.textContent('#status'));
    const dims = () => viewer.evaluate(() => [canvas.width, canvas.height]);
    // Se trabaja con "Todas las pantallas" (por defecto se ve solo el principal).
    if (await viewer.evaluate(() => [...document.getElementById('screens').options].some((o) => o.value === 'all'))) { await viewer.selectOption('#screens', 'all'); await wait(1500); }
    const normal = await until(async () => { const d = await dims(); return d[0] > 100 ? d : null; }, 15000);
    const shot = async (name) => {
      if (!shots) return;
      const data = await viewer.evaluate(() => document.getElementById('screen').toDataURL('image/png'));
      fs.writeFileSync(path.join(shots, name), Buffer.from(data.split(',')[1], 'base64'));
    };
    const key = (code) => viewer.evaluate((c) => { msg({ t: 'in', k: 'key', code: c, down: true }); msg({ t: 'in', k: 'key', code: c, down: false }); }, code);
    const secureShown = () => until(async () => { const d = await dims(); return d[0] !== normal[0] ? d : null; }, 15000);
    const secureGone = () => until(async () => { const d = await dims(); return d[0] === normal[0] ? d : null; }, 15000);

    // 1. Administrador de tareas: ventana de administrador.
    const rects = await a.evaluate(({ screen }) => screen.getAllDisplays().map((d) => screen.dipToScreenRect(null, d.bounds)));
    const lay = layoutAll(rects);
    const toImage = (p) => {
      const q = lay.parts.find((x) => p.x >= x.rect.x && p.x < x.rect.x + x.rect.width && p.y >= x.rect.y && p.y < x.rect.y + x.rect.height);
      return { x: (q.c.x + ((p.x - q.rect.x) / q.rect.width) * q.c.width) / lay.width, y: (q.c.y + ((p.y - q.rect.y) / q.rect.height) * q.c.height) / lay.height };
    };
    cp.spawn('taskmgr.exe', { detached: true, stdio: 'ignore' }).unref();
    const tm = await until(() => FindWindowW('TaskManagerWindow', null), 10000);
    await wait(2500);
    SetForegroundWindow(tm);
    const r = {}; GetWindowRect(tm, r);
    let hits = 0;
    for (const [fx, fy] of [[0.3, 0.4], [0.6, 0.5], [0.45, 0.7]]) {
      const p = { x: Math.round(r.l + (r.r - r.l) * fx), y: Math.round(r.t + (r.b - r.t) * fy) };
      await viewer.evaluate((m) => msg(m), { t: 'in', k: 'move', ...toImage(p) });
      await wait(500);
      const c = {}; GetCursorPos(c);
      if (Math.abs(c.x - p.x) < 8 && Math.abs(c.y - p.y) < 8) hits++;
    }
    step(hits === 3, `ratón dentro del Administrador de tareas (${hits}/3 puntos)`);
    PostMessageW(tm, 0x10, 0, 0); // WM_CLOSE

    // 2. Aviso de UAC.
    const uac = cp.spawn('powershell.exe', ['-NoProfile', '-Command', 'try { Start-Process cmd.exe -ArgumentList "/c exit" -Verb RunAs; exit 0 } catch { exit 7 }'], { stdio: 'ignore' });
    const uacExit = new Promise((res) => uac.on('exit', res));
    step(!!(await secureShown()), 'aviso de UAC visto en el visor');
    await wait(1500); await shot('uac.png');
    await key('Escape');
    const code = await Promise.race([uacExit, wait(20000).then(() => 'sigue abierto')]);
    step(code === 7, 'aviso de UAC cerrado con No desde la sesión' + (code === 7 ? '' : ` (resultado: ${code === 0 ? 'se aceptó' : code})`));
    step(!!(await secureGone()), 'vuelve la imagen normal');

    // 3. Ctrl + Alt + Supr.
    await wait(1000);
    await viewer.evaluate(() => msg({ t: 'in', k: 'sas' }));
    step(!!(await secureShown()), 'Ctrl + Alt + Supr desde la sesión');
    await wait(1500); await shot('ctrl-alt-supr.png');
    await key('Escape');
    step(!!(await secureGone()), 'pantalla de seguridad cerrada con Esc');
    console.log(failed ? 'INSTALADO CON FALLOS' : 'INSTALADO COMPLETO');
  } finally {
    await a.evaluate(({ app }) => app.exit(0)).catch(() => {});
  }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FALLO', e.message); process.exit(1); });
