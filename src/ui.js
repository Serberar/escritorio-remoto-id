'use strict';
/**
 * Interfaz: ventana principal, visores, bandeja y diálogos. Corre siempre como el usuario de Windows.
 * Habla con el núcleo (core.js) solo por sus métodos asíncronos y sus eventos, sea en el mismo proceso o por rpc.js.
 */
const { app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage, shell, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const REASONS = {
  connecting: 'Conectando... Por internet puede tardar unos segundos.',
  rejected: 'La persona al otro lado rechazó la conexión o no respondió.', host_closed: 'El equipo remoto cerró la sesión.', auth_timeout: 'Se agotó el tiempo de espera.',
  bad_protocol: 'El otro equipo usa otra versión del programa. Actualiza los dos.', identity_mismatch: 'El equipo que respondió no es el que esperabas. Conexión cancelada por seguridad.',
  host_not_verified: 'El equipo remoto no pudo demostrar que conoce la contraseña.', connect_timeout: 'El equipo no responde. Comprueba la red y el firewall.',
  ECONNREFUSED: 'El equipo no acepta conexiones (programa cerrado o conexiones desactivadas).', ENOTFOUND: 'No se encuentra ese equipo.',
  EHOSTUNREACH: 'No hay ruta hasta ese equipo.', timeout: 'Se perdió la conexión.', closed: 'Se cerró la conexión.', ECONNRESET: 'Se cerró la conexión.', ETIMEDOUT: 'El equipo no responde. Comprueba la red y el firewall.', ENETUNREACH: 'No hay red hasta ese equipo.',
  panel_lost: 'El equipo remoto cortó la sesión: su captura de pantalla dejó de funcionar.', not_ready: 'El equipo remoto está arrancando. Prueba en unos segundos.', replaced: 'Se abrió otra conexión desde este equipo.', remote_closed: 'La sesión terminó.',
  no_route: 'Ese ID no está visible en la red y la conexión por internet está desactivada. Actívala en Ajustes o prueba con su dirección IP.',
  wan_not_found: 'Ese equipo no está en línea. Comprueba el ID y que tiene el programa abierto y actualizado.',
  wan_blocked: 'El equipo está en línea, pero las dos redes no dejan abrir la conexión directa. Prueba desde otra red o con una VPN.',
  wan_unreachable: 'Este equipo no puede usar la conexión por internet: no hay internet o la red bloquea UDP.',
  wan_timeout: 'El equipo no responde por internet.', wan_failed: 'No se pudo conectar por internet.', bad_target: 'Escribe un ID de 9 cifras o una dirección IP.',
  restarting: 'El equipo remoto se está reiniciando. Se volverá a conectar solo en cuanto arranque (hasta 5 minutos).',
  resuming: 'Volviendo a entrar...', shutting_down: 'El equipo remoto se ha apagado.',
  not_allowed: 'Ese equipo solo admite conexiones de equipos autorizados, y este no lo es.',
  self: 'Ese es este mismo equipo.', handshake_timeout: 'El otro equipo no completó la conexión segura.', core_lost: 'Se perdió el contacto con el servicio del programa. Vuelve a intentarlo en unos segundos.',
};
const explain = (r) => REASONS[r] || 'Conexión terminada (' + r + ').';

class UI {
  /**
   * @param {object} o
   * @param {object} o.brand
   * @param {object} o.core        núcleo o su representante por rpc
   * @param {Function} o.note
   * @param {Function} o.downloadsDir
   * @param {boolean} o.autostart  la interfaz gestiona "Iniciar con Windows" (portable y desarrollo no instalados)
   */
  constructor(o) {
    Object.assign(this, o);
    this.iconPath = path.join(ROOT, 'branding', 'icon.png');
    this.viewers = new Map(); // webContents.id -> { win, vid }
    this.byVid = new Map();   // vid -> win
    this.fileWins = new Map(); // vid -> ventana del gestor de archivos
    this.crashes = [];
    this.quitting = false;
    this.last = null;         // último estado recibido
  }
  start(show) {
    const core = this.core;
    this.createHome(show);
    this.tray = new Tray(nativeImage.createFromPath(this.iconPath).resize({ width: 16, height: 16 }));
    this.tray.setToolTip(this.brand.appName);
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir ' + this.brand.appName, click: () => this.showHome() }, { type: 'separator' }, { label: 'Salir', click: () => app.quit() },
    ]));
    this.tray.on('click', () => this.showHome());
    core.on('state', () => this.pushHome());
    core.on('viewer', (e) => this.onViewerEvent(e));
    core.on('frame', (vid, buf) => { const w = this.byVid.get(vid); if (w && !w.isDestroyed()) w.webContents.send('viewer:frame', buf); });
    core.on('audio', (vid, buf) => { const w = this.byVid.get(vid); if (w && !w.isDestroyed()) w.webContents.send('viewer:audio', buf); });
    core.on('host-chat', (d) => { this.toHome('home:chat', d); if (!this.home?.isFocused()) this.home?.flashFrame(true); });
    core.on('host-file', (d) => this.toHome('home:file', d));
    core.on('attention', (a) => this.attention(a));
    this.setupIpc();
    this.pushHome();
  }
  shutdown() {
    if (this.quitting) return;
    this.quitting = true;
    this.tray?.destroy();
    for (const { vid } of this.viewers.values()) this.core.viewerClose(vid).catch(() => {});
  }
  isHomeVisible() { return !!this.home && !this.home.isDestroyed() && this.home.isVisible(); }

  // ---------------------------------------------------------------- ventanas
  win(file, opts) {
    const w = new BrowserWindow({
      show: false, icon: this.iconPath, title: this.brand.appName, autoHideMenuBar: true, backgroundColor: '#14171c', ...opts,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    w.loadFile(path.join(ROOT, 'ui', file));
    return w;
  }
  isViewer(wc) { return !!wc && this.viewers.has(wc.id); }
  createHome(show) {
    const home = this.home = this.win('home.html', { width: 980, height: 680, minWidth: 560, minHeight: 480 });
    if (show) home.once('ready-to-show', () => home.show());
    home.on('close', (e) => { if (!this.quitting) { e.preventDefault(); home.hide(); } });
    home.on('session-end', () => app.quit()); // Windows se apaga o cierra sesion
    home.webContents.on('render-process-gone', (_e, d) => {
      if (this.quitting) return;
      this.note('ventana principal caida', d.reason);
      const visible = home.isVisible();
      home.destroy();
      setTimeout(() => { if (!this.quitting) this.createHome(visible); }, this.backoff());
    });
  }
  backoff() {
    const now = Date.now();
    this.crashes.push(now);
    return this.crashes.filter((t) => now - t < 60_000).length > 5 ? 30_000 : 500;
  }
  showHome() {
    if (this.quitting || !this.home || this.home.isDestroyed()) return;
    this.home.show(); if (this.home.isMinimized()) this.home.restore();
    this.home.focus();
  }
  toHome(c, d) { if (this.home && !this.home.isDestroyed()) this.home.webContents.send(c, d); }
  /** Se piden los estados de uno en uno: si llegan avisos seguidos, basta con el último. */
  pushHome() {
    if (this.pushing) { this.pushAgain = true; return; }
    this.pushing = true;
    this.core.state().then((s) => {
      this.last = s;
      nativeTheme.themeSource = s.settings.theme || 'system';
      if (!!s.settings.recording !== this.recording) { // mostrar u ocultar el botón Grabar en los visores abiertos
        this.recording = !!s.settings.recording;
        for (const { win } of this.viewers.values()) if (!win.isDestroyed()) win.webContents.send('viewer:event', { k: 'recording', on: this.recording });
      }
      if (s.settings.theme !== this.theme) {
        this.theme = s.settings.theme;
        for (const { win } of this.viewers.values()) if (!win.isDestroyed()) win.webContents.send('viewer:event', { k: 'theme', theme: this.theme });
      }
      if (this.autostart && !this.autostartSet) { this.autostartSet = true; this.applyAutostart(s.settings.autostart); }
      if (!this.quitting) this.toHome('home:state', s);
    }).catch((e) => { if (e.message === 'core_lost') this.toHome('home:offline'); else this.note('estado', e); }).finally(() => {
      this.pushing = false;
      if (this.pushAgain) { this.pushAgain = false; this.pushHome(); }
    });
  }
  applyAutostart(on) { if (this.autostart) app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }); }
  /** Petición nueva: la ventana principal delante. Sesión nueva: visible, sin robar el foco. */
  attention({ ask, live, fresh }) {
    this.tray?.setToolTip(live.length ? `${this.brand.appName} · conectado: ${live.join(', ')}` : this.brand.appName);
    if (!fresh || !this.home || this.home.isDestroyed()) return;
    if (ask) { this.showHome(); this.home.flashFrame(true); } else if (!this.home.isVisible()) this.home.showInactive();
  }
  openDownloads() { fs.mkdirSync(this.downloadsDir(), { recursive: true }); shell.openPath(this.downloadsDir()); }

  // ---------------------------------------------------------------- visores
  async openViewer(target) {
    const vid = await this.core.viewerOpen(target);
    const w = this.win('viewer.html', { width: 1200, height: 780, minWidth: 480, minHeight: 360 });
    const id = w.webContents.id;
    this.viewers.set(id, { win: w, vid });
    this.byVid.set(vid, w);
    w.once('ready-to-show', () => w.show());
    w.on('closed', () => {
      this.viewers.delete(id); this.byVid.delete(vid);
      const f = this.fileWins.get(vid); if (f && !f.isDestroyed()) f.close();
      this.core.viewerClose(vid).catch(() => {});
    });
    w.webContents.on('render-process-gone', (_e, d) => {
      if (this.quitting || w.isDestroyed()) return;
      this.note('visor caido', d.reason);
      w.destroy(); // "closed" corta la sesion
      dialog.showMessageBox({ type: 'warning', title: this.brand.appName, message: 'La ventana de la sesión dejó de funcionar y se ha cerrado.', detail: 'Vuelve a conectar desde la ventana principal.' }).catch(() => {});
    });
    w.on('blur', () => this.core.viewerFocus(vid, false).catch(() => {}));
    w.on('focus', () => this.core.viewerFocus(vid, true).catch(() => {}));
  }
  onViewerEvent({ vid, k, ...data }) {
    const w = this.byVid.get(vid);
    if (!w || w.isDestroyed()) return;
    if (k === 'status' || k === 'closed') data = { text: explain(data.reason) };
    if (k === 'welcome') { w.setTitle(`${data.name} (${data.id}) - ${this.brand.appName}`); w.peerName = data.name; }
    if (k === 'file') { const f = this.fileWins.get(vid); if (f && !f.isDestroyed()) f.webContents.send('files:progress', data.u); }
    w.webContents.send('viewer:event', { k, ...data });
  }
  /** Gestor de archivos de una sesión (una ventana por sesión). */
  openFiles(vid) {
    const old = this.fileWins.get(vid);
    if (old && !old.isDestroyed()) { old.show(); old.focus(); return; }
    const w = this.win('files.html', { width: 860, height: 600, minWidth: 520, minHeight: 360 });
    w.vid = vid;
    this.fileWins.set(vid, w);
    w.once('ready-to-show', () => w.show());
    w.on('closed', () => { if (this.fileWins.get(vid) === w) this.fileWins.delete(vid); });
  }
  /** El otro equipo quiere enviar un archivo a este. */
  async askFile(vid, f) {
    const w = this.byVid.get(vid);
    if (!w || w.isDestroyed()) return false;
    const r = await dialog.showMessageBox(w, { type: 'question', buttons: ['Guardar', 'Rechazar'], defaultId: 0, cancelId: 1, message: `${f.peer} quiere enviarte un archivo`, detail: `${f.name}\n${(f.size / 1048576).toFixed(2)} MB` });
    return r.response === 0;
  }

  // ---------------------------------------------------------------- mensajes de las ventanas
  setupIpc() {
    const core = this.core;
    // Al cerrar, las ventanas se destruyen y leer su webContents lanzaría un error: se comprueba antes.
    const homeWc = () => (this.home && !this.home.isDestroyed() ? this.home.webContents : null);
    const onHome = (fn) => (e, ...a) => { if (e.sender === homeWc()) return fn(...a); };
    const fromHome = (fn) => (e, ...a) => { if (e.sender !== homeWc()) throw new Error('no permitido'); return fn(...a); };
    const fromViewer = (fn) => (e, ...a) => { const v = this.viewers.get(e.sender.id); if (v) return fn(v, ...a); };
    const quiet = (p) => p?.catch?.((e) => this.note('ipc', e));

    ipcMain.handle('home:state', fromHome(() => core.state()));
    ipcMain.handle('home:connect', fromHome(async (t) => {
      const err = await core.checkTarget(String(t));
      if (err) return explain(err);
      await this.openViewer(String(t));
      return null;
    }));
    ipcMain.handle('home:password', fromHome((pw) => core.setPassword(pw)));
    ipcMain.handle('home:settings', fromHome(async (s) => {
      const before = this.last?.settings?.autostart;
      const r = await core.setSettings(s);
      if (before !== !!s.autostart) this.applyAutostart(!!s.autostart);
      return r;
    }));
    ipcMain.handle('home:theme', fromHome((t) => { if (['system', 'light', 'dark'].includes(t)) nativeTheme.themeSource = t; return core.setTheme(t); }));
    ipcMain.handle('home:wake', fromHome((id) => core.wake(String(id))));
    ipcMain.handle('home:update-check', fromHome(() => core.updateCheck()));
    ipcMain.handle('home:update-apply', fromHome(() => core.updateApply()));
    ipcMain.handle('home:totp-setup', fromHome(() => core.totpSetup()));
    ipcMain.handle('home:totp-confirm', fromHome((c) => core.totpConfirm(String(c ?? ''))));
    ipcMain.handle('home:totp-disable', fromHome(() => core.totpDisable()));
    // Registro a CSV (punto y coma, como lo abre Excel en español), escrito como el usuario.
    ipcMain.handle('home:export', fromHome(async () => {
      const r = await dialog.showSaveDialog(this.home, { defaultPath: path.join(app.getPath('documents'), 'registro-' + new Date().toISOString().slice(0, 10) + '.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
      if (r.canceled || !r.filePath) return;
      const rows = await core.auditAll();
      const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const cols = ['at', 'event', 'peer', 'name', 'ip', 'internet', 'method', 'seconds', 'msg'];
      fs.writeFileSync(r.filePath, '\uFEFF' + [cols.join(';'), ...rows.map((x) => cols.map((c) => cell(c === 'at' ? new Date(x.at).toLocaleString('es') : x[c])).join(';'))].join('\r\n'));
      shell.showItemInFolder(r.filePath);
    }));
    ipcMain.handle('home:alias', fromHome((id, alias) => core.setAlias(id, alias)));
    ipcMain.handle('home:forget', fromHome((id) => core.forget(id)));
    ipcMain.handle('home:folder', fromHome(() => this.openDownloads()));
    ipcMain.handle('home:log', fromHome(async () => shell.openPath(this.logDir || (this.last || (await core.state())).dataDir)));
    ipcMain.on('home:decide', onHome((sid, perms) => quiet(core.hostDecide(sid, perms))));
    ipcMain.on('home:end', onHome((sid) => quiet(core.hostEnd(sid))));
    ipcMain.on('home:perm', onHome((sid, k, v) => quiet(core.hostPerm(sid, k, v))));
    ipcMain.on('home:say', onHome((sid, text) => quiet(core.hostSay(sid, text))));
    ipcMain.on('home:sendfile', onHome(async (sid) => {
      const r = await dialog.showOpenDialog(this.home, { properties: ['openFile', 'multiSelections'] });
      if (r.filePaths.length) quiet(core.hostSendFiles(sid, r.filePaths));
    }));

    // Gestor de archivos: cada ventana solo trabaja con su sesión.
    const fromFiles = (fn) => (e, ...a) => { const w = [...this.fileWins.values()].find((x) => !x.isDestroyed() && x.webContents === e.sender); if (!w) throw new Error('no permitido'); return fn(w, ...a); };
    ipcMain.on('viewer:fileman', fromViewer((v) => this.openFiles(v.vid)));
    ipcMain.on('files:ready', (e) => { try { fromFiles((w) => w.webContents.send('files:brand', { brand: this.brand, theme: this.last?.settings?.theme, title: 'Archivos de ' + (this.byVid.get(w.vid)?.peerName || 'el otro equipo') + ' - ' + this.brand.appName }))(e); } catch { /* ajena */ } });
    ipcMain.handle('files:list', fromFiles((w, p) => core.viewerFsList(w.vid, String(p ?? ''))));
    ipcMain.handle('files:get', fromFiles((w, p) => core.viewerFsGet(w.vid, String(p))));
    ipcMain.handle('files:put', fromFiles(async (w, dest, kind) => {
      const r = await dialog.showOpenDialog(w, { properties: kind === 'folder' ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'] });
      if (r.canceled || !r.filePaths.length) return null;
      return core.viewerFsPut(w.vid, r.filePaths, String(dest));
    }));
    ipcMain.on('files:folder', (e) => { try { fromFiles(() => this.openDownloads())(e); } catch { /* ajena */ } });
    ipcMain.on('viewer:ready', fromViewer((v) => { v.win.webContents.send('viewer:event', { k: 'brand', brand: this.brand, theme: this.last?.settings?.theme, recording: !!this.last?.settings?.recording }); quiet(core.viewerConnect(v.vid)); }));
    ipcMain.on('viewer:reconnect', fromViewer((v) => quiet(core.viewerConnect(v.vid))));
    ipcMain.on('viewer:ask', fromViewer((v) => quiet(core.viewerAsk(v.vid))));
    ipcMain.on('viewer:otp', fromViewer((v, code) => quiet(core.viewerOtp(v.vid, String(code)))));
    ipcMain.on('viewer:password', fromViewer((v, pw) => quiet(core.viewerPassword(v.vid, String(pw)))));
    ipcMain.on('viewer:msg', fromViewer((v, m) => quiet(core.viewerMsg(v.vid, m))));
    // Grabación: un archivo por grabación en Descargas\<programa>\Grabaciones, escrito como el usuario.
    ipcMain.on('viewer:rec-start', fromViewer((v) => {
      const dir = path.join(this.downloadsDir(), 'Grabaciones');
      fs.mkdirSync(dir, { recursive: true });
      const who = (v.win.peerName || 'sesion').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 60);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
      v.recFile = path.join(dir, `${who} ${stamp}.webm`);
      v.recFd = fs.openSync(v.recFile, 'wx');
    }));
    ipcMain.on('viewer:rec-data', fromViewer((v, chunk) => { if (v.recFd != null && chunk?.length) fs.writeSync(v.recFd, Buffer.from(chunk)); }));
    ipcMain.on('viewer:rec-end', fromViewer((v) => {
      if (v.recFd == null) return;
      fs.closeSync(v.recFd);
      v.recFd = null;
      v.win.webContents.send('viewer:event', { k: 'saved', file: v.recFile });
    }));
    ipcMain.on('viewer:end', fromViewer((v) => v.win.close()));
    ipcMain.on('viewer:fullscreen', fromViewer((v) => v.win.setFullScreen(!v.win.isFullScreen())));
    ipcMain.on('viewer:folder', fromViewer(() => this.openDownloads()));
    ipcMain.on('viewer:files', fromViewer(async (v, paths) => {
      if (!Array.isArray(paths)) paths = (await dialog.showOpenDialog(v.win, { properties: ['openFile', 'multiSelections'] })).filePaths;
      quiet(core.viewerSendFiles(v.vid, paths.filter((p) => typeof p === 'string')));
    }));
  }
}

module.exports = { UI, explain };
