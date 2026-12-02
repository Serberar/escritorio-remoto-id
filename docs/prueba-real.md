# Prueba real: lista de comprobación

Para probar el programa entre equipos de verdad antes de repartirlo. Hacen falta dos equipos: **A**, el que controla, y **B**, el controlado. Lo ideal es que estén en redes distintas, por ejemplo la oficina y una casa.

Apunta el resultado de cada punto. Si algo falla, en B ve a **Registro > Abrir carpeta de registros** y guarda `app.log` y `audit.jsonl`.

## 1. Instalación

- [ ] En B, el instalador se ejecuta sin pedir administrador (tras el aviso de SmartScreen).
- [ ] El programa arranca y muestra un ID de 9 cifras, el nombre (usuario de Windows) y dos puntos verdes.
- [ ] "Iniciar con Windows" está marcado en Ajustes.
- [ ] En A, el portable abre con doble clic.

## 2. Conexión

- [ ] Desde A, con el ID de B, aparece la petición en B, con la ventana principal delante y parpadeando.
- [ ] Al rechazar, A recibe "rechazó la conexión".
- [ ] Al aceptar, A ve la pantalla de B en pocos segundos.
- [ ] Tiempo desde Conectar hasta ver la pantalla: ______ s.
- [ ] En el registro de B consta si fue "por internet" o en la red local.

## 3. Sesión

- [ ] El ratón y el teclado funcionan, también con acentos y la ñ.
- [ ] Con dos monitores en B: "Todas las pantallas" los muestra juntos y del mismo tamaño, y el ratón cae en su sitio en cada uno.
- [ ] Zoom al 200 %, Ctrl + rueda, y moverse arrastrando con el botón central.
- [ ] Atajos: Windows + E abre el Explorador en B.
- [ ] Copiar un texto en A y pegarlo en B, y al revés.
- [ ] Enviar un archivo grande de A a B: llega a `Descargas\Escritorio Remoto ID` en B.
- [ ] Enviar un archivo de B a A: A pregunta antes de guardarlo.
- [ ] Chat en los dos sentidos.
- [ ] En B, quitar el permiso de ratón y teclado: A deja de poder controlar.
- [ ] La imagen va fluida al mover ventanas y con un vídeo en B.

## 4. Cortes

- [ ] Desconectar desde A y desde B.
- [ ] Quitar la red a B unos segundos: A lo indica y puede volver a conectar.
- [ ] Cerrar la ventana principal de B durante la sesión: la sesión sigue, y el icono de la bandeja dice quién está conectado.

## 5. Sin nadie delante

- [ ] En B: Ajustes > Acceso sin supervisión, poner una contraseña.
- [ ] Reiniciar B y no iniciar sesión en el programa: arranca solo en la bandeja.
- [ ] Desde A, entrar con la contraseña. Con una contraseña incorrecta, se rechaza.

## 5b. Control del equipo (instalado en B)

- [ ] Menú Equipo > Bloquear: A ve la pantalla de bloqueo de B y puede escribir la contraseña desde la sesión.
- [ ] Atajos > Ctrl + Alt + Supr: A ve la pantalla de seguridad de B.
- [ ] Un aviso de UAC en B (por ejemplo, abrir algo como administrador): A lo ve y puede pulsar Sí o No.
- [ ] El Administrador de tareas de B se puede usar desde A.
- [ ] Pantalla negra: B se ve en negro y su ratón y teclado no responden; A sigue viendo y controlando.
- [ ] Menú Equipo > Reiniciar: A avisa de que B se reinicia y **vuelve a entrar solo** cuando B arranca, sin que nadie acepte. Tiempo: ______ s.
- [ ] Wake-on-LAN: con B apagado (y el encendido por red activado en su BIOS), Encender desde un equipo de la misma red.

## 5c. Sesión y seguridad

- [ ] Archivos: navegar por las carpetas de B, descargar una carpeta entera y subir otra a una carpeta elegida.
- [ ] Sonido: con un vídeo o música sonando en B, se oye en A. El botón Sonido lo quita y lo pone.
- [ ] Pizarra: lo que se dibuja en A se ve en la pantalla de B y se borra solo.
- [ ] Grabar: el vídeo queda en Descargas\Escritorio Remoto ID\Grabaciones de A, y B ve que se le está grabando.
- [ ] Traducir teclado (si A y B tienen distribuciones distintas): las letras salen bien.
- [ ] Doble factor en B: con la contraseña sola no se entra; con el código de la app, sí.
- [ ] Lista de equipos autorizados en B: un equipo que no está no puede ni pedir acceso.
- [ ] En B, con un usuario que no es administrador: los ajustes de seguridad se ven pero no se pueden cambiar.
- [ ] Registro > Exportar CSV se abre bien en Excel.

## 6. Actualización

Solo si se publica una versión nueva durante la prueba.

- [ ] Abajo en la ventana principal de B aparece "se actualizará a la x.y.z".
- [ ] Sin sesiones, B se actualiza y vuelve a abrirse solo; la versión de abajo cambia.
- [ ] Con una sesión abierta, B no se actualiza hasta que termina.

## Redes donde puede fallar por internet

Si A no conecta con "las dos redes no dejan abrir la conexión directa", no es un fallo de la prueba: es una red con NAT simétrico o UDP bloqueado. Apunta qué redes eran (por ejemplo, "4G de tal operador" o "wifi de invitados de la oficina"). Así se sabrá si hace falta añadir un servidor de respaldo.
