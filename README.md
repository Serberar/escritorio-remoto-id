# Escritorio Remoto ID

Escritorio remoto y soporte técnico para Windows, de equipo a equipo, con un ID de 9 cifras. Sin cuentas y sin límites de tiempo, equipos o sesiones.

Creado por Sergio Bernabé. Software libre con licencia [MIT](LICENSE).

## Qué hace

### Conectar

- **Por ID desde cualquier red**, sin abrir puertos en el router. En la red local, los equipos aparecen solos y la conexión va directa.
- **Cifrado de extremo a extremo.** Nadie más ve la sesión, tampoco la red que ayuda a conectar.
- **Siempre con permiso**: alguien acepta en pantalla, o se usa la contraseña del equipo, con **doble factor** opcional y **lista de equipos autorizados**.

### Acceso total al equipo (instalado)

- Ventanas de administrador, **avisos de UAC**, **pantalla de bloqueo** e **inicio de sesión**, y **Ctrl + Alt + Supr**.
- **Sin nadie delante**, también antes de iniciar sesión.
- **Reiniciar y volver a entrar solo**, también en modo seguro con red. Bloquear, cerrar sesión, apagar, y **Wake-on-LAN**.
- **Pantalla negra**: el otro lado ve su pantalla en negro y no puede tocar el ratón ni el teclado mientras trabajas.

### Durante la sesión

- **Varios monitores**, juntos y del mismo tamaño o de uno en uno, con zoom y arrastre.
- **Gestor de archivos** con carpetas en los dos sentidos, chat y portapapeles.
- **Sonido** del equipo remoto, **pizarra** para señalar, **grabación** de la sesión y **teclado con traducción** entre distribuciones distintas.

### Administración

- Ajustes de seguridad solo para administradores del equipo, registro exportable, **instalación masiva** silenciosa con contraseña y **actualizaciones automáticas firmadas**.

## Descargar

Última versión: **[página de versiones](https://github.com/Serberar/escritorio-remoto-id/releases/latest)**.

- `EscritorioRemotoID-Instalador-<versión>.exe`: para los equipos a los que se da soporte. Pide administrador una vez e instala un servicio de Windows.
- `EscritorioRemotoID-Portable.exe`: doble clic y listo, para soporte puntual o para el equipo desde el que se da soporte. Sin servicio no llega a los avisos de UAC ni a la pantalla de bloqueo.

Los ejecutables no están firmados con certificado de código: Windows avisará la primera vez. Pulsa **Más información** y luego **Ejecutar de todas formas**.

Instalación masiva: `EscritorioRemotoID-Instalador-<versión>.exe /S /PASSWORD=ClaveSegura123`.

## Empezar

1. Abre el programa en los dos equipos. Cada uno muestra su **ID**.
2. En el tuyo, escribe el ID del otro y pulsa **Conectar**.
3. En el otro, alguien pulsa **Aceptar**.

Para entrar sin nadie delante: en ese equipo (instalado), **Ajustes > Acceso sin supervisión**, pon una contraseña y, mejor, activa el doble factor.

Todo lo demás está en la [guía de uso](docs/uso.md).

## Documentación

| Documento | Para quién |
| --- | --- |
| [Guía de uso](docs/uso.md) | Quien usa el programa: conectar, aceptar, visor, archivos, ajustes, problemas |
| [Cómo funciona](docs/como-funciona.md) | Por dentro: servicio, núcleo, conexión, cifrado, vídeo, sonido, archivos, dónde guarda cada cosa |
| [Seguridad](docs/seguridad.md) | Qué protege, qué no, y qué hay que cuidar |
| [Desarrollo](docs/desarrollo.md) | Compilar, probar, publicar versiones y cambiar la marca |
| [Prueba real](docs/prueba-real.md) | Lista de comprobación para probarlo entre dos equipos |
| [Hoja de ruta](docs/hoja-de-ruta.md) | Qué está hecho y qué falta |

## Requisitos y límites

- Windows 10 u 11 de 64 bits.
- Por internet necesita que las redes dejen pasar UDP. Entre dos redes con NAT simétrico (algunas móviles y de empresa) no conecta directamente, y todavía no hay servidor de retransmisión. En la red local siempre funciona.
- Todavía no tiene: sesiones en pestañas, copiar y pegar archivos con el portapapeles (se usa el gestor de archivos), impresión remota, ni clientes para otros sistemas.
- Sin certificado de firma de código: algunos antivirus pueden desconfiar del servicio.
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
