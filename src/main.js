'use strict';
/**
 * Punto de entrada. Tres modos:
 *  - Todo junto: núcleo (core.js) e interfaz (ui.js) en este proceso, como el usuario. Portable y desarrollo.
 *  - --core: solo el núcleo, sin ventanas visibles. Instalado lo lanza el servicio como SYSTEM.
 *  - Interfaz conectada: solo la interfaz, hablando con el núcleo por rpc.js (instalado, o RD_RPC_FILE en pruebas).
 */
const { app, dialog, session, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { RotatingFile } = require('./log');
const { Core } = require('./core');
const { UI } = require('./ui');
const { RpcServer, RpcClient } = require('./rpc');

const ROOT = path.join(__dirname, '..');
const brand = JSON.parse(fs.readFileSync(path.join(ROOT, 'branding', 'branding.json'), 'utf8'));
const dev = !app.isPackaged;
const winuser = require('./winuser');
const asCore = process.argv.includes('--core');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
// El lanzador portable pasa su propia ruta; es el archivo que se sustituye al actualizar.
const portableExe = (() => {
  const p = arg('portable');
  return p && path.isAbsolute(p) && /\.exe$/i.test(p) && fs.existsSync(p) ? p : null;
})();
// Instalado para todo el equipo: hay servicio, y el núcleo corre aparte como SYSTEM. El portable lleva el mismo
// archivo del servicio dentro, pero no lo usa.
const SERVICE_EXE = path.join(path.dirname(process.execPath), 'resources', 'servicio', 'EscritorioRemotoIDServicio.exe');
const installed = !dev && !portableExe && fs.existsSync(SERVICE_EXE);
const system = asCore && winuser.isSystem();
// Quién actualiza: el portable a sí mismo; instalado, el núcleo como SYSTEM con el instalador.
const updateKind = dev ? null : portableExe ? 'portable' : system ? 'machine' : null;
const SHARED = path.join(process.env.ProgramData || 'C:\\ProgramData', 'EscritorioRemotoID');
// Solo en desarrollo: permite abrir dos copias en el mismo equipo para probar.
if (dev && process.env.RD_PROFILE) app.setPath('userData', path.resolve(process.env.RD_PROFILE));
else if (system) {
  // Datos del núcleo como SYSTEM: en ProgramData, cerrados a los usuarios.
  const dir = path.join(SHARED, 'nucleo');
  fs.mkdirSync(dir, { recursive: true });
  try { require('./acl').lockDir(SHARED, true); require('./acl').lockDir(dir); } catch { /* se intenta en cada arranque */ }
  app.setPath('userData', dir);
}
app.setAppUserModelId(brand.appId);
const PORT = (dev && Number(process.env.RD_PORT)) || brand.port || 47600;
const UDP = (dev && Number(process.env.RD_UDP)) || brand.discoveryPort || 47601;

const log = new RotatingFile(path.join(app.getPath('userData'), 'app.log'), 1024 * 1024);
const note = (what, e) => log.append(`${new Date().toISOString()} ${what}: ${e?.stack || e?.message || e || ''}`);
process.on('unhandledRejection', (e) => note('rechazo sin capturar', e));
process.on('uncaughtException', (e) => fatal(e));
const appFolder = brand.appName.replace(/[<>:"/\\|?*]/g, '_');
// Como SYSTEM, los archivos recibidos van a las Descargas del usuario de la sesión y se escriben con sus permisos.
const downloadsDir = system
  ? () => { const d = winuser.userDownloads(); if (!d) throw new Error('no_user'); return path.join(d, appFolder); }
  : () => path.join(app.getPath('downloads'), appFolder);
let core, ui, rpc;
// Dónde deja el núcleo la dirección y la clave del canal local: un archivo por sesión de Windows. En pruebas, RD_RPC_FILE.
const rpcFile = process.env.RD_RPC_FILE || (installed || system ? path.join(SHARED, 'sesiones', winuser.sessionId() + '.json') : null);
const role = asCore ? 'core' : rpcFile ? 'client' : 'alone';

// ---------------------------------------------------------------- actualizaciones
// Tras actualizar el portable, la copia nueva espera a que la vieja suelte el bloqueo de instancia única.
const waitPid = Number(arg('wait-pid'));
if (waitPid > 0 && waitPid !== process.pid) {
  const end = Date.now() + 20_000, nap = new Int32Array(new SharedArrayBuffer(4));
  while (Date.now() < end) { try { process.kill(waitPid, 0); } catch { break; } Atomics.wait(nap, 0, 0, 200); }
}
const showMark = () => path.join(app.getPath('userData'), 'actualizado-con-ventana');
/** Tras una actualización la ventana vuelve como estaba. */
function startVisible() {
  if (process.argv.includes('--hidden')) return false;
  if (!process.argv.includes('--updated')) return true;
  try { fs.rmSync(showMark()); return true; } catch { return false; }
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(main).catch((e) => { note('no arranca', e); dialog.showErrorBox(brand.appName, 'El programa no puede arrancar.\n\n' + String(e.message || e)); app.exit(1); });

/** Error inesperado: se apunta, se cortan las sesiones y se reinicia (como mucho una vez por minuto). */
function fatal(e) {
  note('error grave', e);
  const mark = path.join(app.getPath('userData'), 'ultimo-reinicio');
  let last = 0;
  try { last = Number(fs.readFileSync(mark, 'utf8')) || 0; } catch { /* primer fallo */ }
  try { shutdown(); } catch { /* se sale igualmente */ }
  if (role !== 'core' && Date.now() - last > 60_000) { // al núcleo lo vuelve a lanzar el servicio
    try { fs.writeFileSync(mark, String(Date.now())); app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== '--hidden'), '--hidden'] }); } catch { /* sin reinicio */ }
  }
  app.exit(1);
}
/** Cierra de verdad: deja de escuchar, corta sesiones y sale aunque algo se atasque. */
let quitting = false;
function shutdown() {
  if (quitting) return;
  quitting = true;
  ui?.shutdown();
  core?.shutdown();
  rpc?.close?.();
  rpc?.stop?.();
  setTimeout(() => app.exit(0), 3000);
}

async function main() {
  // Permisos de las ventanas: la captura solo para el panel; pantalla completa y teclado solo para los visores.
  const allowed = (wc, perm) => ((perm === 'display-capture' || perm === 'media') && !!core?.isPanel(wc)) // pantalla y su sonido
    || ((perm === 'fullscreen' || perm === 'keyboardLock') && !!ui?.isViewer(wc));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(allowed(wc, perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => allowed(wc, perm));
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
  });
  Menu.setApplicationMenu(null);
  app.on('window-all-closed', () => {});
  app.on('before-quit', shutdown);
  app.on('child-process-gone', (_e, d) => note('proceso auxiliar caido', `${d.type} ${d.reason}`));

  if (role === 'client') return startClient();
  core = new Core({
    brand, note, dev, port: PORT, udp: UDP, downloadsDir, asUser: system ? winuser.asUser : undefined,
    agentExe: system ? [path.join(path.dirname(SERVICE_EXE), 'EscritorioRemotoIDAgente.exe'), path.join(ROOT, 'build', 'servicio', 'EscritorioRemotoIDAgente.exe')].find((f) => fs.existsSync(f)) : undefined,
    folders: system ? () => [['Escritorio', 'desktop'], ['Documentos', 'documents'], ['Descargas', 'downloads']].map(([name, k]) => ({ name, path: winuser.userFolder(k) })) : undefined,
    canAdmin: system ? () => winuser.userIsAdmin() : undefined,
    initialPasswordFile: system ? path.join(SHARED, 'clave-inicial.txt') : undefined,
    autoName: system ? () => winuser.sessionUser()?.user || require('node:os').hostname() : undefined, // Pruebas (sin empaquetar): RD_TEST_SERVICE hace que el núcleo se comporte como el del servicio.
    mode: system || (dev && process.env.RD_TEST_SERVICE) ? 'service' : role,
    ui: { askFile: (vid, f) => ui.askFile(vid, f) },
    update: updateKind && {
      kind: updateKind, portableExe,
      beforeApply: () => { if (ui?.isHomeVisible()) fs.writeFileSync(showMark(), ''); else fs.rmSync(showMark(), { force: true }); },
    },
  });
  core.on('quit', () => app.quit());
  if (dev) global.rdCore = core; // pruebas: estado interno
  if (role === 'core') {
    rpc = new RpcServer(core, { token: newToken() });
    await core.start();
    const port = await rpc.listen();
    publishRpc(port);
    // Si cambia el usuario de la sesión (inicia o cierra sesión), clave nueva: la interfaz anterior queda fuera.
    if (system) setInterval(() => { if (userKey() !== rpcUser) { rpc.rotate(newToken()); publishRpc(port); } }, 3000);
    return;
  }
  await core.start();
  ui = new UI({ brand, core, note, downloadsDir, autostart: !dev });
  ui.start(startVisible());
  app.on('second-instance', () => ui.showHome());
}

/** Interfaz sola: el núcleo está en otro proceso. */
function startClient() {
  rpc = new RpcClient({
    find: () => { try { const j = JSON.parse(fs.readFileSync(rpcFile, 'utf8')); return j.port && j.token ? j : null; } catch { return null; } },
    ui: { askFile: (vid, f) => ui.askFile(vid, f) },
  });
  // Los registros que puede abrir el usuario son los de su interfaz: los del núcleo están cerrados a los usuarios.
  ui = new UI({ brand, core: rpc, note, downloadsDir, autostart: false, logDir: app.getPath('userData') });
  rpc.on('link', () => ui.pushHome());
  ui.start(startVisible());
  rpc.start();
  app.on('second-instance', () => ui.showHome());
}
const newToken = () => require('node:crypto').randomBytes(32).toString('base64url');
let rpcUser = null;
/** DOMINIO\usuario con la sesión iniciada, o '' en la pantalla de inicio. */
function userKey() { const u = winuser.sessionUser(); return u ? `${u.domain}\\${u.user}` : ''; }
/**
 * Deja la dirección y la clave del canal local en el archivo de esta sesión. Como SYSTEM, la carpeta solo la
 * escriben SYSTEM y los administradores, y el archivo lo lee además el usuario de la sesión, nadie más.
 */
function publishRpc(port) {
  const data = JSON.stringify({ port, token: rpc.token.toString(), pid: process.pid });
  fs.mkdirSync(path.dirname(rpcFile), { recursive: true });
  if (!system) { fs.writeFileSync(rpcFile + '.tmp', data); return fs.renameSync(rpcFile + '.tmp', rpcFile); }
  const acl = require('./acl');
  acl.lockDir(path.dirname(rpcFile), true);
  rpcUser = userKey();
  fs.rmSync(rpcFile, { force: true });
  fs.writeFileSync(rpcFile, data, { flag: 'wx' });
  acl.grantRead(rpcFile, rpcUser || null);
}
