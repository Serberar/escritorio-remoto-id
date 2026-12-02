'use strict';
const brand = require('./branding/branding.json');
const test = process.env.BUILD_FOR_TEST === '1'; // sin endurecer, solo para pruebas automaticas
module.exports = {
  appId: brand.appId,
  productName: brand.appName,
  copyright: '© ' + brand.company,
  npmRebuild: false,
  directories: { output: 'dist' },
  files: ['package.json', 'LICENSE', 'src/**', 'ui/**', 'branding/**',
    '!**/node_modules/*/prebuilds/{android,darwin,ios,linux}*{,/**}', '!**/node_modules/*/prebuilds/win32-arm64{,/**}'],
  asarUnpack: ['**/*.node'],
  // Servicio de Windows (scripts/build-service.js): resources/servicio/EscritorioRemotoIDServicio.exe
  extraResources: [{ from: 'build/servicio', to: 'servicio', filter: ['*.exe'] }],
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'branding/icon.png' },
  nsis: {
    // Para todo el equipo: pide administrador una vez y registra el servicio. Las actualizaciones las aplica el
    // núcleo como SYSTEM, sin preguntar.
    oneClick: true, perMachine: true, include: 'scripts/installer.nsh',
    artifactName: 'Instalador-${productName}-${version}.${ext}', installerLanguages: ['es_ES'], language: '3082', deleteAppDataOnUninstall: false,
  },
  electronFuses: test ? undefined : {
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true,
  },
};
