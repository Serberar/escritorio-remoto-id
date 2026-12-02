# Escritorio Remoto ID

Creado por Sergio Bernabé.

Conexión directa de equipo a equipo. Sin servidor, sin cuentas, sin límite de tiempo, de equipos ni de sesiones de pago.

## Qué archivo usar

| | Portable | Instalador |
| --- | --- | --- |
| Uso | Doble clic, sin instalar | Equipos fijos: acceso directo en el menú Inicio |
| Administrador | No | No: se instala para el usuario de Windows que lo instala |
| Actualización | Automática: se sustituye a sí mismo | Automática |

El portable se descomprime una vez en `%LOCALAPPDATA%\com.escritorioremotoid.app` (unos 10 s) y después abre al instante. El instalador lo deja en `%LOCALAPPDATA%\Programs\escritorio-remoto-id`.

Firewall: por internet no hace falta nada. Para recibir conexiones de la red local, Windows pregunta la primera vez (aceptar suele pedir administrador) y, con el portable, otra vez tras cada actualización. Para evitarlo en muchos equipos, por GPO o como administrador: abrir TCP 47600 y UDP 47601 de entrada en redes privadas y de dominio.

## Cambiar la marca

Está en `branding/`: `branding.json` (nombre, autor y colores claro/oscuro) e `icon.png` (512 x 512, icono del programa). El nombre aparece como título en las ventanas.
No cambies `appId` ni `appName` una vez repartido: equivaldría a otro programa.
`updateRepo` y `updateKey` son de dónde y con qué firma llegan las actualizaciones (ver más abajo).

## Generar los ejecutables

```powershell
npm install
```
```powershell
npm run dist
```

Salen en `dist/` el instalador y el portable. No están firmados: Windows SmartScreen avisará al abrirlos. Para evitarlo hace falta un certificado de firma de código.

## Actualizaciones automáticas

Cada equipo mira si hay versión nueva a los 2 minutos de arrancar y después cada 6 horas. Si la hay, la descarga en segundo plano y la instala cuando no hay ninguna sesión en curso; el programa se cierra y vuelve a abrirse solo, también en equipos sin nadie delante. Mientras tanto, la ventana principal indica "se actualizará a la x.y.z".

Las versiones se publican en GitHub (`updateRepo` en `branding.json`), y cada una va firmada. El programa solo acepta una versión firmada con tu clave privada, de su mismo `appId` y más nueva que la que tiene, y comprueba la huella de cada archivo antes de usarlo. Si alguien entrase en la cuenta de GitHub, no podría colar un programa sin esa clave.

**La clave privada** está en `%USERPROFILE%\.escritorio-remoto-id\clave-actualizaciones.pem`. Haz una copia de seguridad fuera del equipo y no la subas a ningún sitio. Si se pierde, los equipos ya instalados no aceptarán más actualizaciones y habrá que reinstalarlos a mano con una versión que lleve una clave nueva (`npm run release -- clave`).

Para publicar una versión:

1. Sube el número en `package.json` (`"version"`).
2. `npm run dist`
3. `npm run release -- publicar` (necesita `gh` con sesión iniciada). Sin `publicar`, solo deja los archivos y la firma en `dist/release`.

## Poner en marcha

1. Ábrelo en los dos equipos. No hay cuentas ni claves que repartir: cada equipo enseña su **ID de 9 cifras**.
2. Escribe el ID del otro y pulsa Conectar. Da igual que esté en la misma oficina, en otra o en casa.
3. En el otro equipo, alguien acepta en pantalla. Para entrar sin que haya nadie: Ajustes > Acceso sin supervisión, y "Iniciar con Windows".

Los equipos de la misma red aparecen solos en la lista, y los demás se quedan guardados tras la primera conexión.

## Cómo se encuentran por internet

```mermaid
flowchart LR
  A[Equipo A] -- "¿dónde está el ID?" --> D((Red distribuida<br/>HyperDHT))
  B[Equipo B] -- publica su ID --> D
  A <== "directo y cifrado (UDP hole punching)" ==> B
```

- Primero se prueba la red local y, a la vez, internet. Gana la vía que antes responda.
- No hay que abrir puertos ni tener servidor: los dos routers se abren paso con ayuda de [HyperDHT](https://github.com/holepunchto/hyperdht), una red pública. Por ella solo pasa la presentación; la sesión va directa entre los dos equipos.
- **Cuándo no se puede:** si una red bloquea UDP, o si las dos usan un NAT que cambia de puerto en cada conexión (algunas redes móviles y de empresa). El programa lo dice; en ese caso, usa otra red o una VPN.
- Se puede desactivar en Ajustes y dejarlo solo en red local. También se puede escribir una dirección IP.

Puertos en red local: TCP 47600 (sesión) y UDP 47601 (descubrimiento). Ver arriba lo del firewall. No abras ninguno en el router.

## Seguridad

- Cifrado extremo a extremo: X25519 + AES-256-GCM, con claves nuevas en cada conexión. La red distribuida no ve nada de la sesión.
- Quien sepa tu ID puede **pedir** acceso. Para entrar hace falta que alguien acepte en pantalla o la contraseña del equipo.
- El ID sale de la clave propia del equipo con una función lenta (scrypt): fabricar otra clave con tu mismo ID cuesta miles de horas de procesador. Tras la primera conexión se guarda la clave completa y, si cambia, se rechaza.
- Contraseña: 5 intentos por equipo y 20 en total cada 10 minutos; las fáciles no se admiten. Peticiones en pantalla: tras 3 rechazos se ignora a ese equipo 30 minutos, y hay un tope total.
- Durante la sesión, la ventana principal del equipo controlado se abre y muestra arriba quién está conectado, con permisos, chat y Desconectar; el icono de la bandeja también lo indica. Si la captura de pantalla se cae o se cuelga, la sesión se corta sola (como mucho en unos 12 s).
- Los secretos se guardan cifrados con la cuenta de Windows. Cada equipo lleva su registro local, con tope de tamaño.
- Entrando por IP no se comprueba el ID: hazlo solo en redes de confianza.
- El protocolo es propio y no ha pasado una auditoría externa.

## Límites de esta versión

- Solo Windows de 64 bits, con una sesión de usuario iniciada. No controla la pantalla de bloqueo, el inicio de sesión ni los avisos de UAC.
- No controla ventanas abiertas como administrador salvo que este programa también se ejecute como administrador.
- Sin Ctrl+Alt+Supr, audio, impresión remota, grabación ni reinicio remoto.
- Portapapeles solo de texto. Archivos sueltos, no carpetas.
- El teclado se envía por posición de tecla: los dos equipos deben usar la misma distribución.

## Si algo falla

- "Registro" > "Abrir carpeta de registros": `audit.jsonl` (quién se conectó) y `app.log` (errores del programa).
- Configuración dañada: se recupera sola de la copia; la dañada queda como `config.danada-...json`.
- "Windows no pudo abrir las claves": vuelve a poner la contraseña. El ID del equipo cambia.
- "Sin conexión por internet": no hay internet o la red bloquea UDP. En la red local sigue funcionando.
- Error grave: se apunta, se cortan las sesiones y el programa se reinicia solo (una vez por minuto como mucho).
- Un equipo sale con "tiene mal la fecha u hora": corrígela en ese equipo.
- Con dos usuarios de Windows abiertos a la vez en un PC, solo el primero recibe conexiones.

## Pruebas

- `npm test`: núcleo y regresiones.
- `npm run e2e`: dos copias reales en este equipo; mueve el ratón un instante.
- `npm run por-id`: dos copias que no se ven en la red local se conectan por internet.
- `npm run internet -- host <sala>` y `npm run internet -- visor <sala>`: entre dos equipos de redes distintas.
- `npm run resilience`: provoca caídas, cuelgues, configuración dañada, red lenta, etc.

## Licencia

Software libre bajo licencia [MIT](LICENSE). Cualquiera puede usarlo, copiarlo, modificarlo y repartirlo, también con fines comerciales, siempre que mantenga el aviso "Copyright (c) 2026 Sergio Bernabé". Se entrega sin garantía.
