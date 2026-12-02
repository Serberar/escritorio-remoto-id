# Guía de uso

Para quien va a usar el programa: conectarse a otro equipo o dejar que se conecten al suyo.

## Instalar

Descarga la última versión de la [página de versiones](https://github.com/Serberar/escritorio-remoto-id/releases/latest). Hay dos archivos:

| | Portable | Instalador |
| --- | --- | --- |
| Para qué | Probar o usarlo de vez en cuando | Equipos que se van a controlar a menudo |
| Cómo | Doble clic y listo | Doble clic; queda en el menú Inicio |
| Administrador | No | No |
| Actualización | Automática | Automática |

Windows avisará la primera vez ("Windows protegió su PC"), porque el programa no lleva certificado de firma. Pulsa **Más información** y luego **Ejecutar de todas formas**.

La primera vez que otro equipo de tu misma red se conecte, Windows puede preguntar por el firewall. Acepta para que funcione en la red local. Por internet no hace falta.

## La ventana principal

- **Tu ID**: nueve cifras que identifican este equipo. Es lo que tienes que dar a quien te vaya a ayudar.
- **Nombre**: cómo te ven los demás. Por defecto es tu usuario de Windows; se cambia con **Cambiar** o en Ajustes.
- **IP local**: la dirección del equipo en tu red, por si alguien quiere entrar por IP.
- **Estado**: punto verde si todo va bien. "Listo para recibir conexiones" y "Accesible por internet" son lo normal.
- **Equipos**: los de tu misma red aparecen solos; los demás se guardan después de la primera conexión.
- Al cerrar la ventana el programa sigue en la bandeja del sistema (junto al reloj). Para salir del todo: clic derecho en el icono > Salir.

## Conectarte a otro equipo

1. Pide a la otra persona su ID.
2. Escríbelo arriba y pulsa **Conectar**. Da igual que esté en tu oficina, en otra o en su casa.
3. La otra persona tiene que aceptar en su pantalla, o tú escribir la contraseña de ese equipo si la tiene puesta.

También puedes pulsar **Conectar** en un equipo de la lista o escribir una dirección IP.

## Durante la sesión (ventana del visor)

| Control | Para qué |
| --- | --- |
| Pantallas | Con varios monitores, "Todas las pantallas" las muestra juntas y del mismo tamaño; también puedes elegir una sola |
| Zoom | Ajustar a la ventana, 100 %, 150 % o 200 %. También con **Ctrl + rueda del ratón**, que amplía donde apuntas |
| Moverse con zoom | Arrastra con la rueda pulsada (botón central) o con **Ctrl + clic**. Con "Solo ver", basta arrastrar |
| Atajos | Envía combinaciones que tu propio Windows se quedaría: Windows, Alt + Tab, Alt + F4, Ctrl + Mayús + Esc... |
| Enviar archivo | Elige archivos para mandar. También puedes arrastrarlos encima de la imagen |
| Recibidos | Abre la carpeta donde se guardan los archivos que te mandan |
| Chat | Mensajes con la persona del otro equipo |
| Solo ver | Mirar sin controlar: no se envían ni el ratón ni el teclado |
| Pantalla completa | Ocupa toda la pantalla. En este modo, Alt + Tab y la tecla Windows van al otro equipo. Mantén pulsada **Esc** para salir |
| Desconectar | Termina la sesión |

El portapapeles de texto se comparte en los dos sentidos: lo que copias en un equipo se puede pegar en el otro.

## Cuando alguien se conecta a tu equipo

- La ventana principal se abre sola con una tarjeta naranja: quién es, su ID y desde dónde. **Acepta solo si lo esperabas.** El nombre lo elige quien llama; el ID no se puede imitar.
- Antes de aceptar puedes quitar permisos: ratón y teclado, portapapeles, archivos.
- Mientras dure la sesión, arriba en la ventana principal ves quién está conectado, puedes cambiar permisos, escribirle, enviarle archivos o pulsar **Desconectar**. El icono de la bandeja también dice quién está conectado.
- Si cierras la ventana, la sesión sigue; vuelve a abrirla desde la bandeja.

## Archivos

Los archivos que te envían se guardan en `Descargas\Escritorio Remoto ID`. Nunca se sobrescribe nada: si ya existe uno con el mismo nombre, el nuevo se guarda como `nombre (1).ext`.

- En el equipo controlado se guardan solos si la sesión tiene el permiso de archivos.
- En el equipo que controla, el programa pregunta antes de guardar.

Solo archivos sueltos, no carpetas.

## Entrar sin que haya nadie delante

Para equipos que quieres controlar aunque no haya nadie (un servidor, el PC de la oficina desde casa):

1. En ese equipo: **Ajustes > Acceso sin supervisión**, pon una contraseña y guárdala.
2. Deja marcado **Iniciar con Windows** (viene marcado por defecto).
3. Para conectarte, escribe su ID y luego la contraseña.

La contraseña tiene que ser difícil: las fáciles no se admiten. Tras 5 intentos fallidos, ese equipo queda bloqueado 10 minutos.

En **Permisos al entrar con contraseña** eliges qué se puede hacer en esas sesiones.

## Ajustes

- **Permitir que se conecten a este equipo**: si lo quitas, solo podrás conectarte tú a otros.
- **Conexión por internet**: si lo quitas, solo funciona dentro de tu red.
- **Preguntar en pantalla cuando alguien se conecte sin contraseña**: si lo quitas, solo se entra con contraseña.
- **Iniciar con Windows**: el programa arranca escondido en la bandeja al encender.

## Actualizaciones

Son automáticas. El programa mira si hay versión nueva al arrancar y cada 6 horas, la descarga y se actualiza solo cuando no hay ninguna sesión en marcha. Abajo en la ventana principal pone "se actualizará a la x.y.z" mientras espera.

## Si algo no funciona

| Mensaje | Qué hacer |
| --- | --- |
| Ese equipo no está en línea | Comprueba el ID y que el otro tiene el programa abierto |
| Las dos redes no dejan abrir la conexión directa | Alguna de las dos redes lo impide (pasa en algunas redes móviles y de empresa). Prueba desde otra red o con una VPN |
| Sin conexión por internet | No hay internet o la red bloquea UDP. En la red local sigue funcionando |
| Tiene mal la fecha u hora | Corrige la hora en ese equipo |
| El equipo no responde | Comprueba la red y el firewall del otro equipo |

En **Registro** ves quién se conectó a tu equipo y cuándo. **Abrir carpeta de registros** abre también el registro de errores (`app.log`), útil para enviarlo si hay un problema.

Lo que el programa no hace todavía: controlar la pantalla de bloqueo o de inicio de sesión, los avisos de administrador (UAC), Ctrl + Alt + Supr, audio, impresión remota ni grabar la sesión. El teclado se envía por posición de tecla, así que los dos equipos deben usar la misma distribución (español con español).
