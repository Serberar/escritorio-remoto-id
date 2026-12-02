'use strict';
/**
 * Códigos de un solo uso (TOTP, RFC 6238): 6 cifras que cambian cada 30 s, como Google Authenticator o Microsoft
 * Authenticator. Para el doble factor del acceso sin supervisión.
 */
const crypto = require('node:crypto');

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHA[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  const clean = String(s).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const i = ALPHA.indexOf(ch);
    if (i < 0) throw new Error('base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
/** Código de 6 cifras para un contador (paso de 30 s). */
function code(secret, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const counterAt = (ms) => Math.floor(ms / 30_000);
/**
 * Comprueba un código con margen de un paso (±30 s, por relojes algo desajustados). Devuelve el contador usado, o
 * null. Un código ya usado (contador <= last) no vale otra vez.
 */
function verify(secret, input, last = -1, now = Date.now()) {
  const c = String(input ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const base = counterAt(now);
  for (const d of [0, -1, 1]) {
    const n = base + d;
    if (n <= last) continue;
    const want = Buffer.from(code(secret, n)), got = Buffer.from(c);
    if (crypto.timingSafeEqual(want, got)) return n;
  }
  return null;
}
const newSecret = () => base32(crypto.randomBytes(20));
/** Enlace otpauth:// para la app de autenticación. */
const uri = (secret, label, issuer) => `otpauth://totp/${encodeURIComponent(issuer + ':' + label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

module.exports = { base32, unbase32, code, verify, newSecret, uri, counterAt };
