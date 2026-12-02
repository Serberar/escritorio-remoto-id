'use strict';
/**
 * Prepara y publica una versión para la actualización automática.
 *
 *   node scripts/release.js clave       crea la clave de firma (una sola vez) y pone la pública en branding.json
 *   node scripts/release.js             después de "npm run dist": deja en dist/release los archivos, latest.json y su firma
 *   node scripts/release.js publicar    lo mismo y además crea la versión en GitHub (necesita gh con sesión iniciada)
 *
 * La clave privada vive fuera del proyecto (RD_UPDATE_KEY o %USERPROFILE%\.escritorio-remoto-id\clave-actualizaciones.pem).
 * Guárdala con copia de seguridad: sin ella los equipos instalados no aceptarán ninguna actualización más.
 */
const crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), dist = path.join(root, 'dist'), out = path.join(dist, 'release');
const brandFile = path.join(root, 'branding', 'branding.json');
const brand = JSON.parse(fs.readFileSync(brandFile, 'utf8')), { version } = require('../package.json');
const keyFile = process.env.RD_UPDATE_KEY || path.join(os.homedir(), '.escritorio-remoto-id', 'clave-actualizaciones.pem');
const mode = process.argv[2] || 'preparar';

function keygen() {
  if (fs.existsSync(keyFile)) throw new Error('Ya existe una clave en ' + keyFile + '. No se sobrescribe.');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx' });
  brand.updateKey = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  fs.writeFileSync(brandFile, JSON.stringify(brand, null, 2) + '\n');
  console.log('Clave privada: ' + keyFile + '\nHaz una copia de seguridad de ese archivo y no lo subas a ningún sitio.');
  console.log('Clave pública guardada en branding/branding.json.');
}

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

function prepare() {
  const key = crypto.createPrivateKey(fs.readFileSync(keyFile));
  const pub = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
  if (pub !== brand.updateKey) throw new Error('La clave de ' + keyFile + ' no corresponde a la de branding.json.');
  // GitHub cambia los espacios de los nombres por puntos: se publican con nombres sin espacios.
  const slug = brand.appName.replace(/[^\w]+/g, '');
  const sources = {
    // 'machine': instalador para todo el equipo (servicio). Las 0.4.x instaladas por usuario buscan 'installer' y no lo
    // encuentran: se reinstalan a mano una vez, porque pasar a todo el equipo pide administrador.
    machine: [path.join(dist, `Instalador-${brand.appName}-${version}.exe`), `${slug}-Instalador-${version}.exe`],
    portable: [path.join(dist, `${brand.appName} portable.exe`), `${slug}-Portable.exe`],
  };
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const files = {};
  for (const [kind, [src, name]] of Object.entries(sources)) {
    if (!fs.existsSync(src)) throw new Error('Falta ' + src + '. Ejecuta antes npm run dist.');
    fs.copyFileSync(src, path.join(out, name));
    files[kind] = { name, sha256: sha256(src), size: fs.statSync(src).size };
  }
  const manifest = Buffer.from(JSON.stringify({ appId: brand.appId, version, date: new Date().toISOString(), files }, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'latest.json'), manifest);
  fs.writeFileSync(path.join(out, 'latest.json.sig'), crypto.sign(null, manifest, key).toString('base64') + '\n');
  console.log('Versión ' + version + ' preparada en ' + out);
  return fs.readdirSync(out).map((f) => path.join(out, f));
}

function publish(files) {
  if (!brand.updateRepo) throw new Error('Falta updateRepo en branding.json.');
  execFileSync('gh', ['release', 'create', 'v' + version, ...files, '-R', brand.updateRepo, '--title', `${brand.appName} ${version}`, '--notes', `Versión ${version}.`], { stdio: 'inherit' });
  console.log('Publicada. Los equipos la instalarán solos en las próximas horas.');
}

try {
  if (mode === 'clave') keygen();
  else if (mode === 'preparar') prepare();
  else if (mode === 'publicar') publish(prepare());
  else throw new Error('Uso: node scripts/release.js [clave|preparar|publicar]');
} catch (e) { console.error(e.message); process.exit(1); }
