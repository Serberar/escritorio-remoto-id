# Guía de uso

Para quien va a usar el programa: conectarse a otro equipo o dejar que se conecten al suyo.

## Instalar

Descarga la última versión de la [página de versiones](https://github.com/Serberar/escritorio-remoto-id/releases/latest). Hay dos archivos:

| | Instalador | Portable |
| --- | --- | --- |
| Para qué | Equipos a los que se da soporte | Soporte puntual, o para el equipo desde el que se da soporte |
| Cómo | Doble clic; pide permiso de administrador una vez | Doble clic y listo |
| Avisos de UAC, Administrador de tareas, pantalla de bloqueo, Ctrl + Alt + Supr | Sí | No |
| Entrar sin que haya nadie, también antes de iniciar sesión | Sí | Solo con la sesión iniciada y el programa abierto |
| Reiniciar y volver a entrar solo | Sí | No |
| Actualización | Automática | Automática |

Windows avisará la primera vez ("Windows protegió su PC"), porque el programa no lleva certificado de firma. Pulsa **Más información** y luego **Ejecutar de todas formas**.

**Instalación en muchos equipos:** `Instalador-Escritorio Remoto ID-<versión>.exe /S /PASSWORD=ClaveSegura123` instala sin preguntar y deja puesta la contraseña de acceso sin supervisión.

## La ventana principal

- **Tu ID**: nueve cifras que identifican este equipo. Es lo que tienes que dar a quien te vaya a ayudar.
- **Nombre**: cómo te ven los demás. Por defecto es tu usuario de Windows; se cambia con **Cambiar** o en Ajustes.
- **IP local**: la dirección del equipo en tu red, por si alguien quiere entrar por IP.
- **Estado**: punto verde si todo va bien.
- **Equipos**: los de tu red aparecen solos; los demás se guardan tras la primera conexión. Si un equipo guardado de tu red está apagado, **Encender** intenta despertarlo (Wake-on-LAN, si su placa lo permite).
- Al cerrar la ventana, el programa sigue en la bandeja del sistema, junto al reloj.

## Conectarte a otro equipo

1. Pide a la otra persona su ID.
2. Escríbelo arriba y pulsa **Conectar**.
3. La otra persona acepta en su pantalla, o tú escribes la contraseña de ese equipo. Si tiene el doble factor activado, después te pedirá el código de 6 cifras de la app de autenticación.

## Durante la sesión (ventana del visor)

| Control | Para qué |
| --- | --- |
| Pantallas | Con varios monitores, "Todas las pantallas" los muestra juntos y del mismo tamaño; también puedes elegir uno |
| Zoom | Ajustar, 100 %, 150 %, 200 %, o **Ctrl + rueda** para ampliar donde apuntas. Para moverte con zoom: arrastra con la rueda pulsada o con **Ctrl + clic** |
| Atajos | Combinaciones que tu Windows se quedaría: Windows, Alt + Tab, Ctrl + Mayús + Esc, **Ctrl + Alt + Supr**... |
| Equipo | Bloquear, cerrar sesión, reiniciar, reiniciar en modo seguro con red, apagar. Al reiniciar desde aquí, la sesión vuelve sola cuando el equipo arranca |
| Pantalla negra | Quien está delante ve su pantalla en negro y no puede usar su ratón ni teclado; tú sigues viendo y trabajando |
| Archivos | Gestor de archivos: navega por el otro equipo, descarga archivos o carpetas enteras y sube los tuyos a la carpeta que elijas |
| Enviar archivo | Manda archivos sueltos a las Descargas del otro equipo. También arrastrándolos encima de la imagen |
| Recibidos | Abre tu carpeta de archivos recibidos |
| Chat | Mensajes con la persona del otro equipo |
| Solo ver | Mirar sin controlar |
| Traducir teclado | Para equipos con distinta distribución de teclado: se envía la letra que escribes, no la tecla |
| Sonido | Oír lo que suena en el otro equipo |
| Pizarra | Dibujar sobre su pantalla para señalar algo. Los trazos se borran solos |
| Grabar | Solo si lo activas en Ajustes ("Mostrar el botón Grabar en las sesiones"). Guarda la sesión en vídeo en tus Descargas; el otro equipo ve que se está grabando |
| Pantalla completa | En este modo, Alt + Tab y la tecla Windows van al otro equipo. Mantén **Esc** para salir |

Si el otro equipo pide permiso de administrador (aviso de UAC), está bloqueado o en la pantalla de inicio de sesión, lo verás y lo podrás usar, si tiene el programa **instalado**.

## Cuando alguien se conecta a tu equipo

- La ventana principal se abre sola con una tarjeta naranja: quién es, su ID y desde dónde. **Acepta solo si lo esperabas.** El nombre lo elige quien llama; el ID no se puede imitar.
- Puedes quitar permisos antes de aceptar: ratón y teclado, portapapeles, archivos.
- Mientras dura la sesión, arriba en la ventana principal ves quién está conectado y puedes cambiar los permisos, escribirle, enviarle archivos o **Desconectar**. Si te está grabando, también lo verás ahí.

## Entrar sin que haya nadie delante

1. En ese equipo (instalado): **Ajustes > Acceso sin supervisión**, pon una contraseña.
2. Recomendado: **Activar doble factor**. Añade la clave que aparece en una app de autenticación (Google Authenticator, Microsoft Authenticator...) y escribe el primer código para activarlo. Desde entonces, para entrar con la contraseña hará falta también el código de la app.
3. Para conectarte: su ID, la contraseña y, si lo tiene activado, el código.

En la versión instalada, estos ajustes solo los puede cambiar un administrador de ese equipo.

## Ajustes

- **Nombre** y **Tema** (según Windows, claro u oscuro).
- **Permitir que se conecten a este equipo**, **Conexión por internet**, **Preguntar en pantalla** cuando alguien se conecte sin contraseña.
- **Quién puede conectarse**: una lista de ID. Si la rellenas, solo esos equipos pueden ni siquiera pedir acceso.
- **Permisos al entrar con contraseña**.
- **Iniciar con Windows**: solo en el portable. Instalado, el servicio arranca siempre con el equipo.
- **Actualizaciones**: se buscan solas cada 6 horas y se instalan cuando no hay sesiones. **Buscar actualizaciones** comprueba al momento y **Actualizar ahora** instala la nueva versión sin esperar (si hay sesiones abiertas, avisa antes).

## Archivos

Lo que te envían se guarda en `Descargas\Escritorio Remoto ID`, y las grabaciones en su subcarpeta `Grabaciones`. Nunca se sobrescribe nada: si ya existe un archivo con el mismo nombre, el nuevo se guarda como `nombre (1).ext`.

## Registro

En **Registro** ves quién se conectó a tu equipo, cuándo, con qué método, qué archivos se pasaron y qué órdenes se dieron. **Exportar CSV** lo guarda para abrirlo con Excel.

## Si algo no funciona

| Mensaje | Qué hacer |
| --- | --- |
| Ese equipo no está en línea | Comprueba el ID y que el otro tiene el programa abierto |
| Las dos redes no dejan abrir la conexión directa | Alguna de las dos redes lo impide (algunas redes móviles y de empresa). Prueba desde otra red o con una VPN |
| Ese equipo solo admite conexiones de equipos autorizados | Tu ID no está en su lista |
| Código incorrecto | Escribe el código que muestra la app en ese momento; revisa que la hora del móvil sea correcta |
| Sin conexión por internet | No hay internet o la red bloquea UDP. En la red local sigue funcionando |
| Tiene mal la fecha u hora | Corrige la hora en ese equipo |

Lo que todavía no hace: varias sesiones en pestañas de una misma ventana, copiar y pegar archivos con el portapapeles (usa el gestor de archivos) e impresión remota.
