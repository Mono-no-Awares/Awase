!macro NSIS_HOOK_POSTINSTALL
  ${If} ${Silent}
    Exec '"$INSTDIR\awase.exe" --restart'
  ${EndIf}
!macroend
