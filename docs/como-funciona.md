# Cómo funciona

Para quien quiere entender el programa por dentro o tocar el código.

## Procesos

**Instalado** (para todo el equipo):

```mermaid
flowchart LR
  S[Servicio<br/>SYSTEM, sesión 0] -- lanza y vigila --> N[Núcleo<br/>SYSTEM, sesión en pantalla]
  S -- abre al iniciar sesión --> I[Interfaz<br/>usuario]
  N -- lanza --> A[Agente<br/>escritorio seguro]
  I <-- canal local con clave --> N
  N <-- canal cifrado --> R((Otro equipo))
```

- **Servicio** (`service/Servicio.cs`): arranca con Windows, también en modo seguro con red. Mantiene el núcleo en la sesión que se ve en pantalla (lo relanza si se cierra o cambia la sesión) y abre la interfaz al usuario que inicia sesión. Es el único que puede generar Ctrl + Alt + Supr (`SendSAS`), y lo hace a petición del núcleo por una tubería que solo abre SYSTEM.
- **Núcleo** (`main.js --core`, `core.js`): red, ID, sesiones entrantes y salientes, captura, ratón y teclado, actualizaciones. Como SYSTEM, Windows no le bloquea ninguna ventana, ni siquiera las de administrador.
- **Agente** (`service/Agente.cs`): sigue el escritorio activo. Cuando es el escritorio seguro (avisos de UAC, pantalla de bloqueo, inicio de sesión), lo captura con GDI y aplica ahí el ratón y el teclado.
- **Interfaz** (`ui.js`): ventana principal, visores, gestor de archivos y bandeja. Corre como el usuario a propósito: si las ventanas tuvieran permisos de sistema, cualquiera podría usarlas para saltarse los de Windows (diálogos de archivos, carpetas...).

**Portable y desarrollo**: núcleo e interfaz en un mismo proceso del usuario, sin servicio ni agente.

## Código

| Archivo | Qué hace |
| --- | --- |
| `src/main.js` | Punto de entrada: modo todo junto, núcleo (`--core`) o interfaz conectada |
| `src/core.js` | Núcleo |
| `src/ui.js` | Interfaz |
| `src/rpc.js` | Canal local entre interfaz y núcleo (127.0.0.1 + clave en un archivo que solo lee el usuario de la sesión) |
| `src/channel.js` | Identidad, ID de 9 cifras y canal cifrado |
| `src/sessions.js` | Sesión del equipo controlado (`HostServer`) y del que controla (`ViewerSession`) |
| `src/discovery.js` | Descubrimiento en la red local y Wake-on-LAN |
| `src/wan.js` | Conexión por internet con HyperDHT |
| `src/files.js`, `src/fsops.js` | Envío de archivos y carpetas; gestor de archivos |
| `src/input-win.js`, `src/layout.js` | Ratón y teclado; varios monitores en una imagen |
| `src/secure.js` | Escritorio seguro con el agente, y Ctrl + Alt + Supr |
| `src/power.js` | Bloquear, cerrar sesión, reiniciar, modo seguro, apagar, bloquear la entrada local |
| `src/winuser.js`, `src/acl.js` | Usuario de la sesión (suplantación, carpetas, administrador) y permisos de carpetas |
| `src/updater.js`, `src/totp.js`, `src/config.js` | Actualizaciones firmadas, doble factor, configuración |
| `ui/panel.*` | Ventana oculta del núcleo que captura y codifica la pantalla y el sonido |
| `ui/ink.*` | Pizarra: ventanas transparentes por monitor en el equipo controlado |

## Identidad, conexión y cifrado

- Cada equipo tiene una clave Ed25519; su ID de 9 cifras sale de ella con scrypt, así que fabricar otra clave con el mismo ID cuesta miles de horas de procesador. Tras la primera conexión se exige la clave exacta.
- Al conectar se prueban a la vez la red local (anuncios UDP firmados con HMAC), la última dirección conocida e internet con [HyperDHT](https://github.com/holepunchto/hyperdht), que ayuda a los routers a abrirse paso (UDP hole punching). Gana la primera vía que responda.
- Canal: X25519 efímero, firmado con las claves de los dos equipos, y AES-256-GCM. La red distribuida solo ve la presentación.
- **Cuándo no conecta por internet**: si una red bloquea UDP o las dos tienen NAT simétrico. No hay servidor de retransmisión (aplazado).
- **Firewall de Windows**: como servicio, Windows no pregunta nunca y bloquearía en silencio. El instalador abre, solo para el programa y en cualquier tipo de red (también las marcadas como "públicas"), UDP en cualquier puerto (la conexión por internet usa uno al azar) y TCP 47600 (red local). El portable, como programa del usuario, lo pregunta Windows la primera vez.

## Autenticación

- **Aprobación en pantalla**: 45 s para responder; frenos contra la insistencia.
- **Contraseña**: no viaja nunca; los dos lados se demuestran que la conocen con un HMAC ligado a la conexión. 5 fallos por equipo o 20 en total bloquean 10 minutos.
- **Doble factor** (opcional): tras la contraseña, un código TOTP (RFC 6238) de la app de autenticación; cada código vale una vez.
- **Lista de equipos autorizados** (opcional): quien no está no puede ni pedir acceso.
- **Pase de reinicio**: al reiniciar desde la sesión, el visor recibe un pase de un solo uso (10 minutos, mismo equipo, mismos permisos) para volver a entrar sin que nadie acepte.

## Vídeo y sonido

- La ventana oculta `panel` captura con `getUserMedia` (fuente de escritorio de Chromium) y codifica con WebCodecs (H.264, con VP9 y VP8 de reserva). Control de flujo: como mucho 6 imágenes sin confirmar; la tasa se ajusta sola entre 0,6 y 8 Mbit/s.
- **Varios monitores**: una captura por monitor dibujadas en un lienzo, igualadas de tamaño (`layout.js`); el ratón va a su monitor según la zona de la imagen.
- **Escritorio seguro**: mientras está activo, las imágenes las da el agente (BGRA) y pasan por el mismo codificador; el ratón y el teclado van por él.
- **Sonido**: el bucle de sonido del sistema que da Chromium, comprimido en Opus y enviado por un tipo propio del canal; el visor lo reproduce con un colchón de 80 ms.

## Archivos

- Se envían por el canal cifrado en trozos con confirmación, como `.part` y renombrados al terminar. Los nombres se limpian por partes, así que nada sale de la carpeta de destino, y nunca se sobrescribe un archivo.
- **Con el núcleo como SYSTEM**, todo lo que usa una ruta (listar, abrir, crear, renombrar, borrar) se hace suplantando al usuario de la sesión: Windows comprueba los permisos como si lo hiciera él. Sin nadie con la sesión iniciada, no se leen ni escriben archivos.

## Control del equipo

- Bloquear (`LockWorkStation`), cerrar sesión (`WTSLogoffSession`), reiniciar y apagar (`shutdown.exe`), modo seguro con red (`bcdedit`; el servicio quita la marca al arrancar en él).
- **Pantalla negra**: ventanas negras en cada monitor que la captura no ve (`setContentProtection`) y entrada local bloqueada (`BlockInput`; Ctrl + Alt + Supr la anula, por seguridad de Windows).
- **Pizarra**: los trazos se llevan a la pantalla con la misma correspondencia que el ratón y se dibujan en ventanas transparentes que no reciben clics ni salen en la captura.

## Actualizaciones

Cada versión publicada lleva `latest.json` (versión y SHA-256 de cada archivo) firmado con Ed25519. El programa solo acepta versiones firmadas, del mismo `appId` y más nuevas, y comprueba la huella antes de usarlas. Instalado, el núcleo ejecuta el instalador en silencio como SYSTEM; el portable se sustituye a sí mismo. Solo cuando no hay sesiones.

## Dónde guarda cada cosa

| Qué | Dónde |
| --- | --- |
| Núcleo instalado: configuración, ID, contraseña (cifrados), registro | `%ProgramData%\EscritorioRemotoID\nucleo` (solo SYSTEM y administradores) |
| Clave del canal local de cada sesión | `%ProgramData%\EscritorioRemotoID\sesiones` |
| Registro del servicio | `%ProgramData%\EscritorioRemotoID\servicio.log` |
| Portable: configuración y registros | `%APPDATA%\escritorio-remoto-id` |
| Archivos recibidos y grabaciones | `Descargas\Escritorio Remoto ID` |
| Programa instalado | `C:\Program Files\Escritorio Remoto ID` |
