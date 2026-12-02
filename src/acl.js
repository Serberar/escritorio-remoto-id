'use strict';
/**
 * Permisos de las carpetas y archivos del núcleo instalado, con icacls (viene con Windows).
 * Las carpetas del núcleo en ProgramData no pueden ser escribibles por los usuarios: el núcleo escribe ahí como
 * SYSTEM, y un usuario que pudiera dejar antes un enlace o un archivo con sus permisos podría aprovecharlo.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const ICACLS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
const SYSTEM = '*S-1-5-18', ADMINS = '*S-1-5-32-544', USERS = '*S-1-5-32-545';
const run = (args) => execFileSync(ICACLS, args, { stdio: 'ignore', windowsHide: true });

/** Solo SYSTEM y administradores; los usuarios, como mucho, ver lo que hay (readable = true). */
function lockDir(dir, readable = false) {
  run([dir, '/inheritance:r', '/grant:r', `${SYSTEM}:(OI)(CI)F`, `${ADMINS}:(OI)(CI)F`, ...(readable ? [`${USERS}:(RX)`] : [])]);
}
/** El archivo lo pueden leer SYSTEM, los administradores y, si se da, ese usuario (DOMINIO\usuario). */
function grantRead(file, user) {
  run([file, '/inheritance:r', '/grant:r', `${SYSTEM}:F`, `${ADMINS}:F`, ...(user ? [`${user}:R`] : [])]);
}

module.exports = { lockDir, grantRead };
