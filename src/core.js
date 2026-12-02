'use strict';
/**
 * Núcleo: todo lo que no es interfaz. Configuración, identidad, red, sesiones entrantes y salientes, captura,
 * ratón y teclado, portapapeles y actualizaciones.
 *
 * Corre dentro del mismo proceso que la interfaz (portable, desarrollo) o aparte como SYSTEM (instalado, lanzado por
 * el servicio). La interfaz lo usa solo a través de los métodos públicos de Core y sus eventos, para que el canal
 * entre los dos pueda ser una llamada directa o un socket local (rpc.js).
 *
 * Eventos: state(), viewer({ vid, k, ...datos }), frame(vid, buf), host-chat({ sid, text }), host-file({ sid, ...u }),
 * attention({ ask, live }), quit().
 * La interfaz, a su vez, responde a peticiones del núcleo con ui.askFile(vid, f) -> bool.
 */
const { app, BrowserWindow, ipcMain, safeStorage, screen, desktopCapturer, clipboard, powerMonitor, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { clearCryptoErrors, createIdentity, loadIdentity, deriveNetKey, cleanName } = require('./channel');
const { HostServer, ViewerSession, PasswordGate, AskGate, makePassword, weakPassword, MAX_TEXT } = require('./sessions');
const { Discovery } = require('./discovery');
const { Wan } = require('./wan');
const { Config } = require('./config');
const { Updater, sha256File } = require('./updater');
const { layoutAll } = require('./layout');

const ROOT = path.join(__dirname, '..');
const ONLY_ADMIN = 'Solo un administrador de este equipo puede cambiar esto.';
const VMSG = new Set(['in', 'v-start', 'v-ack', 'v-key', 'v-quality', 'v-screen', 'chat', 'power', 'privacy', 'rec', 'a-start', 'a-stop', 'ink', 'ink-clear']);

/** Nombre que ven los demás si no se cambia: el usuario de Windows y, si no se puede leer, el nombre del PC. */
function defaultName() {
  try { return cleanName(os.userInfo().username || os.hostname()); } catch { return cleanName(os.hostname()); }
}

class Core extends EventEmitter {
  /**
   * @param {object} o
   * @param {object} o.brand
   * @param {Function} o.note           registro de errores
   * @param {number} o.port, o.udp      puertos de la red local
   * @param {Function} o.downloadsDir   carpeta de archivos recibidos
   * @param {string} [o.agentExe]      agente del escritorio seguro (solo como SYSTEM)
   * @param {Function} [o.canAdmin]     ¿el usuario de la sesión puede cambiar la seguridad? (instalado: administrador)
   * @param {string} [o.initialPasswordFile] contraseña dejada por el instalador
   * @param {Function} [o.autoName]     nombre automático (instalado: usuario de la sesión o nombre del PC)
   * @param {Function} [o.asUser]       asUser(fn): fn con los permisos del usuario de la sesión (como SYSTEM)
   * @param {object} o.ui               peticiones a la interfaz: askFile(vid, f) -> Promise<bool>
   * @param {object} o.update           { kind, portableExe, beforeApply() } o null
   * @param {boolean} o.dev
   */
  constructor(o) {
    super();
    Object.assign(this, o);
    this.netKey = deriveNetKey(o.brand.appId);
    this.livePort = o.port;
    this.problems = new Map();
    this.gate = new PasswordGate();
    this.askGate = new AskGate();
    this.asks = new Map();      // sid -> resolver de la petición en pantalla
    this.viewers = new Map();   // vid -> { target, session, perms, gen, clip }
    this.screens = [];
    this.lastClip = '';
    this.focused = null;        // vid del visor que el usuario tiene delante
    this.panelReady = false;
    this.panelBeat = 0;
    this.netChain = Promise.resolve();
    this.crashes = [];
    this.nextVid = 0;
    this.quitting = false;
  }

  // ---------------------------------------------------------------- arranque y cierre
  async start() {
    const cfg = this.cfg = new Config(app.getPath('userData'), safeStorage, {
      settings: { name: this.autoName ? '' : defaultName(), theme: 'system', recording: false, allow: [], totp: false, allowIncoming: true, internet: true, allowApproval: true, autostart: true, unattended: { control: true, clipboard: true, files: true } },
    });
    // Sin cifrado disponible no se toca nada: se perderian la identidad y las claves.
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows no permite usar el cifrado de esta cuenta. Cierra sesión y vuelve a entrar.');
    await cfg.init();
    // Hasta la 0.4.1 el nombre por defecto era el del PC ("desktop", "DESKTOP-AB12CD"...), que se repite mucho.
    // Se hace una sola vez: después, el nombre es el que se elija en Ajustes, sea cual sea.
    if (!cfg.data.nameFromUser) {
      if (cfg.data.settings.name === os.hostname()) cfg.data.settings.name = this.autoName ? '' : defaultName();
      cfg.data.nameFromUser = true;
      cfg.save();
    }
    // Como SYSTEM, el nombre de la cuenta es "SYSTEM": nombre automático (el del usuario de la sesión).
    if (this.autoName && cfg.data.settings.name === os.userInfo().username) { cfg.data.settings.name = ''; cfg.save(); }
    if (cfg.recovered) {
      cfg.audit('config_recovered', { msg: cfg.recovered });
      this.problems.set('config', cfg.recovered === 'copia' ? 'La configuración estaba dañada y se ha recuperado de la copia.' : 'La configuración estaba dañada y se ha empezado de cero. Revisa los ajustes.');
    }
    if (cfg.lost.length) {
      if (!clearCryptoErrors()) throw new Error('El cifrado de Windows no responde. Reinicia el equipo.');
      cfg.audit('secret_lost', { msg: cfg.lost.join(', ') });
      this.problems.set('secrets', 'Windows no pudo abrir las claves guardadas (pasa al restablecer la contraseña de Windows). Vuelve a poner la contraseña. Si cambió el ID de este equipo, avisa a quien lo use.');
    }
    try { this.identity = loadIdentity(cfg.getSecret('identity')); } catch {
      const fresh = createIdentity();
      await cfg.setSecret('identity', fresh);
      this.identity = loadIdentity(fresh);
    }
    // Hasta la 0.2 habia una clave de empresa y los ID se calculaban de otra forma: los contactos ya no valen.
    if (cfg.getSecret('companyKey')) { await cfg.setSecret('companyKey', null); cfg.data.contacts = {}; cfg.save(); }
    this.checkSave();
    if (this.initialPasswordFile) await this.applyInitialPassword();
    // Disco para el gestor de archivos, con los permisos del usuario de la sesión.
    const asUser = this.asUser || ((fn) => fn());
    this.fs = require('./fsops').makeFs(asUser, this.folders || (() => [
      { name: 'Escritorio', path: app.getPath('desktop') }, { name: 'Documentos', path: app.getPath('documents') }, { name: 'Descargas', path: app.getPath('downloads') },
    ]));
    try { this.injector = new (require('./input-win').Injector)(); } catch (e) {
      this.injector = { handle() {}, release() {} };
      this.note('control de raton y teclado', e);
      this.problems.set('input', 'No se pudo cargar el control de ratón y teclado: ' + e.message);
    }
    if (this.agentExe && this.injector.n) this.setupSecure();
    this.setupPanelIpc();
    await this.refreshScreens();
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => this.refreshScreens().catch(() => {}));
    this.createPanel();
    setInterval(() => this.watchPanel(), 2000);
    await this.startNetwork();
    powerMonitor.on('resume', () => this.startNetwork()); // tras suspender, la red suele ser otra
    setInterval(() => this.pollClipboard(), 700);
    // Nombre automático: si cambia el usuario de la sesión, se anuncia el nuevo.
    if (this.autoName) { let last = this.name(); setInterval(() => { const n = this.name(); if (n !== last) { last = n; this.startNetwork(); } }, 10_000); }
    this.startUpdater();
  }
  /**
   * Escritorio seguro (UAC, bloqueo, inicio de sesión): con el agente nativo, solo como SYSTEM. Mientras está
   * activo, el vídeo sale de las imágenes del agente y el ratón y el teclado van por él.
   */
  setupSecure() {
    const { SecureDesktop } = require('./secure');
    const { Injector } = require('./input-win');
    const sec = this.secure = new SecureDesktop({ exe: this.agentExe, note: this.note });
    const real = this.injector;
    const viaAgent = new Injector({ send: (...l) => sec.input(Buffer.concat(l)), virtual: () => real.n.virtual() });
    this.injector = {
      handle: (m, s) => { if (m.k === 'sas') { sec.sas(); return; } (sec.secure ? viaAgent : real).handle(m, s); },
      release: (s) => { real.release(s); viaAgent.release(s); },
    };
    sec.on('desk', ({ name }) => {
      this.note('escritorio', name);
      for (const s of this.videoSessions()) this.startCapture(s);
      this.updateSecureCapture();
    });
    sec.on('frame', (w, h, buf) => { for (const s of this.videoSessions()) if (s.external) this.toPanel('panel:extframe', { sid: s.sid, w, h, buf }); });
    sec.start();
  }
  videoSessions() { return [...(this.server?.sessions.values() ?? [])].filter((s) => s.authorized && s.video); }
  /** El agente solo captura si hay escritorio seguro y alguien mirando. */
  updateSecureCapture() {
    if (!this.secure) return;
    const need = this.secure.secure && this.videoSessions().length > 0;
    this.secure.capture(need ? { w: 1920, h: 1200, fps: 10 } : null);
  }
  /** Cierra de verdad: deja de escuchar y corta sesiones. */
  shutdown() {
    if (this.quitting) return;
    this.quitting = true;
    this.secure?.stop();
    if (this.panel && !this.panel.isDestroyed()) this.panel.setClosable(true); // si no, Windows no deja cerrarla
    this.server?.close();
    for (const v of this.viewers.values()) v.session?.end();
    this.discovery?.stop();
    this.wan?.stop();
  }
  /** El panel (captura) solo admite pedir la captura de escritorio. */
  /** webContents de la captura, o null si no hay o ya se destruyó (al cerrar, leerlo lanzaría un error). */
  panelWc() { return this.panel && !this.panel.isDestroyed() ? this.panel.webContents : null; }
  isPanel(wc) { return !!wc && wc === this.panelWc(); }
  /**
   * Nombre que ven los demás: el elegido en Ajustes o, si se deja vacío (instalado), el del usuario con la sesión
   * iniciada, que cambia con él.
   */
  name() { return cleanName(this.cfg.data.settings.name || (this.autoName ? this.autoName() : defaultName())); }
  checkSave() {
    if (this.cfg.saveError) this.problems.set('save', 'No se pudo guardar la configuración (' + this.cfg.saveError + '). Los cambios se perderán al cerrar.');
    else this.problems.delete('save');
  }
  changed() { if (!this.quitting && this.identity) this.emit('state'); }
  backoff() {
    const now = Date.now();
    this.crashes.push(now);
    return this.crashes.filter((t) => now - t < 60_000).length > 5 ? 30_000 : 500;
  }

  // ---------------------------------------------------------------- captura (ventana oculta)
  createPanel() {
    // Captura de pantalla del equipo controlado. Nunca se muestra: quién está conectado se ve en la ventana principal.
    const panel = this.panel = new BrowserWindow({
      show: false, width: 200, height: 100, skipTaskbar: true, closable: false, focusable: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    panel.loadFile(path.join(ROOT, 'ui', 'panel.html'));
    panel.on('close', (e) => { if (!this.quitting) e.preventDefault(); });
    panel.webContents.on('render-process-gone', (_e, d) => { if (this.panel === panel) this.panelLost(d.reason); });
    panel.webContents.on('did-fail-load', (_e, code) => { if (this.panel === panel) this.panelLost('carga ' + code); });
  }
  /** Sin captura no hay control remoto: se cortan las sesiones y se vuelve a crear. */
  panelLost(why) {
    if (this.quitting) return;
    this.note('captura caida', why);
    this.panelReady = false;
    const sessions = [...(this.server?.sessions.values() ?? [])];
    if (sessions.length) this.cfg.audit('panel_lost', { msg: why });
    for (const s of sessions) s.end('panel_lost');
    const old = this.panel;
    this.panel = null;
    if (old && !old.isDestroyed()) old.destroy();
    setTimeout(() => { if (!this.quitting && !this.panel) this.createPanel(); }, this.backoff());
  }
  watchPanel() {
    const now = Date.now();
    if (now - (this.lastWatch || 0) > 6000) this.panelBeat = now; // el equipo estuvo suspendido: se da margen
    this.lastWatch = now;
    if (this.panelReady && this.server?.sessions.size && now - this.panelBeat > 10_000) this.panelLost('no responde');
  }
  toPanel(c, d) { if (this.panel && !this.panel.isDestroyed()) this.panel.webContents.send(c, d); }
  setupPanelIpc() {
    const fromPanel = (fn) => (e, ...a) => { if (e.sender === this.panelWc()) return fn(...a); };
    const hostS = (sid) => this.server?.sessions.get(sid);
    ipcMain.on('panel:ready', fromPanel(() => { this.panelReady = true; this.panelBeat = Date.now(); this.pushSessions(); }));
    ipcMain.on('panel:beat', fromPanel(() => { this.panelBeat = Date.now(); }));
    ipcMain.on('panel:config', fromPanel((sid, c) => { const s = hostS(sid); if (s?.authorized) s.ch.send({ t: 'v-config', ...c }); }));
    ipcMain.on('panel:frame', fromPanel((sid, buf) => hostS(sid)?.sendFrame(Buffer.from(buf))));
    ipcMain.on('panel:audio', fromPanel((sid, buf) => hostS(sid)?.sendAudio(Buffer.from(buf))));
    ipcMain.on('panel:audio-config', fromPanel((sid, c) => { const s = hostS(sid); if (s?.authorized) s.ch.send({ t: 'a-config', sampleRate: c.sampleRate, channels: c.channels }); }));
    ipcMain.on('panel:error', fromPanel((sid, msg) => {
      this.note('captura', msg);
      const s = hostS(sid);
      if (!s?.authorized) return;
      // Si falla solo el sonido, la imagen sigue: se avisa sin decir que falla la pantalla.
      if (/^sonido:/.test(msg)) return s.ch.send({ t: 'notice', text: 'El equipo remoto no puede enviar su sonido (' + String(msg).slice(8, 160).trim() + '). La imagen sigue.' });
      s.ch.send({ t: 'v-config', error: String(msg).slice(0, 200) });
    }));
  }

  // ---------------------------------------------------------------- red
  /** Los cambios de red se aplican de uno en uno. */
  startNetwork() {
    this.netChain = this.netChain.then(() => this.applyNetwork()).catch((e) => { this.note('red', e); this.problems.set('net', 'Error de red: ' + e.message); this.changed(); });
    return this.netChain;
  }
  async applyNetwork() {
    if (this.quitting) return;
    if (this.server) { const old = this.server; this.server = null; await old.close(); }
    this.discovery?.stop();
    this.discovery = null;
    if (this.wan) { const old = this.wan; this.wan = null; await old.stop(); }
    const s = this.cfg.data.settings, name = this.name();
    this.problems.delete('net');
    this.problems.delete('disc');
    if (s.allowIncoming) {
      const srv = new HostServer({ identity: this.identity, netKey: this.netKey, name, deps: this.hostDeps() });
      srv.on('session', (x) => this.onHostSession(x));
      srv.on('change', () => this.pushSessions());
      // Con el puerto ocupado (otro usuario de Windows, otro programa) vale cualquier otro: se anuncia el que sea.
      for (const p of [this.port, 0]) {
        try { this.livePort = await srv.listen(p); this.server = srv; break; } catch (e) {
          if (e.code !== 'EADDRINUSE') { this.problems.set('net', 'No se puede escuchar en la red local: ' + e.code); break; }
        }
      }
      this.server ??= srv; // sin red local sigue recibiendo por internet
    }
    const discovery = this.discovery = new Discovery({ netKey: this.netKey, id: this.identity.id, name, port: this.livePort, udpPort: this.udp, silent: !this.server });
    discovery.on('change', () => {
      // Los equipos guardados apuntan su dirección física al verse, para poder encenderlos después.
      let save = false;
      for (const p of discovery.peers.values()) {
        const k = this.cfg.data.contacts[p.id];
        if (k && p.macs?.length && String(k.macs) !== String(p.macs)) { k.macs = p.macs; save = true; }
      }
      if (save) this.cfg.save();
      this.changed();
    });
    discovery.on('problem', (c) => { this.problems.set('disc', `El descubrimiento en red no funciona (${c}). Puedes conectar por IP.`); this.changed(); });
    discovery.start();
    if (s.internet) {
      const w = this.wan = new Wan({ netKey: this.netKey, id: this.identity.id, listen: !!this.server });
      let last = '';
      w.on('connection', (sock) => { if (this.wan === w && this.server) this.server.accept(sock); else sock.destroy(); });
      w.on('change', () => this.changed());
      w.on('problem', (e) => { const m = e?.message || String(e); if (m !== last) { last = m; this.note('internet', m); } });
      w.start();
    }
    this.changed();
  }

  async refreshScreens() {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    const primary = screen.getPrimaryDisplay().id;
    const displays = screen.getAllDisplays();
    const screens = sources.map((src, i) => {
      const d = displays.find((x) => String(x.id) === src.display_id) || displays[i] || displays[0];
      return { id: String(d.id), sourceId: src.id, primary: d.id === primary, rect: screen.dipToScreenRect(null, d.bounds), label: `Pantalla ${i + 1}` };
    }).sort((a, b) => b.primary - a.primary);
    // Con varios monitores, la primera opción (y la de partida) es verlos todos juntos, igualados de tamaño. Cada
    // monitor va en su propio vídeo y el visor los coloca (ui/panel.js, Multi).
    if (screens.length > 1) {
      const lay = layoutAll(screens.map((s) => s.rect)), src = new Map(screens.map((s) => [s.rect, s.sourceId]));
      screens.unshift({
        id: 'all', label: 'Todas las pantallas', primary: false, layout: lay, rect: { x: 0, y: 0, width: lay.width, height: lay.height },
        parts: lay.parts.map((p) => ({ sourceId: src.get(p.rect), ...p.c })),
      });
    }
    this.screens = screens;
    for (const s of this.server?.sessions.values() ?? []) {
      if (!s.authorized) continue;
      s.ch.send({ t: 'screens', screens: this.publicScreens() });
      if (s.video) this.startCapture(s);
    }
  }
  publicScreens() { return this.screens.map(({ id, label, primary }) => ({ id, label, primary })); }

  // ---------------------------------------------------------------- equipo controlado
  hostDeps() {
    return {
      password: () => { const p = this.cfg.getSecret('password'); return p ? JSON.parse(p) : null; },
      allowApproval: () => this.cfg.data.settings.allowApproval,
      unattendedPerms: () => this.cfg.data.settings.unattended,
      gate: this.gate, asks: this.askGate, injector: this.injector, downloadsDir: this.downloadsDir, asUser: this.asUser, screens: () => this.publicScreens(),
      audit: (e, d) => { this.cfg.audit(e, d); this.changed(); },
      resume: (peer, token) => this.useResume(peer, token),
      allowedPeer: (id) => { const l = this.cfg.data.settings.allow; return !l?.length || l.includes(id); },
      totp: () => this.cfg.data.settings.totp && !!this.cfg.getSecret('totp'),
      checkTotp: (code) => this.checkTotp(code),
      fs: this.fs,
      caps: () => this.caps(),
      askApproval: (s) => {
        let done;
        const result = new Promise((r) => { done = r; });
        const finish = (v) => { clearTimeout(timer); this.asks.delete(s.sid); done(v); this.pushSessions(); };
        const timer = setTimeout(() => finish(null), 45_000);
        this.asks.set(s.sid, finish);
        this.pushSessions();
        return { result, cancel: () => finish(null) };
      },
    };
  }
  onHostSession(s) {
    if (!this.panelReady) return s.end('not_ready'); // sin captura no se admite a nadie
    s.on('granted', () => this.pushSessions());
    s.on('clip', (text) => this.setClip(text));
    s.on('chat', (text) => this.emit('host-chat', { sid: s.sid, text }));
    s.on('power', (a) => this.power(s, a).catch((e) => { this.note('equipo ' + a, e); s.ch.send({ t: 'notice', text: 'El equipo remoto no pudo hacerlo (' + (e.message || e) + ').' }); }));
    s.on('privacy', (on) => this.setPrivacy(on ? s : null));
    // Sonido sí/no: va dentro de la misma captura que el vídeo, así que se vuelve a empezar la captura.
    s.on('audio', () => { if (s.video) this.startCapture(s); });
    s.on('ink', (m) => this.ink(s, m));
    s.on('rec', (on) => { this.cfg.audit(on ? 'rec_start' : 'rec_end', { peer: s.peer.id, name: s.peer.name }); this.pushSessions(); });
    s.on('file', (u) => {
      this.emit('host-file', { sid: s.sid, ...u });
      if (u.state === 'done') this.cfg.audit('file_' + u.dir, { peer: s.peer.id, name: u.name, size: u.size });
    });
    s.on('close', () => {
      this.toPanel('panel:stop', { sid: s.sid });
      if (this.privacyOwner === s) this.setPrivacy(null);
      if (!this.videoSessions().some((x) => x !== s)) this.closeInk();
      setImmediate(() => this.updateSecureCapture());
    });
    s.on('video', (m) => {
      if (m.t === 'v-ack') return Number.isInteger(m.seq) ? this.toPanel('panel:ack', { sid: s.sid, seq: m.seq }) : undefined;
      if (m.t === 'v-key') return this.toPanel('panel:key', { sid: s.sid });
      if (m.t === 'v-start') {
        const codecs = Array.isArray(m.codecs) ? m.codecs.filter((c) => typeof c === 'string').slice(0, 10) : [];
        s.video = { codecs, quality: 'balanced', screen: this.screens[0]?.id };
      }
      if (!s.video) return;
      if (['sharp', 'balanced', 'fast'].includes(m.quality)) s.video.quality = m.quality;
      if (m.t === 'v-screen') s.video.screen = String(m.id);
      this.startCapture(s);
    });
  }
  startCapture(s) {
    // Escritorio seguro: todo el escritorio virtual, con las imágenes del agente.
    if (this.secure?.secure && this.secure.rect) {
      s.external = true;
      s.screenRect = this.secure.rect;
      s.screenLayout = null;
      this.toPanel('panel:start', { sid: s.sid, external: true, width: s.screenRect.width, height: s.screenRect.height, quality: s.video.quality, codecs: s.video.codecs });
      return this.updateSecureCapture();
    }
    s.external = false;
    const sc = this.screens.find((x) => x.id === s.video.screen) || this.screens[0];
    if (!sc) return;
    s.video.screen = sc.id;
    s.screenRect = sc.rect;
    s.screenLayout = sc.layout; // solo en "Todas": cada zona de la imagen lleva a su monitor
    this.toPanel('panel:start', { sid: s.sid, sourceId: sc.sourceId, parts: sc.parts, width: sc.rect.width, height: sc.rect.height, quality: s.video.quality, codecs: s.video.codecs, audio: !!s.wantsAudio });
  }
  sessionList() {
    return [...(this.server?.sessions.values() ?? [])].filter((s) => s.authorized || this.asks.has(s.sid))
      .map((s) => ({ sid: s.sid, id: s.peer.id, name: s.peer.name, ip: s.remoteAddress, internet: s.internet, active: s.authorized, perms: s.perms, since: s.since, rec: !!s.recording }));
  }
  /** Cambian las peticiones o sesiones: la interfaz se actualiza y, si hay algo nuevo, se pone delante. */
  pushSessions() {
    const list = this.sessionList();
    this.changed();
    const key = list.map((x) => x.sid + x.active).join();
    if (key !== this.sessionKey) this.emit('attention', { ask: list.some((x) => !x.active), live: list.filter((x) => x.active).map((x) => x.name), fresh: !!key });
    this.sessionKey = key;
  }
  hostSession(sid) { return this.server?.sessions.get(sid); }
  async hostDecide(sid, perms) { this.asks.get(sid)?.(perms || null); }
  async hostEnd(sid) { this.hostSession(sid)?.end('host_closed'); }
  async hostPerm(sid, k, v) { this.hostSession(sid)?.setPerm(k, v); this.pushSessions(); }
  async hostSay(sid, text) { const s = this.hostSession(sid); if (s?.authorized) s.ch.send({ t: 'chat', text: String(text).slice(0, 2000) }); }
  async hostSendFiles(sid, paths) {
    const s = this.hostSession(sid);
    if (!s?.authorized || !s.perms.files || !Array.isArray(paths)) return;
    for (const f of paths) if (typeof f === 'string') await s.files.send(f).catch(() => {});
  }

  // ---------------------------------------------------------------- control del equipo
  /** Qué puede hacer quien controla este equipo, según los permisos con los que corre el núcleo. */
  caps() {
    const sys = this.mode === 'service';
    return { power: sys ? ['lock', 'logoff', 'restart', 'safemode', 'shutdown'] : ['lock', 'logoff', 'restart', 'shutdown'], privacy: true, reconnect: sys };
  }
  async power(s, a) {
    if (!this.caps().power.includes(a)) return;
    const p = require('./power');
    this.cfg.audit('power', { peer: s.peer.id, name: s.peer.name, msg: a });
    // Reinicio con el servicio: pase de un solo uso para volver a entrar sin que nadie acepte.
    if ((a === 'restart' || a === 'safemode') && this.caps().reconnect) s.sendResume(this.issueResume(s));
    await new Promise((r) => setTimeout(r, 700));
    if (a === 'lock') return p.lock();
    if (a === 'logoff') return p.logoff(require('./winuser').sessionId());
    s.end(a === 'shutdown' ? 'shutting_down' : 'restarting');
    // Pruebas (sin empaquetar): el "reinicio" es cerrar el núcleo; la prueba lo vuelve a lanzar.
    if (this.dev && process.env.RD_FAKE_POWER) { setTimeout(() => app.exit(0), 500); return; }
    if (a === 'restart') return p.restart();
    if (a === 'safemode') return p.safeMode();
    if (a === 'shutdown') return p.shutdown();
  }
  issueResume(s) {
    const crypto = require('node:crypto');
    const token = crypto.randomBytes(24).toString('base64url');
    this.cfg.data.resume = { hash: crypto.createHash('sha256').update(token).digest('hex'), peer: s.peer.id, perms: s.perms, until: Date.now() + 10 * 60_000 };
    this.cfg.save();
    return token;
  }
  /** Un pase vale una vez, para el mismo equipo y durante 10 minutos. */
  useResume(peer, token) {
    const crypto = require('node:crypto');
    const r = this.cfg.data.resume;
    if (!r || r.peer !== peer || Date.now() > r.until) return null;
    const got = Buffer.from(crypto.createHash('sha256').update(token).digest('hex')), want = Buffer.from(String(r.hash));
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    delete this.cfg.data.resume;
    this.cfg.save();
    return r.perms;
  }
  /**
   * Modo privacidad: pantallas en negro para quien está delante (ventanas que la captura no ve, así que quien
   * controla sigue viendo el escritorio) y, si se puede, su ratón y teclado bloqueados. owner: sesión o null.
   */
  setPrivacy(owner) {
    this.privacyOwner = owner;
    for (const w of this.privacyWins || []) if (!w.isDestroyed()) w.destroy();
    this.privacyWins = [];
    const p = require('./power');
    if (!owner) { p.blockInput(false); this.notifyPrivacy(false); return; }
    const page = '<body style="margin:0;background:#000;color:#666;font:20px Segoe UI,sans-serif;display:grid;place-items:center;height:100vh">Atención remota en curso</body>';
    for (const d of screen.getAllDisplays()) {
      const w = new BrowserWindow({ ...d.bounds, frame: false, show: false, skipTaskbar: true, focusable: false, resizable: false, movable: false, backgroundColor: '#000000', webPreferences: { sandbox: true, contextIsolation: true } });
      w.setContentProtection(true); // fuera de la captura
      w.setIgnoreMouseEvents(true); // los clics de quien controla pasan a lo de debajo
      w.setAlwaysOnTop(true, 'screen-saver');
      w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
      w.once('ready-to-show', () => w.showInactive());
      this.privacyWins.push(w);
    }
    this.notifyPrivacy(true, p.blockInput(true));
  }
  notifyPrivacy(on, blocked) {
    for (const x of this.server?.sessions.values() ?? []) if (x.authorized) x.ch.send({ t: 'privacy', on: on && x === this.privacyOwner, blocked: !!blocked });
  }
  /**
   * Pizarra: los trazos (puntos de 0 a 1 sobre la imagen que ve quien controla) se llevan a la pantalla con la
   * misma correspondencia que el ratón y se dibujan en ventanas transparentes, una por monitor, que no reciben
   * clics y que la captura no ve (quien controla ya los ve en su visor).
   */
  ink(s, m) {
    if (m.t === 'ink-clear') { for (const w of this.inkWins || []) this.toInk(w, 'ink:clear'); return; }
    if (!Array.isArray(m.p) || m.p.length > 400 || !Number.isInteger(m.s)) return;
    const { toPhysical } = require('./layout');
    const r = s.screenRect, pts = [];
    if (!r) return;
    for (let i = 0; i + 1 < m.p.length; i += 2) {
      const x = Math.max(0, Math.min(1, Number(m.p[i]) || 0)), y = Math.max(0, Math.min(1, Number(m.p[i + 1]) || 0));
      const ph = s.screenLayout ? toPhysical(s.screenLayout, x, y) : { x: r.x + x * (r.width - 1), y: r.y + y * (r.height - 1) };
      const dip = screen.screenToDipPoint({ x: Math.round(ph.x), y: Math.round(ph.y) });
      pts.push(dip.x, dip.y);
    }
    if (!this.inkWins?.length) this.openInk();
    const id = s.sid + ':' + m.s;
    for (const w of this.inkWins) this.toInk(w, 'ink:draw', { s: id, p: pts });
  }
  openInk() {
    this.inkWins = screen.getAllDisplays().map((d) => {
      const w = new BrowserWindow({
        ...d.bounds, frame: false, show: false, transparent: true, backgroundColor: '#00000000', skipTaskbar: true, focusable: false, resizable: false, movable: false, hasShadow: false,
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
      });
      w.setIgnoreMouseEvents(true);
      w.setContentProtection(true);
      w.setAlwaysOnTop(true, 'screen-saver');
      w.queue = []; // lo que llega mientras carga se entrega al terminar
      w.webContents.once('did-finish-load', () => { w.ready = true; for (const [ch, d] of w.queue) w.webContents.send(ch, d); w.queue = null; });
      w.loadFile(path.join(ROOT, 'ui', 'ink.html'));
      w.once('ready-to-show', () => w.showInactive());
      return w;
    });
  }
  toInk(w, ch, d) { if (w.isDestroyed()) return; if (w.ready) w.webContents.send(ch, d); else w.queue?.push([ch, d]); }
  closeInk() { for (const w of this.inkWins || []) if (!w.isDestroyed()) w.destroy(); this.inkWins = []; }
  /** Wake-on-LAN a un equipo guardado de esta red. Devuelve null o el motivo. */
  async wake(id) {
    const c = this.cfg.data.contacts[id];
    if (!c?.macs?.length || !this.discovery) return 'Ese equipo no tiene la dirección física guardada: tiene que haberse visto antes en esta red.';
    this.discovery.wake(c.macs);
    return null;
  }

  // ---------------------------------------------------------------- portapapeles
  setClip(text) { this.lastClip = text; clipboard.writeText(text); }
  pollClipboard() {
    const hosts = [...(this.server?.sessions.values() ?? [])].filter((s) => s.authorized && s.perms.clipboard);
    const v = this.viewers.get(this.focused);
    const focused = v?.session?.granted && v.perms?.clipboard ? v : null;
    const text = clipboard.readText();
    if (text.length > MAX_TEXT) return;
    const changed = text !== this.lastClip;
    this.lastClip = text; // se sigue siempre, para no enviar lo copiado antes de la sesion
    if (!text) return;
    if (changed) for (const s of hosts) s.ch.send({ t: 'clip', text });
    // Solo la sesion que el usuario tiene delante recibe su portapapeles.
    if (focused && focused.clip !== text) { focused.clip = text; focused.session.send({ t: 'clip', text }); }
  }

  // ---------------------------------------------------------------- equipo que controla
  resolveTarget(text) {
    const t = String(text ?? '').trim();
    const digits = t.replace(/[\s-]/g, '');
    if (/^\d{9}$/.test(digits)) {
      if (digits === this.identity.id) throw new Error('self');
      // Todas las vias a la vez; si el equipo se ve en la red local, internet espera un poco.
      const near = this.discovery?.peers.get(digits), known = this.cfg.data.contacts[digits], routes = [];
      for (const p of [near, known]) {
        if (p?.host && !routes.some((r) => r.host === p.host && r.port === (p.port || this.port))) routes.push({ host: p.host, port: p.port || this.port });
      }
      if (this.wan) routes.push({ wan: this.wan, id: digits, delay: near ? 2500 : 0 });
      if (!routes.length) throw new Error('no_route');
      return { routes, expectId: digits, expectPub: known?.pub };
    }
    const m = t.match(/^([a-zA-Z0-9][\w.-]*)(?::(\d{1,5}))?$/);
    if (!m || Number(m[2]) > 65535) throw new Error('bad_target');
    return { routes: [{ host: m[1], port: Number(m[2]) || this.port }] };
  }
  /** Comprueba un destino antes de abrir el visor: null si vale, o el motivo. */
  async checkTarget(t) { try { this.resolveTarget(t); return null; } catch (e) { return e.message; } }
  async viewerOpen(target) {
    const vid = ++this.nextVid;
    this.viewers.set(vid, { target: String(target), session: null, perms: null, gen: 0, clip: clipboard.readText() });
    return vid;
  }
  async viewerClose(vid) {
    const v = this.viewers.get(vid);
    if (!v) return;
    this.viewers.delete(vid);
    v.gen++;
    v.session?.end();
    if (this.focused === vid) this.focused = null;
  }
  async viewerFocus(vid, on) {
    if (on) this.focused = vid; else if (this.focused === vid) this.focused = null;
    const v = this.viewers.get(vid);
    if (!on && v?.session?.granted) v.session.send({ t: 'in', k: 'release' });
  }
  async viewerOtp(vid, code) { this.viewers.get(vid)?.session?.otp(code); }
  async viewerAsk(vid) { this.viewers.get(vid)?.session?.ask(); }
  async viewerPassword(vid, pw) { this.viewers.get(vid)?.session?.password(String(pw).slice(0, 256)); }
  async viewerMsg(vid, m) { const s = this.viewers.get(vid)?.session; if (m && VMSG.has(m.t) && s?.granted) s.send(m); }
  /** Gestor de archivos: contenido de una carpeta del otro equipo ('' = sitios y unidades). */
  async viewerFsList(vid, p) {
    const s = this.viewers.get(vid)?.session;
    if (!s?.granted) return { error: 'No hay sesión.' };
    return s.request({ t: 'fs-list', path: String(p || '') });
  }
  /** Descarga un archivo o una carpeta entera del otro equipo a Descargas. */
  async viewerFsGet(vid, p) {
    const s = this.viewers.get(vid)?.session;
    if (!s?.granted) return { error: 'No hay sesión.' };
    return s.request({ t: 'fs-get', path: String(p) });
  }
  /** Sube archivos o carpetas de este equipo a una carpeta del otro. */
  async viewerFsPut(vid, paths, dest) {
    const s = this.viewers.get(vid)?.session;
    if (!s?.granted || !Array.isArray(paths) || typeof dest !== 'string') return { error: 'No hay sesión.' };
    let n = 0;
    for (const p of paths.filter((x) => typeof x === 'string')) {
      let items;
      try { items = await this.fs.walk(p); } catch (e) { return { error: 'No se pudo leer ' + p + ' (' + (e.code || e.message) + ').' }; }
      for (const x of items) { await s.files.send(x.file, { as: x.rel, dest }).catch(() => {}); n++; }
    }
    return { count: n };
  }
  async viewerSendFiles(vid, paths) {
    const s = this.viewers.get(vid)?.session;
    if (!s?.granted || !Array.isArray(paths)) return;
    for (const p of paths) if (typeof p === 'string') await s.files.send(p).catch(() => {});
  }
  async viewerConnect(vid) {
    const v = this.viewers.get(vid);
    if (!v) return;
    const gen = ++v.gen; // solo cuenta el intento mas reciente
    const live = () => gen === v.gen && this.viewers.get(vid) === v;
    const tell = (k, data) => { if (live()) this.emit('viewer', { vid, k, ...data }); };
    const prev = v.session;
    v.session = null;
    prev?.end();
    tell('status', { reason: 'connecting' });
    let s;
    try {
      s = await ViewerSession.connect({
        ...this.resolveTarget(v.target), identity: this.identity, netKey: this.netKey, name: this.name(), downloadsDir: this.downloadsDir, asUser: this.asUser,
        acceptFile: (f) => (live() ? this.ui.askFile(vid, { name: f.name, size: f.size, peer: s.peer.name }) : false),
      });
    } catch (e) {
      if (v.retryUntil > Date.now() && live()) { tell('status', { reason: 'restarting' }); setTimeout(() => this.viewerConnect(vid), 5000); return; }
      return tell('closed', { reason: e.message });
    }
    if (!live()) return s.end();
    v.session = s;
    s.on('resume-token', (t) => { v.resume = { token: t, peer: s.peer.id }; });
    s.on('welcome', (m) => {
      const sock = s.ch.socket;
      const c = this.cfg.data.contacts;
      c[s.peer.id] = { ...c[s.peer.id], id: s.peer.id, name: s.peer.name, pub: s.peer.pub, ...(sock.remoteAddress && !sock.internet && { host: sock.remoteAddress.replace(/^::ffff:/, ''), port: sock.remotePort }), last: Date.now() };
      this.cfg.save(); // si falla se avisa, pero la conexion sigue
      this.checkSave();
      this.changed();
      const hello = { password: !!m.password, approval: !!m.approval, name: s.peer.name, id: s.peer.id };
      // Tras reiniciar el equipo remoto desde aquí: se vuelve a entrar con el pase, sin que nadie acepte.
      if (v.resume?.peer === s.peer.id) { s.resume(v.resume.token); v.resume = null; v.resuming = hello; v.retryUntil = 0; return tell('status', { reason: 'resuming' }); }
      tell('welcome', hello);
    });
    s.on('granted', (m) => { v.perms = m.perms; this.cfg.audit('outgoing', { peer: s.peer.id, name: s.peer.name }); tell('granted', { perms: m.perms, screens: m.screens, caps: m.caps || {} }); });
    s.on('otp', () => tell('otp'));
    s.on('denied', (r) => {
      if (r === 'resume_failed' && v.resuming) { const h = v.resuming; v.resuming = null; return tell('welcome', h); } // pase caducado: lo normal
      tell('denied', { reason: r });
    });
    s.on('info', (m) => { if (m.t === 'perms') v.perms = m.perms; tell(m.t, { data: m }); });
    s.on('frame', (buf) => { if (live()) this.emit('frame', vid, buf); });
    s.on('audio', (buf) => { if (live()) this.emit('audio', vid, buf); });
    s.on('clip', (text) => { v.clip = text; this.setClip(text); });
    s.on('chat', (text) => tell('chat', { text }));
    s.on('file', (u) => tell('file', { u }));
    s.on('close', (r) => {
      if (v.session !== s) return;
      v.session = null;
      tell('closed', { reason: r });
      // Reinicio pedido desde aquí: se reintenta solo durante 5 minutos.
      if (r === 'restarting' && v.resume) { v.retryUntil = Date.now() + 5 * 60_000; setTimeout(() => this.viewerConnect(vid), 8000); }
    });
    s.start();
  }

  // ---------------------------------------------------------------- estado y ajustes
  async state() {
    const cfg = this.cfg;
    const peers = new Map(Object.values(cfg.data.contacts).map((c) => [c.id, { id: c.id, name: c.alias || c.name, host: c.host, last: c.last, online: false, saved: true, wake: !!c.macs?.length }]));
    for (const p of this.discovery?.peers.values() ?? []) peers.set(p.id, { ...peers.get(p.id), id: p.id, name: cfg.data.contacts[p.id]?.alias || p.name, host: p.host, online: true, skew: p.skew });
    // Sin adaptadores virtuales (WSL, Hyper-V, VPN...): solo despistan al decir "mi IP".
    const all = Object.entries(os.networkInterfaces()).flatMap(([n, l]) => l.filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ n, a: i.address })));
    const real = all.filter((i) => !/vEthernet|Hyper-V|WSL|VirtualBox|VMware|Docker|Tailscale|ZeroTier|Hamachi|Radmin|Npcap|Loopback/i.test(i.n));
    const ips = (real.length ? real : all).map((i) => i.a);
    const u = this.updater;
    return {
      sessions: this.sessionList(), brand: this.brand, version: app.getVersion(), update: u && { state: u.state, version: u.version }, id: this.identity.id, ips, port: this.livePort,
      problem: [...this.problems.values()].join(' ') || null, settings: cfg.data.settings, hasPassword: !!cfg.getSecret('password'), listening: !!this.server,
      internet: this.wan ? this.wan.state : 'off', peers: [...peers.values()].sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)), audit: cfg.readAudit(60),
      dataDir: app.getPath('userData'), mode: this.mode || 'alone', name: this.name(), canAdmin: this.isAdmin(),
    };
  }
  /** Instalación masiva: el instalador deja la contraseña en un archivo que solo leen SYSTEM y administradores. */
  async applyInitialPassword() {
    let pw;
    try { pw = fs.readFileSync(this.initialPasswordFile, 'utf8').replace(/^\uFEFF/, '').trim(); } catch { return; }
    fs.rmSync(this.initialPasswordFile, { force: true });
    const err = await this.setPassword(pw, true);
    if (err) this.problems.set('initial', 'La contraseña indicada al instalar no se aplicó: ' + err);
    else this.cfg.audit('password_set', { msg: 'instalación' });
  }
  /** Ajustes de seguridad: instalado, solo un administrador del equipo (si no, cualquiera podría darse acceso). */
  isAdmin() { return this.canAdmin ? !!this.canAdmin() : true; }
  async setPassword(pw, force) {
    const cfg = this.cfg;
    if (!force && !this.isAdmin()) return ONLY_ADMIN;
    if (!pw) { await cfg.setSecret('password', null); this.checkSave(); this.changed(); return cfg.saveError ? 'No se pudo guardar.' : null; }
    const weak = weakPassword(String(pw));
    if (weak) return weak;
    await cfg.setSecret('password', JSON.stringify(await makePassword(String(pw))));
    this.checkSave();
    this.changed();
    return cfg.saveError ? 'No se pudo guardar en el disco.' : null;
  }
  async setSettings(s) {
    const cfg = this.cfg, cur = cfg.data.settings, admin = this.isAdmin();
    // Sin ser administrador, solo cambian el nombre y "Iniciar con Windows"; lo de seguridad se queda como estaba.
    const sec = admin ? {
      allowIncoming: !!s.allowIncoming, internet: !!s.internet, allowApproval: !!s.allowApproval,
      unattended: { control: !!s.unattended?.control, clipboard: !!s.unattended?.clipboard, files: !!s.unattended?.files },
      allow: [...new Set((Array.isArray(s.allow) ? s.allow : []).map((x) => String(x).replace(/\D/g, '')).filter((x) => /^\d{9}$/.test(x)))].slice(0, 500),
    } : { allowIncoming: cur.allowIncoming, internet: cur.internet, allowApproval: cur.allowApproval, unattended: cur.unattended, allow: cur.allow };
    cfg.data.settings = {
      ...cur, name: String(s.name ?? '').trim() || !this.autoName ? cleanName(s.name) : '', autostart: !!s.autostart, recording: !!s.recording, ...sec,
    };
    cfg.save();
    this.checkSave();
    const n = cfg.data.settings;
    if (cur.name !== n.name || cur.internet !== n.internet || cur.allowIncoming !== n.allowIncoming) await this.startNetwork(); else this.changed();
    return admin ? null : 'Guardado el nombre. Lo demás solo lo puede cambiar un administrador de este equipo.';
  }
  // ---------------------------------------------------------------- doble factor
  /** Paso 1: secreto nuevo para la app de autenticación (aún sin activar). */
  async totpSetup() {
    if (!this.isAdmin()) return { error: ONLY_ADMIN };
    const t = require('./totp');
    this.totpDraft = t.newSecret();
    return { secret: this.totpDraft.replace(/(.{4})/g, '$1 ').trim(), uri: t.uri(this.totpDraft, this.name(), this.brand.appName) };
  }
  /** Paso 2: con el primer código bueno queda activado. */
  async totpConfirm(code) {
    if (!this.isAdmin()) return ONLY_ADMIN;
    const t = require('./totp');
    if (!this.totpDraft) return 'Empieza de nuevo.';
    const n = t.verify(this.totpDraft, code);
    if (n === null) return 'Ese código no es correcto. Comprueba la hora del equipo y del móvil.';
    await this.cfg.setSecret('totp', JSON.stringify({ secret: this.totpDraft, last: n }));
    this.totpDraft = null;
    this.cfg.data.settings.totp = true;
    this.cfg.save();
    this.cfg.audit('totp_on', {});
    this.changed();
    return null;
  }
  async totpDisable() {
    if (!this.isAdmin()) return ONLY_ADMIN;
    await this.cfg.setSecret('totp', null);
    this.cfg.data.settings.totp = false;
    this.cfg.save();
    this.cfg.audit('totp_off', {});
    this.changed();
    return null;
  }
  checkTotp(code) {
    const raw = this.cfg.getSecret('totp');
    if (!raw) return false;
    const st = JSON.parse(raw), n = require('./totp').verify(st.secret, code, st.last);
    if (n === null) return false;
    this.cfg.setSecret('totp', JSON.stringify({ ...st, last: n })).catch(() => {}); // cada código vale una vez
    return true;
  }
  /** Registro completo, para exportarlo. */
  async auditAll() { return this.cfg.readAudit(100000); }
  /** Tema de las ventanas: el de Windows, claro u oscuro. */
  async setTheme(t) {
    if (!['system', 'light', 'dark'].includes(t)) return;
    this.cfg.data.settings.theme = t;
    this.cfg.save();
    this.changed();
  }
  async setAlias(id, alias) { const c = this.cfg.data.contacts[id]; if (c) { c.alias = alias ? cleanName(alias) : undefined; this.cfg.save(); this.changed(); } }
  async forget(id) { delete this.cfg.data.contacts[id]; this.cfg.save(); this.changed(); }

  // ---------------------------------------------------------------- actualizaciones
  startUpdater() {
    const up = this.update, brand = this.brand;
    if (!up?.kind || !brand.updateRepo || !brand.updateKey) return;
    if (up.portableExe) fs.rm(up.portableExe + '.old', { force: true }, () => {});
    const u = this.updater = new Updater({
      repo: brand.updateRepo, publicKey: brand.updateKey, appId: brand.appId, current: app.getVersion(), kind: up.kind,
      dir: path.join(app.getPath('userData'), 'actualizaciones'), fetch: (x) => net.fetch(x),
      // Pruebas: otro origen y sin esperar. Lo descargado tiene que venir firmado igualmente.
      base: process.env.RD_UPDATE_BASE || undefined, first: process.env.RD_UPDATE_BASE ? 3000 : undefined,
    });
    let last = '';
    u.on('change', () => this.changed());
    u.on('problem', (e) => { if (e.message !== last) { last = e.message; this.note('actualizacion', e.message); } });
    u.start();
    setInterval(() => { if (u.ready && !this.applying && this.idle()) this.applyUpdate().catch((e) => { this.applying = false; this.note('actualizacion', e); }); }, 30_000);
  }
  /** Nadie conectado, ni pidiendo entrar, ni controlando otro equipo desde aquí. */
  idle() { return !this.server?.sessions.size && !this.asks.size && !this.viewers.size; }
  /** "Buscar actualizaciones": ahora, sin esperar a la búsqueda automática. */
  async updateCheck() {
    const u = this.updater;
    if (!u) return { error: 'Esta copia no se actualiza sola (es de desarrollo).' };
    try {
      const has = await u.check();
      return { has, version: u.version || null, current: app.getVersion() };
    } catch (e) {
      u.error = e.message; u._set('error');
      return { error: 'No se pudo comprobar (' + e.message + '). Revisa la conexión a internet.' };
    }
  }
  /** "Actualizar ahora": aunque haya sesiones, porque lo pide quien está delante. */
  async updateApply() {
    if (!this.updater?.ready) return 'No hay ninguna actualización descargada. Pulsa Buscar actualizaciones.';
    this.applyUpdate(true).catch((e) => { this.applying = false; this.note('actualizacion', e); });
    return null;
  }
  async applyUpdate(force) {
    const u = this.updater, up = this.update;
    this.applying = true;
    if (!(await u.verifyReady())) { u.ready = null; this.applying = false; return u.start(); }
    if (!force && !this.idle()) { this.applying = false; return; }
    const { file, version } = u.ready;
    this.note('actualizacion', `${app.getVersion()} -> ${version}`);
    up.beforeApply?.();
    if (up.kind === 'machine') {
      // Instalado: el instalador, como SYSTEM y en silencio, para el servicio (y con él este núcleo), sustituye los
      // archivos y vuelve a arrancar el servicio, que abre la interfaz a quien tenga la sesión iniciada.
      await launch(file, ['/S', '--updated']);
      return;
    } else {
      const exe = up.portableExe, next = exe + '.new', old = exe + '.old';
      fs.copyFileSync(file, next);
      if ((await sha256File(next)) !== u.ready.sha256) { fs.rmSync(next, { force: true }); throw new Error('copia dañada'); }
      fs.rmSync(old, { force: true });
      fs.renameSync(exe, old); // un .exe que no está en marcha se puede renombrar
      fs.renameSync(next, exe);
      try { await launch(exe, ['--updated', '--wait-pid=' + process.pid]); } catch (e) {
        fs.rmSync(exe, { force: true });
        fs.renameSync(old, exe);
        throw e;
      }
    }
    this.emit('quit');
  }
}

function launch(file, args) {
  return new Promise((resolve, reject) => {
    const child = require('node:child_process').spawn(file, args, { detached: true, stdio: 'ignore', cwd: path.dirname(file) });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

module.exports = { Core };
