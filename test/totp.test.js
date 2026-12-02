'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { base32, unbase32, code, verify, newSecret, uri } = require('../src/totp');

// RFC 6238, apéndice B (SHA1, clave "12345678901234567890"): los 6 últimos dígitos de los valores de 8.
const RFC = base32(Buffer.from('12345678901234567890'));
test('códigos del RFC 6238', () => {
  for (const [t, want] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']]) {
    assert.equal(code(RFC, Math.floor(t / 30)), want);
  }
});
test('base32 de ida y vuelta', () => {
  for (let i = 0; i < 50; i++) { const b = require('node:crypto').randomBytes(i); assert.deepEqual(unbase32(base32(b)), b); }
  assert.equal(newSecret().length, 32);
});
test('comprobar: margen de un paso, sin reutilizar, solo 6 cifras', () => {
  const s = newSecret(), now = 1_700_000_000_000, n = Math.floor(now / 30_000);
  assert.equal(verify(s, code(s, n), -1, now), n);
  assert.equal(verify(s, code(s, n - 1), -1, now), n - 1);   // reloj 30 s atrasado
  assert.equal(verify(s, code(s, n + 1), -1, now), n + 1);   // reloj 30 s adelantado
  assert.equal(verify(s, code(s, n - 2), -1, now), null);    // demasiado viejo
  assert.equal(verify(s, code(s, n), n, now), null);         // ya usado
  assert.equal(verify(s, '12345', -1, now), null);
  assert.equal(verify(s, 'abcdef', -1, now), null);
  assert.match(uri(s, 'Equipo', 'Escritorio Remoto ID'), /^otpauth:\/\/totp\/.+secret=[A-Z2-7]+&issuer=/);
});
