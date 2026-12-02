'use strict';
/**
 * Prueba real: abre dos copias del programa en este equipo, conecta una con otra por la red local,
 * comprueba video, raton, teclado (solo Mayus), chat, archivo, contrasena y corte desde el host.
 */
const { _electron } = require('playwright-core');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-e2e-'));
const shots = process.env.SHOTS;
const step = (s) => console.log('ok  ' + s);
async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout: ' + what); await new Promise((r) => setTimeout(r, 100)); }
}
// EXE=ruta prueba el programa empaquetado como equipo controlado (usa sus puertos reales).
const EXE = process.env.EXE, HPORT = EXE ? 47600 : 47690, UDP = EXE ? '47601' : '47691';
// SPLIT=1: el equipo controlado con el núcleo y la interfaz en procesos separados, como instalado.
const SPLIT = !!process.env.SPLIT;
async function launch(name, port) {
  const exe = name === 'host' && EXE;
  const split = name === 'host' && SPLIT, rpcFile = path.join(tmp, name + '-rpc.json');
  const env = { ...process.env, RD_PROFILE: path.join(tmp, name), RD_PORT: String(port), RD_UDP: UDP, ...(split && { RD_RPC_FILE: rpcFile }) };
  const core = split ? await _electron.launch({ executablePath: require('electron'), args: [root, '--core'], cwd: root, env: { ...env, RD_PROFILE: path.join(tmp, name + '-core') } }) : null;
  const a = await _electron.launch({ executablePath: exe || require('electron'), args: exe ? ['--user-data-dir=' + path.join(tmp, name)] : [root], cwd: root, env });
  if (core) a.coreApp = core;
  a.process().stderr.on('data', (d) => process.env.DBG && console.log(name + ' ERR', String(d).slice(0, 600)));
  a.process().on('exit', (c, sg) => process.env.DBG && console.log(name, 'EXIT', c, sg));
  a.on('window', (w) => { w.on('crash', () => console.log(name, 'CRASH', w.url())); w.on('pageerror', (e) => console.log(name, 'PAGEERR', e.message)); w.on('console', (m) => process.env.DBG && console.log(name, m.type(), m.text())); });
  const page = (f) => until(() => a.windows().find((w) => w.url().endsWith(f)), name + ' ' + f);
  const home = await page('home.html');
  await home.waitForFunction(() => document.getElementById('myid').textContent.length > 8);
  return { a, page, home };
}
(async () => {
  // Una copia que quedó de una prueba anterior se quedaría con las conexiones: mejor decirlo claro.
  const busy = await new Promise((r) => { const s = require('node:net').createServer().once('error', () => r(true)).once('listening', () => s.close(() => r(false))).listen(HPORT); });
  if (busy) throw new Error(`el puerto ${HPORT} está ocupado (¿queda abierta una copia de una prueba anterior?)`);
  const H = await launch('host', HPORT), V = await launch('visor', 47692);
  try {
    const id = (await H.home.textContent('#myid')).replace(/\s/g, '');
    step('dos equipos configurados, ID ' + id);
    await V.home.waitForSelector(`.peer:has-text("${id.slice(0, 3)} ${id.slice(3, 6)}") .dot.on`, { timeout: 20000 }).then(() => step('descubrimiento automatico en red'), () => console.log('AVISO descubrimiento UDP no visto entre dos copias del mismo equipo'));
    if (shots) for (const colorScheme of ['dark', 'light']) { await V.home.emulateMedia({ colorScheme }); await new Promise((r) => setTimeout(r, 300)); await V.home.screenshot({ path: path.join(shots, 'home-' + colorScheme + '.png') }); }

    // contrasena en el host
    await H.home.click('nav button:nth-child(2)');
    await H.home.fill('#pw1', 'Prueba-E2E-99'); await H.home.fill('#pw2', 'Prueba-E2E-99');
    await H.home.click('#pwform .primary');
    await until(async () => /guardada/.test(await H.home.textContent('#pwerr')), 'guardar contrasena');

    // conexion por IP con aprobacion
    await V.home.fill('#target', '127.0.0.1:' + HPORT);
    await V.home.click('#cform .primary');
    const viewer = await V.page('viewer.html');
    const panel = H.home; // peticiones y sesiones van en la ventana principal
    await panel.waitForSelector('#accept', { timeout: 10000 });
    if (shots) await panel.screenshot({ path: path.join(shots, 'panel-ask.png') });
    await panel.click('#accept');
    await viewer.waitForSelector('#bar:not([hidden])');
    step('aprobacion en pantalla');
    const size = await until(() => viewer.evaluate(() => { const c = document.getElementById('screen'); return c.width > 100 ? [c.width, c.height] : null; }), 'video');
    // Con varios monitores el lienzo se prepara en negro y cada vídeo llega por su lado: se espera a que haya imagen.
    const varied = await until(() => viewer.evaluate(() => { const c = document.getElementById('screen'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4 * 997) s.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); return s.size >= 5 ? s.size : null; }), 'imagen', 10000).catch(() => { throw new Error('imagen uniforme'); });
    const codec = await viewer.evaluate('conf.codec');
    step(`video ${size.join('x')} con ${codec}, ${varied} colores muestreados`);
    if (shots) { await viewer.evaluate(() => { canvas.style.visibility = 'hidden'; }); await viewer.screenshot({ path: path.join(shots, 'viewer.png') }); await viewer.evaluate(() => { canvas.style.visibility = ''; }); }

    // raton: en cada opcion de pantalla (la primera, con varios monitores, es "Todas") se mueve a un punto y se compara
    const send = (m) => viewer.evaluate((x) => msg(x), m);
    const phys = () => H.a.evaluate(({ screen }) => screen.dipToScreenPoint(screen.getCursorScreenPoint()));
    const { layoutAll, toPhysical } = require('../src/layout');
    const rectsOf = (sid) => H.a.evaluate(({ screen }, sid) => screen.getAllDisplays().filter((d) => sid === 'all' || String(d.id) === sid).map((d) => screen.dipToScreenRect(null, d.bounds)), sid);
    const before = await phys();
    const opts = await viewer.evaluate(() => [...document.getElementById('screens').options].map((o) => o.value));
    if (!opts.length) opts.push(await H.a.evaluate(({ screen }) => String(screen.getPrimaryDisplay().id)));
    for (const [i, sid] of opts.entries()) {
      if (i) { await viewer.selectOption('#screens', sid); await new Promise((r) => setTimeout(r, 400)); }
      const rs = await rectsOf(sid);
      // "Todas": en cada monitor, un punto; uno solo: el punto 0.3/0.7
      const points = sid === 'all' ? (() => { const l = layoutAll(rs); return l.parts.map((p) => ({ x: (p.c.x + p.c.width * 0.5) / l.width, y: (p.c.y + p.c.height * 0.5) / l.height, want: toPhysical(l, (p.c.x + p.c.width * 0.5) / l.width, (p.c.y + p.c.height * 0.5) / l.height) })); })()
        : [{ x: 0.3, y: 0.7, want: { x: rs[0].x + rs[0].width * 0.3, y: rs[0].y + rs[0].height * 0.7 } }];
      for (const pt of points) {
        await send({ t: 'in', k: 'move', x: pt.x, y: pt.y });
        await until(async () => { const p = await phys(); return Math.abs(p.x - pt.want.x) < 6 && Math.abs(p.y - pt.want.y) < 6; }, 'raton en ' + sid, 4000);
      }
      step('raton exacto en ' + (sid === 'all' ? 'todas las pantallas (' + points.length + ' monitores)' : 'pantalla ' + sid));
    }
    // vuelve a dejar el raton donde estaba, desde el monitor en el que estaba
    for (const sid of opts.filter((x) => x !== 'all')) {
      const [r] = await rectsOf(sid);
      if (before.x < r.x || before.y < r.y || before.x >= r.x + r.width || before.y >= r.y + r.height) continue;
      if (opts.length > 1) { await viewer.selectOption('#screens', sid); await new Promise((res) => setTimeout(res, 400)); }
      await send({ t: 'in', k: 'move', x: (before.x - r.x) / r.width, y: (before.y - r.y) / r.height });
      break;
    }
    if (opts.length > 1) { await viewer.selectOption('#screens', { index: 0 }); await new Promise((r) => setTimeout(r, 400)); }

    // teclado: Mayus pulsada y soltada sola al perder el foco
    const koffi = require('koffi');
    const key = koffi.load('user32.dll').func('short __stdcall GetAsyncKeyState(int k)');
    await send({ t: 'in', k: 'key', code: 'ShiftLeft', down: true });
    await until(() => key(0x10) < 0, 'mayus pulsada', 3000);
    await send({ t: 'in', k: 'release' });
    await until(() => key(0x10) >= 0, 'mayus soltada', 3000);
    step('teclado y liberacion de teclas');

    await viewer.click('#chat');
    await viewer.fill('#text', 'hola desde el visor'); await viewer.click('#form button');
    await panel.waitForSelector('.log:has-text("hola desde el visor")');
    step('chat');

    const f = path.join(tmp, 'informe.bin'), data = require('node:crypto').randomBytes(3e6);
    fs.writeFileSync(f, data);
    for (const x of [H.a, H.a.coreApp]) await x?.evaluate(({ app }, d) => app.setPath('downloads', d), path.join(tmp, 'dl')); // separado, guarda el núcleo
    await viewer.evaluate((p) => api.send('viewer:files', [p]), f);
    const got = await until(() => { const d = path.join(tmp, 'dl', require('../branding/branding.json').appName, 'informe.bin'); return fs.existsSync(d) && d; }, 'archivo');
    if (!fs.readFileSync(got).equals(data)) throw new Error('archivo distinto');
    step('archivo de 3 MB identico');

    // gestor de archivos: navegar, descargar una carpeta con subcarpetas y subir otra
    const tree = path.join(tmp, 'arbol'), bytes = (n) => require('node:crypto').randomBytes(n);
    fs.mkdirSync(path.join(tree, 'sub', 'mas'), { recursive: true });
    const content = { 'a.txt': bytes(1000), 'sub/b.bin': bytes(200000), 'sub/mas/c.bin': bytes(70000) };
    for (const [k, v] of Object.entries(content)) fs.writeFileSync(path.join(tree, k), v);
    await V.a.evaluate(({ app }, d) => app.setPath('downloads', d), path.join(tmp, 'vdl'));
    await viewer.click('#fileman');
    const fm = await V.page('files.html');
    await fm.waitForSelector('#list tr');
    const places = await fm.$$eval('#list tr', (r) => r.map((x) => x.textContent));
    if (!places.some((x) => /Descargas/.test(x)) || !places.some((x) => /Disco C:/.test(x))) throw new Error('sitios: ' + places);
    await fm.fill('#path', tmp);
    await fm.press('#path', 'Enter');
    await fm.waitForSelector('#list tr.fdir:has-text("arbol")');
    await fm.click('#list tr:has-text("arbol")');
    await fm.click('#get');
    const vdl = path.join(tmp, 'vdl', require('../branding/branding.json').appName, 'arbol');
    await until(() => Object.keys(content).every((k) => fs.existsSync(path.join(vdl, k))), 'carpeta descargada');
    for (const [k, v] of Object.entries(content)) if (!fs.readFileSync(path.join(vdl, k)).equals(v)) throw new Error('distinto ' + k);
    step('gestor de archivos: carpeta con subcarpetas descargada idéntica');
    const up = path.join(tmp, 'subida'), dest = path.join(tmp, 'destino');
    fs.mkdirSync(path.join(up, 'x'), { recursive: true }); fs.mkdirSync(dest);
    const upData = bytes(150000);
    fs.writeFileSync(path.join(up, 'x', 'd.bin'), upData);
    const r = await V.a.evaluate((_e, [vidPath, d]) => { const c = global.rdCore; const vid = [...c.viewers.keys()].pop(); return c.viewerFsPut(vid, [vidPath], d); }, [up, dest]);
    if (r.error) throw new Error(r.error);
    await until(() => fs.existsSync(path.join(dest, 'subida', 'x', 'd.bin')), 'carpeta subida');
    if (!fs.readFileSync(path.join(dest, 'subida', 'x', 'd.bin')).equals(upData)) throw new Error('subida distinta');
    const fuera = await fm.evaluate(() => api.invoke('files:list', 'relativa\\no'));
    if (!fuera.error) throw new Error('una ruta relativa no debe listarse');
    step('gestor de archivos: carpeta subida a la carpeta elegida; rutas relativas rechazadas');
    await fm.close();

    // sonido: suena un tono corto y flojo en el equipo controlado y le llegan paquetes al visor
    const audio0 = await viewer.evaluate(() => audioPackets);
    await H.home.evaluate(() => { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.03; o.frequency.value = 440; o.connect(g).connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close(); }, 1500); });
    const packets = await until(async () => { const n = await viewer.evaluate(() => audioPackets); return n - audio0 > 20 ? n - audio0 : null; }, 'sonido', 8000);
    const decoding = await viewer.evaluate(() => !!audioDec && audioDec.state === 'configured');
    if (!decoding) throw new Error('el sonido llega pero no se descodifica');
    step(`sonido del equipo remoto: ${packets} paquetes Opus recibidos y descodificados`);

    // equipo sin sonido: si no se puede capturar, la imagen sigue y el visor avisa solo del sonido
    const capWin = await until(() => (H.a.coreApp || H.a).windows().find((w) => w.url().endsWith('panel.html')), 'captura');
    await capWin.evaluate(() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = (c) => (c.audio ? Promise.reject(new Error('Could not start audio source')) : real(c)); });
    await viewer.click('#sound'); await viewer.click('#sound'); // quitar y poner: se vuelve a pedir la captura con sonido
    await until(async () => /no puede enviar su sonido/.test(await viewer.evaluate(() => (document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent))), 'aviso de sin sonido', 10000);
    const f0 = await viewer.evaluate(() => { window.__f = 0; const d = document.getElementById('screen'); return d.width; });
    await H.home.evaluate(() => { document.body.style.background = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); });
    await until(() => viewer.evaluate(() => !/capturar la pantalla/.test(document.getElementById('toast').textContent) && document.getElementById('screen').width > 100), 'imagen sin sonido', 5000);
    step('equipo sin sonido: la imagen sigue (' + f0 + ' px de ancho) y solo se avisa del sonido');

    // pizarra: un trazo dibujado en el visor aparece en el otro equipo (ventanas transparentes por monitor)
    await viewer.click('#draw');
    const cb = await viewer.locator('#screen').boundingBox();
    await viewer.mouse.move(cb.x + cb.width * 0.3, cb.y + cb.height * 0.3);
    await viewer.mouse.down();
    for (let i = 1; i <= 10; i++) await viewer.mouse.move(cb.x + cb.width * (0.3 + i * 0.02), cb.y + cb.height * 0.3 + i * 3);
    await viewer.mouse.up();
    const hostApp = H.a.coreApp || H.a;
    const inkWin = await until(() => hostApp.windows().find((w) => w.url().endsWith('ink.html')), 'ventana de pizarra', 5000);
    const pts = await until(async () => { const n = await inkWin.evaluate(() => [...strokes.values()].reduce((a, x) => a + x.p.length / 2, 0)).catch(() => 0); return n >= 8 ? n : null; }, 'trazo en el otro equipo', 5000);
    await viewer.click('#draw'); // salir del modo pizarra borra los trazos
    await until(async () => (await inkWin.evaluate(() => strokes.size)) === 0, 'borrar pizarra', 5000);
    step(`pizarra: ${pts} puntos del trazo llegan al otro equipo y se borran al salir`);

    // grabación: opción desactivada por defecto; al activarla aparece el botón, y el equipo controlado ve que se graba
    if (!(await viewer.$eval('#rec', (x) => x.hidden))) throw new Error('el botón Grabar debe venir oculto');
    await V.a.evaluate(() => { const c = global.rdCore; c.cfg.data.settings.recording = true; c.changed(); });
    await until(() => viewer.$eval('#rec', (x) => !x.hidden), 'botón Grabar', 5000);
    await viewer.evaluate(() => { document.getElementById('more').open = true; }); // está en el menú Más
    await viewer.click('#rec');
    await H.home.waitForSelector('.recflag:not([hidden])', { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 3000));
    await viewer.evaluate(() => { document.getElementById('more').open = true; });
    await viewer.click('#rec');
    await H.home.waitForSelector('.recflag', { state: 'hidden', timeout: 5000 });
    const recDir = path.join(tmp, 'vdl', require('../branding/branding.json').appName, 'Grabaciones');
    const recFile = await until(() => { try { const f = fs.readdirSync(recDir).find((x) => x.endsWith('.webm')); return f && fs.statSync(path.join(recDir, f)).size > 10000 && path.join(recDir, f); } catch { return null; } }, 'grabación');
    if (fs.readFileSync(recFile).subarray(0, 4).toString('hex') !== '1a45dfa3') throw new Error('la grabación no es un webm');
    step(`grabación de la sesión: ${Math.round(fs.statSync(recFile).size / 1024)} KB, y el otro equipo ve el aviso`);

    // teclado con traducción: el texto llega tal cual, también ñ, tildes y €. Con el núcleo separado en el mismo
    // equipo, Windows no deja claro qué ventana está delante para el texto inyectado: se prueba solo todo junto (el
    // camino del mensaje es el mismo que el del teclado normal, que sí se prueba separado).
    if (!SPLIT) {
    await H.home.click('nav [data-tab="t-home"]');
    await H.a.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('home.html')); w.show(); w.focus(); });
    await H.home.fill('#filter', '');
    // Como una persona: clic remoto en la caja de búsqueda del otro equipo (Windows no deja ponerse delante solo).
    {
      const box = await H.home.evaluate(() => { const r = document.getElementById('filter').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      const pt = await H.a.evaluate(({ BrowserWindow, screen }, b) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('home.html')); const c = w.getContentBounds(); return screen.dipToScreenPoint({ x: Math.round(c.x + b.x), y: Math.round(c.y + b.y) }); }, box);
      const sel = await viewer.evaluate(() => document.getElementById('screens').value || 'all');
      const rs = await rectsOf(sel);
      const l = layoutAll(rs);
      const q = l.parts.find((x) => pt.x >= x.rect.x && pt.x < x.rect.x + x.rect.width && pt.y >= x.rect.y && pt.y < x.rect.y + x.rect.height) || l.parts[0];
      const at = { x: (q.c.x + ((pt.x - q.rect.x) / q.rect.width) * q.c.width) / l.width, y: (q.c.y + ((pt.y - q.rect.y) / q.rect.height) * q.c.height) / l.height };
      await viewer.evaluate((p) => { msg({ t: 'in', k: 'move', ...p }); msg({ t: 'in', k: 'btn', b: 0, down: true, ...p }); msg({ t: 'in', k: 'btn', b: 0, down: false, ...p }); }, at);
    }
    await new Promise((r) => setTimeout(r, 500));
    await viewer.evaluate(() => { document.getElementById('translate').checked = true; for (const ch of 'Año €') msg({ t: 'in', k: 'text', text: ch }); });
    if (process.env.DBG) console.log('foco antes de escribir:', await H.home.evaluate(() => document.activeElement?.id + ' ' + document.hasFocus()), await H.a.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.webContents.getURL().split('/').pop()));
    await until(async () => (await H.home.inputValue('#filter')) === 'Año €', 'texto traducido', 5000).catch(async (e) => { if (process.env.DBG) console.log('valor:', JSON.stringify(await H.home.inputValue('#filter'))); throw e; });
    await H.home.fill('#filter', '');
    await viewer.evaluate(() => { document.getElementById('translate').checked = false; });
    step('teclado con traducción: "Año €" escrito tal cual');
    } else console.log('--  teclado con traducción: se prueba sin SPLIT');

    // cortar desde el host
    await panel.click('.danger');
    await until(async () => /cerró la sesión/.test(await viewer.textContent('#status')), 'corte del host');
    step('el equipo controlado puede cortar');

    // reconectar con contrasena
    await viewer.click('#again');
    await viewer.waitForSelector('#auth:not([hidden])');
    await viewer.fill('#pw', 'incorrecta1'); await viewer.click('#auth button');
    await until(async () => /incorrecta/.test(await viewer.textContent('#status')), 'rechazo de contrasena');
    await viewer.fill('#pw', 'Prueba-E2E-99'); await viewer.click('#auth button');
    await viewer.waitForSelector('#bar:not([hidden])');
    await until(() => viewer.evaluate(() => !!conf && !waitKey), 'video tras reconectar');
    if (!(await H.a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().endsWith('home.html') && w.isVisible())))) throw new Error('ventana principal oculta durante la sesion');
    if (await H.a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().endsWith('panel.html') && w.isVisible()))) throw new Error('la ventana de captura no debe verse');
    step('contrasena correcta/incorrecta y aviso visible');

    console.log('E2E COMPLETO');
  } catch (e) {
    if (process.env.DBG) {
      for (const n of ['host', 'visor']) { try { console.log(n, fs.readFileSync(path.join(tmp, n, 'audit.jsonl'), 'utf8')); } catch {} }
      const pg = H.a.windows().find((w) => w.url().endsWith('panel.html')), vw = V.a.windows().find((w) => w.url().endsWith('viewer.html'));
      if (pg) console.log('panel', await pg.evaluate(() => JSON.stringify([...caps.values()].map((c) => ({ o: c.o, sent: c.sent, acked: c.acked, frames: c.frames, enc: c.enc?.state, w: c.w, h: c.h, conf: c.conf, last: !!c.last })))).catch(String));
      console.log('host home', await H.home.evaluate(() => JSON.stringify({ ses: document.getElementById('sessions').innerHTML.length, st: st && st.sessions, url: location.href })).catch(String), await H.a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL().split('/').pop() + ':' + w.isVisible())).catch(String));
      console.log('host core', await H.a.evaluate(() => { const c = global.rdCore; return JSON.stringify({ asks: c.asks.size, ses: [...(c.server?.sessions.values() || [])].map((s) => ({ a: s.authorized, peer: s.peer && s.peer.id })), ready: c.panelReady, port: c.livePort }); }).catch(String));
      if (vw) console.log('viewer', await vw.evaluate(() => JSON.stringify({ live, conf, waitKey, dec: dec?.state, q: dec?.decodeQueueSize, frames, st: document.getElementById('status').textContent, w: canvas.width })).catch(String));
    }
    throw e;
  } finally {
    await V.a.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await H.a.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await H.a.coreApp?.evaluate(({ app }) => app.exit(0)).catch(() => {});
    for (const x of [V.a, H.a, H.a.coreApp]) { try { x?.process().kill(); } catch { /* ya cerrado */ } } // que no quede ninguno escuchando
    await new Promise((r) => setTimeout(r, 800));
    if (process.env.KEEP) console.log("datos en " + tmp); else try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* que no tape el fallo real */ }
  }
})().catch((e) => { console.error('FALLO', e.message); process.exit(1); });
