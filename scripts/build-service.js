'use strict';
// Compila el servicio de Windows (service/*.cs) con el csc de .NET Framework 4.8, que viene con Windows.
// Deja build/servicio/EscritorioRemotoIDServicio.exe, que el instalador copia a resources/servicio.
const fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
if (!fs.existsSync(csc)) throw new Error('No se encuentra ' + csc + ' (.NET Framework 4.8).');
const out = path.join(root, 'build', 'servicio');
fs.mkdirSync(out, { recursive: true });
const src = fs.readdirSync(path.join(root, 'service')).filter((f) => f.endsWith('.cs')).map((f) => path.join(root, 'service', f));
const exe = path.join(out, 'EscritorioRemotoIDServicio.exe');
execFileSync(csc, ['-nologo', '-target:exe', '-platform:anycpu', '-optimize', '-warnaserror', '-r:System.ServiceProcess.dll', '-out:' + exe, ...src], { stdio: 'inherit' });
console.log('Servicio: ' + exe);
