# Cómo funciona

Para quien quiere entender el programa por dentro o tocar el código.

## Piezas

Es una aplicación de Electron para Windows. La lógica de red, cifrado y sesiones está en Node.js puro (`src/`), sin depender de Electron, para poder probarla aparte.

| Archivo | Qué hace |
| --- | --- |
| `src/main.js` | Proceso principal: ventanas, bandeja, ajustes, une todas las piezas |
| `src/channel.js` | Identidad del equipo, ID de 9 cifras y canal cifrado |
| `src/sessions.js` | Equipo controlado (`HostServer`) y equipo que controla (`ViewerSession`): autenticación, permisos, mensajes |
| `src/discovery.js` | Descubrimiento de equipos en la red local |
| `src/wan.js` | Conexión por internet con HyperDHT |
| `src/files.js` | Envío de archivos en los dos sentidos |
| `src/input-win.js` | Ratón y teclado en Windows (`SendInput`, con koffi) |
| `src/layout.js` | Cómo se juntan varios monitores en una imagen |
| `src/updater.js` | Actualizaciones automáticas firmadas |
| `src/config.js` | Configuración y secretos cifrados con la cuenta de Windows |
| `ui/home.*` | Ventana principal, incluidas peticiones y sesiones entrantes |
| `ui/viewer.*` | Visor: descodifica el vídeo y envía ratón y teclado |
| `ui/panel.*` | Ventana oculta que captura y codifica la pantalla del equipo controlado |

Las ventanas usan aislamiento de contexto y sandbox. Cada una solo puede usar los canales IPC de su propio prefijo (`home:`, `viewer:`, `panel:`), y el proceso principal comprueba de qué ventana viene cada mensaje.

## Identidad e ID

Cada equipo genera una vez una clave Ed25519, que se guarda cifrada con la cuenta de Windows (DPAPI, mediante `safeStorage`).

El ID de 9 cifras sale de la clave pública con scrypt (N = 32768). Así, fabricar otra clave que dé el mismo ID cuesta miles de horas de procesador. Tras la primera conexión, quien conecta guarda la clave pública completa del otro equipo; si en otra conexión no coincide, la rechaza.

## Cómo se encuentran los equipos

Al pulsar Conectar con un ID, se prueban a la vez todas las vías conocidas, y gana la primera que responda:

1. **Red local.** Cada equipo anuncia su ID, nombre y puerto por difusión UDP (puerto 47601), firmado con HMAC usando la clave de red del programa. Es solo una pista: quién responde de verdad se comprueba al conectar.
2. **Dirección guardada** de una conexión anterior.
3. **Internet.** Si el equipo se ve en la red local, internet espera 2,5 s para dar ventaja a la vía local.

```mermaid
flowchart LR
  A[Equipo A] -- "¿dónde está el ID?" --> D((Red distribuida<br/>HyperDHT))
  B[Equipo B] -- publica su dirección --> D
  A <== "directo y cifrado (UDP hole punching)" ==> B
```

Por internet se usa [HyperDHT](https://github.com/holepunchto/hyperdht), una red distribuida pública:

- Cada equipo escucha en una dirección (par de claves de HyperDHT) que se calcula a partir de la clave de red y de su ID. Cualquiera que sepa el ID puede calcularla, así que esa dirección no demuestra nada: la identidad la comprueba el canal cifrado que va por dentro.
- El equipo que escucha solo atiende llamadas firmadas con la clave de llamada del programa; el resto se descarta sin contestar.
- HyperDHT ayuda a los dos routers a abrirse paso (UDP hole punching). Por la red distribuida solo pasa la presentación; la sesión va directa entre los dos equipos.
- **Cuándo no funciona:** si una red bloquea UDP, o si las dos redes usan un NAT que cambia de puerto en cada conexión (NAT simétrico, frecuente en redes móviles y algunas de empresa). No hay servidor intermedio de respaldo: el programa avisa y no conecta.

## Canal cifrado

Sobre TCP en la red local, o sobre el flujo de HyperDHT por internet:

1. Intercambio de claves X25519 efímeras, nuevas en cada conexión (secreto perfecto hacia delante).
2. Cada equipo firma el intercambio con su clave Ed25519; de esa clave sale su ID.
3. Todo lo que sigue va cifrado con AES-256-GCM y un contador por sentido.

La "clave de red" sale del `appId`. Sirve para que este programa no se mezcle con otros, pero es pública y no protege nada por sí misma.

## Autenticación

Al conectar, el equipo controlado dice qué admite: aprobación en pantalla, contraseña o las dos.

- **Aprobación:** aparece una petición en la ventana principal del equipo controlado. Si nadie responde en 45 s, se rechaza. Hay frenos contra la insistencia: tras 3 rechazos, ese equipo queda ignorado 30 minutos, y en total se admiten 12 peticiones cada 10 minutos.
- **Contraseña:** nunca viaja. Se guarda como scrypt con sal, y los dos lados se demuestran que la conocen con un HMAC ligado a esa conexión concreta: el que conecta prueba que la sabe, y el controlado también, para que no se pueda suplantar al equipo. Tras 5 fallos de un equipo, o 20 en total, queda bloqueado 10 minutos. Las contraseñas fáciles no se admiten.
- Si en 2 minutos no hay acceso, la conexión se corta.

Entrando por dirección IP no se sabe qué ID esperar, así que no se puede comprobar la identidad del otro equipo: hazlo solo en redes de confianza.

## Vídeo

1. La ventana oculta `panel` captura la pantalla con `getUserMedia` (fuente de escritorio de Chromium).
2. La codifica con WebCodecs: H.264 High, con H.264 Baseline, VP9 y VP8 como alternativas, según lo que admitan los dos equipos.
3. Cada imagen viaja cifrada y el visor confirma su llegada. Si hay más de 6 imágenes sin confirmar, se guarda solo la más reciente y no se acumula retraso.
4. Cada 2 s se ajusta la tasa de bits según cuántas imágenes se han tenido que saltar, entre 0,6 Mbit/s y 8 Mbit/s. La resolución tope es 1920x1200 a 30 fps (Equilibrado).
5. Con la pantalla quieta se reenvía la última imagen unas veces para que gane nitidez.

**Varios monitores.** "Todas las pantallas" abre una captura por monitor y las dibuja juntas en un lienzo. Si están uno al lado del otro, se igualan en altura; si están uno encima de otro, en anchura; en otra colocación se respetan tal cual (`src/layout.js`). El tope de esa imagen combinada es el doble del normal, hasta 4096 x 2304.

## Ratón y teclado

El visor envía la posición del ratón como fracción de la imagen (de 0 a 1). El equipo controlado la convierte en píxeles físicos del monitor que corresponda (con "Todas las pantallas", según la zona de la imagen) y la aplica con `SendInput`. El teclado se envía por código físico de tecla. Al perder el foco o cortarse la sesión, se sueltan todas las teclas y botones que se quedaron pulsados.

## Archivos

Se envían por el mismo canal cifrado, en trozos y con confirmación. Se escriben como `.part` y, al terminar, se renombran. El nombre se limpia (sin rutas, sin caracteres ni nombres reservados de Windows), y nunca se sobrescribe un archivo existente.

## Ventanas en el equipo controlado

No hay ventanas flotantes. Las peticiones y las sesiones en curso se ven arriba en la ventana principal, que se abre sola con una petición o una sesión nueva. La captura va en una ventana oculta que avisa cada 2 s de que sigue viva; si se cae o deja de avisar durante 10 s, se cortan las sesiones y se vuelve a crear.

## Actualizaciones

- Cada versión publicada en GitHub lleva `latest.json` (versión, nombre, tamaño y SHA-256 de cada archivo) y `latest.json.sig`, firma Ed25519 de ese archivo.
- La clave pública va dentro del programa (`branding.json`); la privada solo la tiene quien publica.
- El programa solo acepta versiones firmadas, del mismo `appId` y más nuevas que la suya, y comprueba la huella de lo descargado justo antes de usarlo.
- **Instalado:** ejecuta el instalador en silencio (`/S --updated --force-run`), que reinstala y vuelve a abrir el programa.
- **Portable:** sustituye su propio `.exe` y arranca la copia nueva, que espera a que la vieja termine.
- Solo se aplica cuando no hay sesiones, ni peticiones, ni visores abiertos. Tras actualizar, la ventana vuelve a quedar visible u oculta, como estaba.

## Dónde guarda cada cosa

| Qué | Dónde |
| --- | --- |
| Configuración, clave del equipo (cifrada), registros | `%APPDATA%\escritorio-remoto-id` |
| Archivos recibidos | `Descargas\Escritorio Remoto ID` |
| Programa instalado | `%LOCALAPPDATA%\Programs\escritorio-remoto-id` |
| Portable, ya descomprimido | `%LOCALAPPDATA%\com.escritorioremotoid.app` |
| Actualización descargada | `%APPDATA%\escritorio-remoto-id\actualizaciones` |

La configuración se escribe de forma atómica y con copia. Si se daña, se recupera de la copia o se aparta y se empieza de cero; nunca impide arrancar.
