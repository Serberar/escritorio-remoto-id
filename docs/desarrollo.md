# Desarrollo

## Requisitos

- Windows 10 u 11 de 64 bits
- Node.js reciente (probado con la versión 24)
- `gh` (GitHub CLI) con sesión iniciada, solo para publicar versiones

```powershell
npm install
```
```powershell
npm start
```

## Pruebas

| Orden | Qué comprueba |
| --- | --- |
| `npm test` | Núcleo: canal cifrado, sesiones, internet, actualizaciones, colocación de monitores y regresiones |
| `npm run e2e` | Dos copias reales en este equipo: vídeo, ratón en cada monitor, teclado, chat, archivos, contraseña y corte. No muevas el ratón mientras dura |
| `npm run por-id` | Dos copias que no se ven en la red local se conectan solo con el ID, por internet |
| `npm run internet -- host <sala>` y `npm run internet -- visor <sala>` | Entre dos equipos de redes distintas: un comando en cada uno, con el mismo texto de sala |
| `npm run resilience` | Caídas y cuelgues de ventanas, configuración dañada, ataques, red lenta, cambios de calidad, salir con sesiones abiertas |

Las variables `RD_PROFILE`, `RD_PORT` y `RD_UDP` permiten abrir varias copias en el mismo equipo, pero solo sin empaquetar. `RD_UPDATE_BASE` apunta el actualizador a otro servidor, para probar actualizaciones; lo que llegue de ahí tiene que venir firmado igualmente.

## Generar los ejecutables

```powershell
npm run dist
```

Deja en `dist/` el instalador (`Instalador-Escritorio Remoto ID-<versión>.exe`) y el portable (`Escritorio Remoto ID portable.exe`). El portable es un lanzador NSIS propio (`scripts/portable.nsi`) que descomprime el programa una vez por versión.

## Publicar una versión

1. Sube el número en `package.json` (`"version"`).
2. `npm run dist`
3. `npm run release -- publicar`

El paso 3 copia los ejecutables a `dist/release` con nombres sin espacios, escribe `latest.json` con sus huellas, lo firma con la clave privada y crea la versión `v<versión>` en GitHub. Sin `publicar`, solo prepara `dist/release`. Los equipos la instalan solos en las horas siguientes.

La clave privada se crea una sola vez con `npm run release -- clave`, que escribe la pública en `branding/branding.json`. Si ya existe, no se sobrescribe.

## Marca

Todo está en `branding/`:

- `branding.json`: `appName`, `company` (autor), `appId`, colores claro y oscuro, puertos, y `updateRepo` y `updateKey` para las actualizaciones.
- `icon.png`: icono de 512 x 512.

No cambies `appId` una vez repartido: de él salen la clave de red, la carpeta del portable y la identidad del programa en Windows, así que equivaldría a otro programa incompatible con el anterior. Cambiar `appName` cambia también las carpetas de instalación y de datos.

## Convenciones

- Interfaz y textos en español; mensajes de error para personas, no códigos.
- Sin dependencias nuevas salvo que no haya otra opción: el programa solo usa `hyperdht` (internet) y `koffi` (llamadas a Windows).
- Lo que no depende de Electron va en `src/` y lleva pruebas en `test/*.test.js`.
