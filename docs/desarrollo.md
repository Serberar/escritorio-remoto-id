# Desarrollo

## Requisitos

- Windows 10 u 11 de 64 bits
- Node.js reciente (probado con la versión 24)
- .NET Framework 4.8 (viene con Windows): su `csc.exe` compila el servicio y el agente
- `gh` (GitHub CLI) con sesión iniciada, solo para publicar versiones

```powershell
npm install
```

```powershell
npm start
```

`npm start` abre el programa todo junto, como el portable.

## Pruebas

| Orden | Qué comprueba |
| --- | --- |
| `npm test` | Canal cifrado, sesiones, internet, actualizaciones, monitores, canal local, control del equipo, doble factor, lista de autorizados y regresiones |
| `npm run e2e` | Dos copias en este equipo: vídeo, ratón en cada monitor, teclado, chat, archivos, gestor de archivos, sonido, pizarra, grabación, teclado con traducción, contraseña. No muevas el ratón mientras dura (un par de minutos) |
| `SPLIT=1 npm run e2e` | Lo mismo con el equipo controlado partido en núcleo e interfaz, como instalado |
| `npm run reinicio` | Reiniciar desde la sesión y volver a entrar solo con el pase (simulado, sin reiniciar el equipo) |
| `npm run instalado` | Con la versión instalada en este equipo: Administrador de tareas, aviso de UAC y Ctrl + Alt + Supr. Hay que pulsar Aceptar |
| `npm run por-id` | Dos copias que no se ven en la red local se conectan solo con el ID, por internet |
| `npm run internet -- host <sala>` y `npm run internet -- visor <sala>` | Entre dos equipos de redes distintas |
| `npm run resilience` | Caídas y cuelgues, configuración dañada, ataques, red lenta, salir con sesiones abiertas |

Variables, solo sin empaquetar: `RD_PROFILE`, `RD_PORT` y `RD_UDP` (varias copias en un equipo), `RD_RPC_FILE` (interfaz conectada a un núcleo aparte), `RD_TEST_SERVICE` y `RD_FAKE_POWER` (núcleo que se comporta como el del servicio, con órdenes simuladas). `RD_UPDATE_BASE` apunta el actualizador a otro servidor, pero lo descargado tiene que venir firmado igualmente. `KEEP=1 npm run e2e` conserva los datos de la prueba.

## Generar los ejecutables

```powershell
npm run dist
```

Compila el servicio y el agente (`scripts/build-service.js`), y deja en `dist/` el instalador para todo el equipo (`Instalador-Escritorio Remoto ID-<versión>.exe`) y el portable (`Escritorio Remoto ID portable.exe`).

## Publicar una versión

1. Sube el número en `package.json` (`"version"`).
2. `npm run dist`
3. `npm run release -- publicar`

Firma `latest.json` con la clave privada y crea la versión en GitHub. Los equipos instalados (`machine`) y los portables (`portable`) se actualizan solos.

Las 0.4.x se instalaban por usuario y no se pasan solas a la instalación para todo el equipo, porque eso pide administrador: hay que instalar a mano la versión nueva una vez. El instalador quita la antigua.

## Marca

Todo está en `branding/`: `branding.json` (`appName`, `company`, `appId`, colores, puertos, `updateRepo`, `updateKey`) e `icon.png`. No cambies `appId` una vez repartido: de él salen la clave de red y la identidad del programa en Windows. El nombre del servicio (`EscritorioRemotoID`) y sus carpetas en ProgramData están en `src/main.js`, `service/*.cs` y `scripts/installer.nsh`.

## Convenciones

- Interfaz y textos en español; mensajes de error para personas.
- Sin dependencias nuevas salvo que no haya otra opción: `hyperdht` (internet) y `koffi` (llamadas a Windows). Lo nativo que no se puede hacer con koffi va en C# con el `csc` de Windows.
- Lo que no depende de Electron va en `src/` con pruebas en `test/*.test.js`.
- Lo que hace el núcleo como SYSTEM con archivos va siempre por `asUser`.
