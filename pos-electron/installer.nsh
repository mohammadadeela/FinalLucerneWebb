; An update may be installed while the till is open. The installer asks, then closes it the way its own X does (that takes
; it a few seconds: whoever has to be signed out is), and ends it only if it stays. The builder's own way of doing this
; never finds the open till, and stops with "cannot be closed".
!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${if} $R0 == 0
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "$(appRunning)" /SD IDOK IDOK closeTill
    ${nsProcess::Unload}
    Quit
    closeTill:
    nsExec::Exec `"$SYSDIR\taskkill.exe" /im "${APP_EXECUTABLE_FILENAME}"`
    Pop $R0
    StrCpy $R1 0
    waitForTill:
      Sleep 500
      IntOp $R1 $R1 + 1
      ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
      ${if} $R0 == 0
        ${if} $R1 == 14
          nsExec::Exec `"$SYSDIR\taskkill.exe" /f /im "${APP_EXECUTABLE_FILENAME}"`
          Pop $R0
        ${endIf}
        IntCmp $R1 40 tillStays waitForTill tillStays
        tillStays:
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY closeTill
        ${nsProcess::Unload}
        Quit
      ${endIf}
    ; Windows lets go of its files a moment after it is gone.
    Sleep 700
  ${endIf}
  ; (What it looks with goes with the installer's other temporary files.)
  ${nsProcess::Unload}
!macroend
