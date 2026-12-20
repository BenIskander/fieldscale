!macro customInstall
  ReadRegStr $R8 HKCR ".fieldscale" ""
  StrCmp $R8 "Fieldscale.Project" registerProject
  StrCmp $R8 "" 0 doneProject
  ReadRegStr $R8 HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.fieldscale\UserChoice" "ProgId"
  StrCmp $R8 "" 0 doneProject
  IfSilent silentProject
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Open unassigned .fieldscale projects with Fieldscale?" IDYES registerProject IDNO doneProject
  silentProject:
  ClearErrors
  ${GetParameters} $R8
  ${GetOptions} $R8 "/Associate" $R9
  IfErrors doneProject
  registerProject:
  WriteRegStr HKCU "Software\Classes\Fieldscale.Project" "" "Fieldscale project"
  WriteRegStr HKCU "Software\Classes\Fieldscale.Project\shell\open\command" "" '"$INSTDIR\Fieldscale.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\.fieldscale" "" "Fieldscale.Project"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  doneProject:
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ReadRegStr $R8 HKCU "Software\Classes\Fieldscale.Project\shell\open\command" ""
    StrCmp $R8 '"$INSTDIR\Fieldscale.exe" "%1"' 0 leaveHandler
    ReadRegStr $R8 HKCU "Software\Classes\.fieldscale" ""
    StrCmp $R8 "Fieldscale.Project" 0 leaveExtension
    DeleteRegValue HKCU "Software\Classes\.fieldscale" ""
    DeleteRegKey /ifempty HKCU "Software\Classes\.fieldscale"
    leaveExtension:
    DeleteRegValue HKCU "Software\Classes\Fieldscale.Project\shell\open\command" ""
    DeleteRegKey /ifempty HKCU "Software\Classes\Fieldscale.Project\shell\open\command"
    DeleteRegKey /ifempty HKCU "Software\Classes\Fieldscale.Project\shell\open"
    DeleteRegKey /ifempty HKCU "Software\Classes\Fieldscale.Project\shell"
    DeleteRegValue HKCU "Software\Classes\Fieldscale.Project" ""
    DeleteRegKey /ifempty HKCU "Software\Classes\Fieldscale.Project"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    leaveHandler:
  ${endIf}
!macroend
