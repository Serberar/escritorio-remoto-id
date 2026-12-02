# Seguridad

Qué protege el programa, de qué no protege y qué hay que cuidar.

## Qué está protegido

| Riesgo | Cómo se evita |
| --- | --- |
| Alguien escucha la conexión | Cifrado de extremo a extremo (X25519 + AES-256-GCM), con claves nuevas en cada conexión. La red distribuida de internet solo ve la presentación, nunca la sesión |
| Alguien se hace pasar por un equipo | Cada equipo tiene su clave Ed25519 y el ID sale de ella. Fabricar otra clave con el mismo ID cuesta miles de horas de procesador, y tras la primera conexión se exige la clave exacta |
| Alguien entra sin permiso | Hace falta que alguien acepte en pantalla o la contraseña del equipo. Saber el ID solo permite **pedir** acceso |
| Adivinar la contraseña | Nunca viaja; se demuestra con un desafío ligado a cada conexión. 5 intentos por equipo y 20 en total cada 10 minutos. Se rechazan las fáciles |
| Llenar la pantalla de peticiones | Tras 3 rechazos, ese equipo se ignora 30 minutos; como mucho 12 peticiones cada 10 minutos |
| Uso a escondidas | Durante una sesión, el equipo controlado muestra en su ventana principal quién está conectado, y lo dice también el icono de la bandeja. Se puede cortar o quitar permisos en cualquier momento. Cada conexión queda en el registro |
| Archivos dañinos en el nombre | El nombre se limpia: sin rutas ni nombres reservados de Windows. Nunca se sobrescribe nada |
| Actualización falsa | Solo se instalan versiones firmadas con la clave privada del autor, del mismo programa y más nuevas. Aunque alguien entrara en la cuenta de GitHub, no podría colar una versión |
| Robo de los datos guardados | La clave del equipo y la contraseña se guardan cifradas con la cuenta de Windows (DPAPI) |

## Qué no protege

- **Un equipo ya comprometido.** Si alguien controla uno de los dos equipos, puede ver o hacer lo mismo que su usuario.
- **Aceptar a quien no se debe.** El nombre que aparece en la petición lo elige quien llama. Hay que fijarse en el **ID**, y aceptar solo conexiones que se esperaban.
- **Entrar por dirección IP.** Así no se sabe qué ID esperar y no se comprueba la identidad del otro equipo. Úsalo solo en redes de confianza.
- **Una contraseña compartida de más.** Quien la tenga entra sin que nadie acepte, con los permisos de "Permisos al entrar con contraseña".

## Qué hay que cuidar

- **La clave de firma de actualizaciones** (`%USERPROFILE%\.escritorio-remoto-id\clave-actualizaciones.pem`), en el equipo de quien publica. Quien la tenga puede publicar versiones que todos los equipos instalarán. Guárdala con copia de seguridad y fuera de cualquier repositorio. Si se pierde, los equipos instalados no aceptarán más actualizaciones y habrá que reinstalarlos a mano con una versión que lleve una clave nueva.
- **La cuenta de GitHub** desde la que se publica. Sin la clave no puede colar una versión, pero sí borrar las publicadas y dejar a los equipos sin actualizaciones.
- **Los ejecutables no están firmados** con certificado de código. Windows avisará con SmartScreen y no hay forma de que el usuario compruebe quién los hizo, salvo descargarlos de la página oficial de versiones.

## Estado

El protocolo es propio y no ha pasado una auditoría externa. Hay pruebas automáticas de ataques con claves falsas, tráfico manipulado, contraseñas incorrectas, reconexiones en ráfaga y actualizaciones manipuladas (`npm test` y `npm run resilience`).
