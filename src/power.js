'use strict';
/**
 * Acciones sobre el equipo controlado: bloquear, cerrar sesión, reiniciar (también en modo seguro con red), apagar
 * y bloquear el ratón y el teclado de quien está delante. Todo con programas y funciones de Windows.
 */
const { execFile, execFileSync } = require('node:child_process');
const path = require('node:path');

const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
let api;
function load() {
  if (api) return api;
  const koffi = require('koffi');
  const u32 = koffi.load('user32.dll'), wts = koffi.load('wtsapi32.dll');
  api = {
    LockWorkStation: u32.func('bool __stdcall LockWorkStation()'),
    BlockInput: u32.func('bool __stdcall BlockInput(bool block)'),
    WTSLogoffSession: wts.func('bool __stdcall WTSLogoffSession(void *server, uint32_t sid, bool wait)'),
  };
  return api;
}
const run = (exe, args) => new Promise((resolve, reject) => execFile(path.join(SYS32, exe), args, { windowsHide: true }, (e) => (e ? reject(e) : resolve())));

const power = {
  lock() { if (!load().LockWorkStation()) throw new Error('lock'); },
  logoff(sessionId) { if (!load().WTSLogoffSession(null, sessionId, false)) throw new Error('logoff'); },
  restart() { return run('shutdown.exe', ['/r', '/t', '0', '/f']); },
  shutdown() { return run('shutdown.exe', ['/s', '/t', '0', '/f']); },
  /**
   * Siguiente arranque en modo seguro con red. El servicio está registrado para arrancar también ahí, y al
   * arrancar en modo seguro quita la marca: el reinicio siguiente vuelve a ser normal.
   */
  async safeMode() {
    execFileSync(path.join(SYS32, 'bcdedit.exe'), ['/set', '{current}', 'safeboot', 'network'], { windowsHide: true, stdio: 'ignore' });
    await power.restart();
  },
  /** Bloquea el ratón y el teclado físicos. Solo con permisos de administrador o SYSTEM; Ctrl+Alt+Supr lo anula. */
  blockInput(on) { try { return load().BlockInput(!!on); } catch { return false; } },
};

module.exports = power;
