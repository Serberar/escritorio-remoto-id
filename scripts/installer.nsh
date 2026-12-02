; Se instala por usuario, sin administrador. Todo programa externo se llama con ruta completa: sin ella,
; Windows ejecutaria antes un archivo con ese nombre colocado junto al instalador.
!include "nsProcess.nsh"

; Sustituye la comprobacion de electron-builder, que llama a taskkill y tasklist sin ruta.
!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${if} $R0 == 0
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
    Quit
    nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $R0
    Sleep 1500
  ${endIf}
!macroend
