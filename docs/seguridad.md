# Seguridad

Qué protege el programa, de qué no protege y qué hay que cuidar.

## Qué está protegido

| Riesgo | Cómo se evita |
| --- | --- |
| Alguien escucha la conexión | Cifrado de extremo a extremo (X25519 + AES-256-GCM), con claves nuevas en cada conexión |
| Alguien se hace pasar por un equipo | El ID sale de la clave Ed25519 del equipo; fabricar otra con el mismo ID cuesta miles de horas de procesador, y tras la primera conexión se exige la clave exacta |
| Alguien entra sin permiso | Hace falta que alguien acepte en pantalla o la contraseña del equipo, y, si se activa, el código del doble factor. Con la lista de equipos autorizados, el resto no puede ni pedir acceso |
| Adivinar la contraseña | Nunca viaja; se demuestra con un desafío ligado a cada conexión. 5 intentos por equipo y 20 en total cada 10 minutos. Se rechazan las fáciles |
| Llenar la pantalla de peticiones | Tras 3 rechazos, ese equipo se ignora 30 minutos; como mucho 12 peticiones cada 10 minutos |
| Uso a escondidas | El equipo controlado muestra quién está conectado (ventana principal y bandeja), si le están grabando, y lo apunta todo en el registro |
| Un usuario del equipo se da acceso a sí mismo | Instalado, los ajustes de seguridad (contraseña, doble factor, lista, permisos) solo los cambia un administrador del equipo |
| Saltarse los permisos de Windows a través del programa | El núcleo corre como SYSTEM, pero la interfaz como el usuario, y los archivos se leen y escriben suplantando al usuario de la sesión: nadie ve ni toca más de lo que podría él solo |
| Robar la clave del canal local | Está en un archivo que solo leen el usuario de la sesión, SYSTEM y los administradores; se renueva si cambia el usuario |
| Colar archivos o enlaces en las carpetas del núcleo | Las carpetas de ProgramData solo las escriben SYSTEM y los administradores |
| Archivos con nombres dañinos | Los nombres se limpian por partes; nunca se sale de la carpeta de destino ni se sobrescribe nada |
| Reutilizar un pase de reinicio | Vale una vez, 10 minutos, para el mismo equipo y con los mismos permisos |
| Actualización falsa | Solo se instalan versiones firmadas con la clave del autor, del mismo programa y más nuevas |
| Robo de los datos guardados | La clave del equipo, la contraseña y el secreto del doble factor van cifrados con DPAPI (instalado, de la cuenta SYSTEM) |

## Qué no protege

- **Un equipo ya comprometido.** Quien controle uno de los dos equipos puede hacer lo mismo que su usuario.
- **Aceptar a quien no se debe.** El nombre de la petición lo elige quien llama: hay que fijarse en el **ID**.
- **Entrar por dirección IP.** No se comprueba la identidad del otro equipo: solo en redes de confianza.
- **Una contraseña compartida de más.** Con ella (y el código, si hay doble factor) se entra sin que nadie acepte. Instalado, eso incluye la pantalla de inicio de sesión y los avisos de administrador.
- **Pantalla negra frente a Ctrl + Alt + Supr.** Windows siempre deja que quien está delante recupere el control con Ctrl + Alt + Supr, y está bien que sea así.

## Qué hay que cuidar

- **La clave de firma de actualizaciones** (`%USERPROFILE%\.escritorio-remoto-id\clave-actualizaciones.pem`, en el equipo de quien publica). Quien la tenga puede publicar versiones que todos los equipos instalarán como SYSTEM. Guárdala con copia de seguridad y fuera de cualquier repositorio.
- **La cuenta de GitHub** desde la que se publica. Sin la clave no puede colar una versión, pero sí borrar las publicadas.
- **La firma de código.** Los ejecutables no la llevan. Para un servicio de control remoto es muy recomendable comprar un certificado: si no, Windows y los antivirus desconfiarán.
- **`/PASSWORD=` en instalaciones masivas.** La contraseña queda en la línea de órdenes de quien despliega (por ejemplo, en el sistema de despliegue). Cámbiala después si hace falta.

## Estado

El protocolo es propio y no ha pasado una auditoría externa. Hay pruebas automáticas de ataques con claves falsas, tráfico manipulado, contraseñas y códigos incorrectos, equipos no autorizados, pases reutilizados, actualizaciones manipuladas y rutas de archivo maliciosas (`npm test` y `npm run resilience`).
