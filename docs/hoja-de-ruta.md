# Hoja de ruta: soporte completo

Objetivo: poder hacer todo lo que hace AnyDesk, y más, en Windows.

## Arquitectura de destino

Hoy todo corre como un programa del usuario, y Windows le impide tocar ventanas de administrador, avisos de UAC y la pantalla de bloqueo. La versión instalada pasa a tener tres piezas:

| Pieza | Cuenta | Qué hace |
| --- | --- | --- |
| Servicio de Windows (C#, `csc` de .NET Framework 4.8, que viene con Windows) | SYSTEM, sesión 0 | Arranca con el equipo, sin necesidad de iniciar sesión. Lanza el núcleo en la sesión que se ve en pantalla y lo vuelve a lanzar si se cierra o cambia la sesión. Ctrl + Alt + Supr |
| Núcleo (`Escritorio Remoto ID.exe --core`) | SYSTEM, sesión de la consola | Red, ID del equipo, sesiones entrantes y salientes, captura, ratón y teclado, actualizaciones |
| Interfaz (`Escritorio Remoto ID.exe`) | Usuario | Ventana principal y visor. Habla con el núcleo por un canal local autenticado. Lee y escribe los archivos como el usuario |

La interfaz no corre como SYSTEM a propósito: si las ventanas tuvieran permisos de sistema, cualquier usuario podría usarlas para saltarse los permisos de Windows (diálogos de archivo, carpetas, etc.). Por la misma razón, los archivos que se envían o reciben los lee y escribe la interfaz, no el núcleo.

El portable sigue funcionando como ahora, todo en un proceso del usuario, para soporte puntual sin instalar.

## Fases

### Fase 1. Base de soporte completo
- Instalador para todo el equipo (pide administrador una vez), en `Program Files`, con el servicio y las reglas de firewall.
- Servicio, núcleo e interfaz separados, con un canal local autenticado.
- Un solo ID por equipo, el del núcleo, para entrar y para salir.
- Actualizaciones aplicadas por el núcleo, sin preguntar a nadie.
- **Resultado:** control del Administrador de tareas y de cualquier programa de administrador, aunque el usuario no lo sea.

### Fase 2. Pantallas protegidas
- Captura y control del escritorio seguro: avisos de UAC, pantalla de bloqueo, inicio de sesión.
- Ctrl + Alt + Supr.
- Acceso sin ningún usuario con la sesión iniciada.

### Fase 3. Control del equipo
- Reiniciar y volver a conectar solo, también en modo seguro con red.
- Bloquear, cerrar sesión, apagar.
- Modo privacidad: pantalla negra en el equipo remoto y bloqueo de su ratón y teclado.
- Wake-on-LAN desde otro equipo de la misma red.

### Fase 4. Sesión más rica
- Sonido del equipo remoto.
- Gestor de archivos: navegar por las carpetas del otro equipo y copiar carpetas enteras.
- Copiar y pegar archivos con el portapapeles.
- Grabación de sesiones.
- Pizarra: dibujar sobre la pantalla para señalar.
- Varias sesiones en pestañas.
- Teclado con traducción entre distribuciones distintas.

### Fase 5. Conectividad
- Retransmisión para redes donde la conexión directa no es posible (NAT simétrico, UDP bloqueado). Requiere un servidor de retransmisión propio, que solo reenvía tráfico cifrado.
- Libreta de direcciones con estado en línea también por internet.

### Fase 6. Administración y seguridad
- Perfiles de permisos y lista de ID autorizados.
- Doble factor (TOTP) para el acceso sin supervisión.
- Registro de auditoría exportable.
- Instalación masiva silenciosa con contraseña preconfigurada.
- Firma de código con certificado. Hace falta comprarlo: sin él, Windows y los antivirus desconfiarán de un servicio de control remoto.

## Fuera de alcance por ahora

Clientes para macOS, Linux, Android e iOS. Todo el programa es específico de Windows.
