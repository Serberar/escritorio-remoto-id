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
// Solo en desarrollo: permite abrir dos copias en el mismo equipo para probar.
if (dev && process.env.RD_PROFILE) app.setPath('userData', path.resolve(process.env.RD_PROFILE));
app.setAppUserModelId(brand.appId);
const PORT = (dev && Number(process.env.RD_PORT)) || brand.port || 47600;
const UDP = (dev && Number(process.env.RD_UDP)) || brand.discoveryPort || 47601;

const log = new RotatingFile(path.join(app.getPath('userData'), 'app.log'), 1024 * 1024);
const note = (what, e) => log.append(`${new Date().toISOString()} ${what}: ${e?.stack || e?.message || e || ''}`);
process.on('unhandledRejection', (e) => note('rechazo sin capturar', e));
process.on('uncaughtException', (e) => fatal(e));
const downloadsDir = () => path.join(app.getPath('downloads'), brand.appName.replace(/[<>:"/\\|?*]/g, '_'));
let core, ui, rpc;
// Dónde deja el núcleo la dirección y la clave del canal local. En pruebas lo da RD_RPC_FILE.
const rpcFile = process.env.RD_RPC_FILE || null;
const role = process.argv.includes('--core') ? 'core' : rpcFile ? 'client' : 'alone';

// ---------------------------------------------------------------- actualizaciones
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
// Tras actualizar el portable, la copia nueva espera a que la vieja suelte el bloqueo de instancia única.
const waitPid = Number(arg('wait-pid'));
if (waitPid > 0 && waitPid !== process.pid) {
  const end = Date.now() + 20_000, nap = new Int32Array(new SharedArrayBuffer(4));
  while (Date.now() < end) { try { process.kill(waitPid, 0); } catch { break; } Atomics.wait(nap, 0, 0, 200); }
}
// El lanzador portable pasa su propia ruta; es el archivo que se sustituye al actualizar.
const portableExe = (() => {
  const p = arg('portable');
  return p && path.isAbsolute(p) && /\.exe$/i.test(p) && fs.existsSync(p) ? p : null;
})();
const updateKind = dev ? null : portableExe ? 'portable'
  : fs.existsSync(path.join(path.dirname(process.execPath), `Uninstall ${brand.appName}.exe`)) ? 'installer' : null;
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
  if (Date.now() - last > 60_000) {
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
  const allowed = (wc, perm) => (perm === 'display-capture' && !!core?.isPanel(wc))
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
    brand, note, dev, port: PORT, udp: UDP, downloadsDir,
    ui: { askFile: (vid, f) => ui.askFile(vid, f) },
    update: updateKind && role === 'alone' && {
      kind: updateKind, portableExe,
      beforeApply: () => { if (ui?.isHomeVisible()) fs.writeFileSync(showMark(), ''); else fs.rmSync(showMark(), { force: true }); },
    },
  });
  core.on('quit', () => app.quit());
  if (dev) global.rdCore = core; // pruebas: estado interno
  if (role === 'core') {
    rpc = new RpcServer(core, { token: require('node:crypto').randomBytes(32).toString('base64url') });
    await core.start();
    const port = await rpc.listen();
    writeRpcFile({ port, token: rpc.token.toString(), pid: process.pid });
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
  ui = new UI({ brand, core: rpc, note, downloadsDir, autostart: false });
  rpc.on('link', () => ui.pushHome());
  ui.start(startVisible());
  rpc.start();
  app.on('second-instance', () => ui.showHome());
}
/** El archivo con la clave del canal local, escrito de forma atómica. */
function writeRpcFile(data) {
  fs.mkdirSync(path.dirname(rpcFile), { recursive: true });
  fs.writeFileSync(rpcFile + '.tmp', JSON.stringify(data));
  fs.renameSync(rpcFile + '.tmp', rpcFile);
}
