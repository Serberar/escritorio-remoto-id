'use strict';
/**
 * El usuario de la sesión, visto desde el núcleo cuando corre como SYSTEM.
 *
 * Como SYSTEM el núcleo puede leer y escribir cualquier archivo, y eso no puede llegar a quien usa el programa:
 * los archivos que se envían o reciben se abren, crean, renombran y borran suplantando al usuario de la sesión
 * (asUser), así que Windows comprueba los permisos como si lo hiciera él. Lo que se hace dentro de asUser tiene que
 * ser síncrono: la suplantación vale para el hilo principal y nada más.
 */
let api;
function load() {
  if (api) return api;
  const koffi = require('koffi');
  const k32 = koffi.load('kernel32.dll'), adv = koffi.load('advapi32.dll'), wts = koffi.load('wtsapi32.dll'), sh = koffi.load('shell32.dll'), ole = koffi.load('ole32.dll');
  api = {
    GetCurrentProcessId: k32.func('uint32_t __stdcall GetCurrentProcessId()'),
    GetCurrentProcess: k32.func('void * __stdcall GetCurrentProcess()'),
    ProcessIdToSessionId: k32.func('bool __stdcall ProcessIdToSessionId(uint32_t pid, _Out_ uint32_t *sid)'),
    CloseHandle: k32.func('bool __stdcall CloseHandle(void *h)'),
    GetLastError: k32.func('uint32_t __stdcall GetLastError()'),
    WTSQueryUserToken: wts.func('bool __stdcall WTSQueryUserToken(uint32_t sid, _Out_ void **token)'),
    WTSQuerySessionInformationW: wts.func('bool __stdcall WTSQuerySessionInformationW(void *server, uint32_t sid, int cls, _Out_ void **buf, _Out_ uint32_t *bytes)'),
    WTSFreeMemory: wts.func('void __stdcall WTSFreeMemory(void *p)'),
    ImpersonateLoggedOnUser: adv.func('bool __stdcall ImpersonateLoggedOnUser(void *token)'),
    RevertToSelf: adv.func('bool __stdcall RevertToSelf()'),
    OpenProcessToken: adv.func('bool __stdcall OpenProcessToken(void *process, uint32_t access, _Out_ void **token)'),
    GetTokenInformation: adv.func('bool __stdcall GetTokenInformation(void *token, int cls, _Out_ uint8_t *info, uint32_t len, _Out_ uint32_t *ret)'),
    ConvertSidToStringSidW: adv.func('bool __stdcall ConvertSidToStringSidW(void *sid, _Out_ void **str)'),
    LocalFree: k32.func('void * __stdcall LocalFree(void *p)'),
    SHGetKnownFolderPath: sh.func('int __stdcall SHGetKnownFolderPath(const uint8_t *id, uint32_t flags, void *token, _Out_ void **path)'),
    CoTaskMemFree: ole.func('void __stdcall CoTaskMemFree(void *p)'),
    decodeW: (p) => koffi.decode(p, 'char16_t', -1),
    address: (p) => koffi.address(p),
  };
  return api;
}

/** Sesión de Windows de este proceso. */
function sessionId() {
  const a = load(), out = [0];
  return a.ProcessIdToSessionId(a.GetCurrentProcessId(), out) ? out[0] : null;
}

/** ¿Corre este proceso como SYSTEM (S-1-5-18)? */
function isSystem() {
  try {
    const a = load(), tok = [null];
    if (!a.OpenProcessToken(a.GetCurrentProcess(), 0x8 /* TOKEN_QUERY */, tok)) return false;
    try {
      const buf = Buffer.alloc(256), len = [0];
      if (!a.GetTokenInformation(tok[0], 1 /* TokenUser */, buf, buf.length, len)) return false;
      // TOKEN_USER empieza por SID_AND_ATTRIBUTES: el primer campo es el puntero al SID.
      const koffi = require('koffi');
      const sidPtr = koffi.decode(buf, 'void *');
      const str = [null];
      if (!a.ConvertSidToStringSidW(sidPtr, str)) return false;
      const sid = a.decodeW(str[0]);
      a.LocalFree(str[0]);
      return sid === 'S-1-5-18';
    } finally { a.CloseHandle(tok[0]); }
  } catch { return false; }
}

/** Usuario con la sesión iniciada en la sesión de este proceso: { user, domain } o null (pantalla de inicio). */
function sessionUser(sid = sessionId()) {
  const a = load();
  const read = (cls) => {
    const buf = [null], bytes = [0];
    if (!a.WTSQuerySessionInformationW(null, sid, cls, buf, bytes)) return '';
    try { return a.decodeW(buf[0]); } finally { a.WTSFreeMemory(buf[0]); }
  };
  const user = read(5 /* WTSUserName */);
  return user ? { user, domain: read(7 /* WTSDomainName */) } : null;
}

/** Token del usuario de la sesión (solo funciona como SYSTEM). Hay que cerrarlo con CloseHandle. */
function userToken(sid = sessionId()) {
  const a = load(), tok = [null];
  if (!a.WTSQueryUserToken(sid, tok)) return null;
  return tok[0];
}

/**
 * ¿El dueño de este token es administrador del equipo? Con el UAC, un administrador tiene un token "limitado"
 * (tipo 3) o "elevado" (tipo 2); un token sin dividir (tipo 1) es de un usuario normal, salvo que tenga el grupo
 * Administradores activo (UAC desactivado o la cuenta Administrador integrada).
 */
function tokenIsAdmin(tok) {
  const a = load(), koffi = require('koffi');
  const t = Buffer.alloc(4), len = [0];
  if (!a.GetTokenInformation(tok, 18 /* TokenElevationType */, t, 4, len)) return false;
  const type = t.readUInt32LE(0);
  if (type === 2 || type === 3) return true;
  const buf = Buffer.alloc(16384);
  if (!a.GetTokenInformation(tok, 2 /* TokenGroups */, buf, buf.length, len)) return false;
  const n = buf.readUInt32LE(0);
  for (let i = 0; i < n && 8 + i * 16 + 16 <= buf.length; i++) {
    const attrs = buf.readUInt32LE(8 + i * 16 + 8);
    if (!(attrs & 0x4)) continue; // SE_GROUP_ENABLED
    const str = [null];
    if (!a.ConvertSidToStringSidW(koffi.decode(buf.subarray(8 + i * 16), 'void *'), str)) continue;
    const sid = a.decodeW(str[0]);
    a.LocalFree(str[0]);
    if (sid === 'S-1-5-32-544') return true;
  }
  return false;
}
/** ¿El usuario con la sesión iniciada es administrador? (solo como SYSTEM) */
function userIsAdmin() {
  const tok = userToken();
  if (!tok) return false;
  try { return tokenIsAdmin(tok); } finally { load().CloseHandle(tok); }
}
/** ¿Este proceso es de un administrador? (para pruebas y para el modo sin servicio) */
function selfIsAdmin() {
  const a = load(), tok = [null];
  if (!a.OpenProcessToken(a.GetCurrentProcess(), 0x8, tok)) return false;
  try { return tokenIsAdmin(tok[0]); } finally { a.CloseHandle(tok[0]); }
}

/** Ejecuta fn (síncrona) como el usuario de la sesión. Sin usuario con la sesión iniciada, lanza 'no_user'. */
function asUser(fn) {
  const a = load(), tok = userToken();
  if (!tok) throw new Error('no_user');
  try {
    if (!a.ImpersonateLoggedOnUser(tok)) throw new Error('impersonate_' + a.GetLastError());
    try { return fn(); } finally { a.RevertToSelf(); }
  } finally { a.CloseHandle(tok); }
}

// Carpetas conocidas, en el orden de bytes de GUID.
const FOLDERS = {
  downloads: Buffer.from([0x90, 0xe2, 0x4d, 0x37, 0x3f, 0x12, 0x65, 0x45, 0x91, 0x64, 0x39, 0xc4, 0x92, 0x5e, 0x46, 0x7b]), // {374DE290-123F-4565-9164-39C4925E467B}
  desktop: Buffer.from([0x3a, 0xcc, 0xbf, 0xb4, 0x2c, 0xdb, 0x4c, 0x42, 0xb0, 0x29, 0x7f, 0xe9, 0x9a, 0x87, 0xc6, 0x41]), // {B4BFCC3A-DB2C-424C-B029-7FE99A87C641}
  documents: Buffer.from([0xd0, 0x9a, 0xd3, 0xfd, 0x8f, 0x23, 0xaf, 0x46, 0xad, 0xb4, 0x6c, 0x85, 0x48, 0x03, 0x69, 0xc7]), // {FDD39AD0-238F-46AF-ADB4-6C85480369C7}
};
/** Carpeta del usuario de la sesión ('downloads', 'desktop', 'documents'), o null si no hay nadie. */
function userFolder(which) {
  const a = load(), tok = userToken();
  if (!tok) return null;
  try {
    const out = [null];
    if (a.SHGetKnownFolderPath(FOLDERS[which], 0, tok, out) !== 0) return null;
    try { return a.decodeW(out[0]); } finally { a.CoTaskMemFree(out[0]); }
  } finally { a.CloseHandle(tok); }
}
const userDownloads = () => userFolder('downloads');

module.exports = { sessionId, isSystem, sessionUser, userToken, asUser, userDownloads, userFolder, userIsAdmin, selfIsAdmin };
