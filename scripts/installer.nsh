; Instalador para todo el equipo: pide administrador una vez, instala en Program Files y registra el servicio
; "EscritorioRemotoID" (SYSTEM), que lanza el núcleo y la interfaz de cada usuario.
; Todo programa externo se llama con ruta completa: el instalador corre como administrador y, sin ella, Windows
; ejecutaria antes un archivo con ese nombre colocado junto al instalador.
!include "nsProcess.nsh"
!include "FileFunc.nsh"

!define SERVICE "EscritorioRemotoID"
!define SERVICE_EXE "$INSTDIR\resources\servicio\EscritorioRemotoIDServicio.exe"

!macro stopService
  nsExec::Exec '"$SYSDIR\sc.exe" stop ${SERVICE}'
  Pop $R0
  ${if} $R0 == 0
    Sleep 4000 ; el servicio cierra el núcleo y la interfaz
  ${endIf}
!macroend

; Sustituye la comprobacion de electron-builder, que llama a taskkill y tasklist sin ruta.
!macro customCheckAppRunning
  !insertmacro stopService
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${if} $R0 == 0
    ; En silencio (actualización) se cierra sin preguntar; también las interfaces de otros usuarios.
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
    Quit
    nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $R0
    Sleep 1500
  ${endIf}
!macroend

!macro customInstall
  ; Instalaciones antiguas por usuario (0.4.x) de quien instala: fuera, para no tener dos programas.
  ReadEnvStr $R1 LOCALAPPDATA
  IfFileExists "$R1\Programs\escritorio-remoto-id\Uninstall ${PRODUCT_NAME}.exe" 0 +3
    ExecWait '"$R1\Programs\escritorio-remoto-id\Uninstall ${PRODUCT_NAME}.exe" /S --updated'
    Sleep 1000

  ; Datos compartidos en ProgramData: solo SYSTEM y administradores escriben; los usuarios solo ven la carpeta.
  ReadEnvStr $R2 ProgramData
  CreateDirectory "$R2\${SERVICE}"
  nsExec::Exec '"$SYSDIR\icacls.exe" "$R2\${SERVICE}" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(RX)'
  Pop $R0

  ; Instalación masiva: /PASSWORD=clave deja la contraseña de acceso sin supervisión para que el núcleo la aplique
  ; al arrancar (y borre el archivo). La carpeta solo la leen SYSTEM y administradores.
  ${GetOptions} $CMDLINE "/PASSWORD=" $R3
  ${ifNot} ${Errors}
  ${andIf} $R3 != ""
    FileOpen $R4 "$R2\${SERVICE}\clave-inicial.txt" w
    FileWrite $R4 $R3
    FileClose $R4
  ${endIf}

  ; Servicio: arranque automático, se reinicia solo si falla.
  nsExec::Exec '"$SYSDIR\sc.exe" delete ${SERVICE}'
  Pop $R0
  nsExec::Exec '"$SYSDIR\sc.exe" create ${SERVICE} binPath= "\"${SERVICE_EXE}\" \"$INSTDIR\${APP_EXECUTABLE_FILENAME}\"" start= auto DisplayName= "${PRODUCT_NAME}"'
  Pop $R0
  nsExec::Exec '"$SYSDIR\sc.exe" description ${SERVICE} "Acceso remoto de ${PRODUCT_NAME}: mantiene el programa en marcha para recibir conexiones."'
  Pop $R0
  nsExec::Exec '"$SYSDIR\sc.exe" failure ${SERVICE} reset= 86400 actions= restart/5000/restart/10000/restart/30000'
  Pop $R0
  ; También en modo seguro con red, para poder reiniciar en él desde una sesión y seguir conectado.
  WriteRegStr HKLM "SYSTEM\CurrentControlSet\Control\SafeBoot\Network\${SERVICE}" "" "Service"

  ; Firewall, solo para este programa y en cualquier tipo de red (muchas conexiones de casa y de oficina están
  ; marcadas como "públicas"). Como servicio, Windows no pregunta nunca: sin estas reglas bloquea en silencio.
  ;  - UDP en cualquier puerto: la conexión por internet (HyperDHT) usa un puerto al azar para abrirse paso por los
  ;    routers, y el otro equipo tiene que poder llegar a él. Incluye el descubrimiento en la red local (47601).
  ;  - TCP 47600: conexión directa en la red local.
  ; Todo lo que entra se autentica y va cifrado; estas reglas no abren nada a otros programas.
  nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${PRODUCT_NAME}"'
  Pop $R0
  nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="${PRODUCT_NAME}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP localport=47600 profile=any'
  Pop $R0
  nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="${PRODUCT_NAME}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=UDP profile=any'
  Pop $R0

  nsExec::Exec '"$SYSDIR\sc.exe" start ${SERVICE}'
  Pop $R0
!macroend

!macro customUnInstall
  !insertmacro stopService
  nsExec::Exec '"$SYSDIR\sc.exe" delete ${SERVICE}'
  Pop $R0
  ${ifNot} ${isUpdated}
    DeleteRegKey HKLM "SYSTEM\CurrentControlSet\Control\SafeBoot\Network\${SERVICE}"
    nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${PRODUCT_NAME}"'
    Pop $R0
    ; La configuración del núcleo (ID del equipo, contraseña) se conserva por si se vuelve a instalar.
    ReadEnvStr $R2 ProgramData
    RMDir /r "$R2\${SERVICE}\sesiones"
  ${endIf}
!macroend
