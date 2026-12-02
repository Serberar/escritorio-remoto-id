# Hoja de ruta: soporte completo

Objetivo: poder hacer todo lo que hace AnyDesk, y más, en Windows.

## Arquitectura

La versión instalada tiene tres piezas, más un agente para las pantallas protegidas:

| Pieza | Cuenta | Qué hace |
| --- | --- | --- |
| Servicio de Windows (`service/Servicio.cs`, compilado con el `csc` de .NET Framework 4.8 que trae Windows) | SYSTEM, sesión 0 | Arranca con el equipo, sin necesidad de iniciar sesión. Lanza el núcleo en la sesión que se ve en pantalla, y la interfaz al usuario que la inicia. Ctrl + Alt + Supr. Arranca también en modo seguro con red |
| Núcleo (`Escritorio Remoto ID.exe --core`) | SYSTEM, sesión de la consola | Red, ID del equipo, sesiones, captura, ratón y teclado, actualizaciones |
| Agente (`service/Agente.cs`) | SYSTEM, hijo del núcleo | Escritorio seguro: lo captura y aplica en él el ratón y el teclado |
| Interfaz (`Escritorio Remoto ID.exe`) | Usuario | Ventana principal, visores y gestor de archivos. Habla con el núcleo por un canal local autenticado |

El portable funciona todo en un proceso del usuario, sin servicio, para soporte puntual.

## Estado

### Fase 1. Base de soporte completo: hecha

- Instalador para todo el equipo con servicio, firewall y datos protegidos en ProgramData.
- Núcleo como SYSTEM e interfaz como usuario, con canal local autenticado.
- Archivos leídos y escritos con los permisos del usuario de la sesión.
- Actualizaciones aplicadas por el núcleo, sin preguntar.
- Probado en real: control del Administrador de tareas.

### Fase 2. Pantallas protegidas: hecha

- Avisos de UAC, pantalla de bloqueo e inicio de sesión: se ven y se controlan.
- Ctrl + Alt + Supr.
- Probado en real: UAC cerrado desde la sesión, Ctrl + Alt + Supr y desbloqueo.

### Fase 3. Control del equipo: hecha

- Bloquear, cerrar sesión, reiniciar, reiniciar en modo seguro con red, apagar.
- Reiniciar y volver a entrar solo, con un pase de un solo uso.
- Pantalla negra con ratón y teclado del otro lado bloqueados.
- Wake-on-LAN para equipos guardados de la misma red.
- Pendiente de probar con dos equipos: reinicio real y modo seguro.

### Fase 4. Sesión más rica: casi hecha

- Hecho: gestor de archivos (carpetas en los dos sentidos), sonido, grabación de sesiones, pizarra, teclado con traducción.
- Pendiente: varias sesiones en pestañas de una misma ventana (hoy cada sesión tiene su ventana) y copiar y pegar archivos con el portapapeles (hoy se usa el gestor de archivos o arrastrar).

### Fase 5. Conectividad: aplazada

- Retransmisión para redes donde la conexión directa no es posible (NAT simétrico, UDP bloqueado). Necesita un servidor propio que solo reenvíe tráfico cifrado. Se decidió dejarlo para más adelante.
- Libreta de direcciones con estado en línea también por internet.

### Fase 6. Administración y seguridad: hecha, salvo la firma

- Ajustes de seguridad solo para administradores del equipo (instalado).
- Lista de equipos autorizados.
- Doble factor (TOTP) para el acceso con contraseña.
- Registro exportable a CSV.
- Instalación masiva silenciosa con contraseña: `Instalador.exe /S /PASSWORD=clave`.
- Pendiente: firma de código con certificado. Hay que comprarlo. Sin él, Windows y los antivirus desconfiarán de un servicio de control remoto.

## Fuera de alcance por ahora

Clientes para macOS, Linux, Android e iOS. Todo el programa es específico de Windows.
