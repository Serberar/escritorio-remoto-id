# Escritorio Remoto ID

Escritorio remoto para Windows, de equipo a equipo, con un ID de 9 cifras. Sin servidor propio, sin cuentas y sin límites de tiempo, equipos o sesiones.

Creado por Sergio Bernabé. Software libre con licencia [MIT](LICENSE).

## Qué hace

- **Conexión por ID desde cualquier red.** Escribe el ID del otro equipo y conecta, esté en tu oficina, en otra o en casa. No hay que abrir puertos en el router.
- **Red local automática.** Los equipos de la misma red aparecen solos, y la conexión va directa por la red local.
- **Cifrado de extremo a extremo.** Nadie más ve la sesión, tampoco la red que ayuda a conectar.
- **Siempre con permiso.** Para entrar, alguien acepta en pantalla o se usa la contraseña del equipo. El equipo controlado ve en todo momento quién está conectado y puede cortar.
- **Varios monitores**, vistos juntos y del mismo tamaño o de uno en uno, con zoom y arrastre para moverse.
- **Archivos, chat y portapapeles** en los dos sentidos.
- **Acceso sin supervisión** con contraseña, arrancando con Windows.
- **Actualizaciones automáticas** y firmadas: el programa se actualiza solo cuando no hay sesiones.
- **Sin administrador**, ni para instalar ni para actualizar.

## Descargar

Última versión: **[página de versiones](https://github.com/Serberar/escritorio-remoto-id/releases/latest)**.

- `EscritorioRemotoID-Portable.exe`: doble clic y listo, sin instalar.
- `EscritorioRemotoID-Instalador-<versión>.exe`: lo instala para el usuario de Windows y lo deja en el menú Inicio.

Los ejecutables no están firmados con certificado de código: Windows avisará la primera vez. Pulsa **Más información** y luego **Ejecutar de todas formas**.

## Empezar

1. Abre el programa en los dos equipos. Cada uno muestra su **ID**.
2. En el tuyo, escribe el ID del otro y pulsa **Conectar**.
3. En el otro, alguien pulsa **Aceptar**.

Para entrar a un equipo sin nadie delante: en ese equipo, **Ajustes > Acceso sin supervisión**, pon una contraseña y deja marcado "Iniciar con Windows".

Todo lo demás está en la [guía de uso](docs/uso.md).

## Documentación

| Documento | Para quién |
| --- | --- |
| [Guía de uso](docs/uso.md) | Quien usa el programa: conectar, aceptar, visor, archivos, ajustes, problemas |
| [Cómo funciona](docs/como-funciona.md) | Por dentro: conexión, cifrado, vídeo, monitores, actualizaciones, dónde guarda cada cosa |
| [Seguridad](docs/seguridad.md) | Qué protege, qué no, y qué hay que cuidar |
| [Desarrollo](docs/desarrollo.md) | Compilar, probar, publicar versiones y cambiar la marca |
| [Prueba real](docs/prueba-real.md) | Lista de comprobación para probarlo entre dos equipos |

## Requisitos y límites

- Windows 10 u 11 de 64 bits, con una sesión de usuario iniciada.
- Por internet necesita que las redes dejen pasar UDP. Entre dos redes con NAT simétrico (algunas móviles y de empresa) no puede conectar directamente, y no hay servidor de respaldo. En la red local siempre funciona.
- No controla la pantalla de bloqueo ni la de inicio de sesión, los avisos de administrador (UAC) ni las ventanas abiertas como administrador, salvo que el programa también se ejecute como administrador.
- Sin Ctrl + Alt + Supr, audio, impresión remota ni grabación.
- Portapapeles solo de texto. Archivos sueltos, no carpetas.
- El teclado va por posición de tecla: los dos equipos deben usar la misma distribución.
- El protocolo es propio y no ha pasado una auditoría externa.

## Desarrollo rápido

```powershell
npm install
```
```powershell
npm start
```
```powershell
npm test
```

Generar los ejecutables: `npm run dist`. Publicar una versión: sube `version` en `package.json`, y ejecuta `npm run dist` y después `npm run release -- publicar`. Más detalles en [Desarrollo](docs/desarrollo.md).

## Licencia

[MIT](LICENSE). Cualquiera puede usarlo, copiarlo, modificarlo y repartirlo, también con fines comerciales, siempre que mantenga el aviso "Copyright (c) 2026 Sergio Bernabé". Se entrega sin garantía.
