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

## 6. Actualización

Solo si se publica una versión nueva durante la prueba.

- [ ] Abajo en la ventana principal de B aparece "se actualizará a la x.y.z".
- [ ] Sin sesiones, B se actualiza y vuelve a abrirse solo; la versión de abajo cambia.
- [ ] Con una sesión abierta, B no se actualiza hasta que termina.

## Redes donde puede fallar por internet

Si A no conecta con "las dos redes no dejan abrir la conexión directa", no es un fallo de la prueba: es una red con NAT simétrico o UDP bloqueado. Apunta qué redes eran (por ejemplo, "4G de tal operador" o "wifi de invitados de la oficina"). Así se sabrá si hace falta añadir un servidor de respaldo.
