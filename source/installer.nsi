Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "LogicLib.nsh"
Name "Cloudframe"
OutFile "..\dist\Cloudframe-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Cloudframe"
InstallDirRegKey HKCU "Software\Cloudframe" "InstallDir"
SetCompressor /SOLID lzma
Icon "src-tauri\icon.ico"
UninstallIcon "src-tauri\icon.ico"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Cloudframe"
VIAddVersionKey "FileDescription" "Cloudframe Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Cloudframe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Cloudframe"
!define EXT "Software\Classes\.cloudframe"
!define CLASS "Software\Classes\Cloudframe.Project"
!define MUI_ABORTWARNING
!define MUI_ICON "src-tauri\icon.ico"
!define MUI_UNICON "src-tauri\icon.ico"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Cloudframe.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Section "Cloudframe"
  SetShellVarContext current
  ReadRegStr $1 HKCU "Software\Cloudframe" "InstallDir"
  ${If} $1 != ""
  ${AndIf} $1 != $INSTDIR
    MessageBox MB_OK|MB_ICONSTOP "更换安装位置前，请先卸载旧版 Cloudframe。工程会保留。" /SD IDOK
    Abort
  ${EndIf}
  ${If} $1 == ""
  ${AndIf} ${FileExists} "$INSTDIR\*.*"
    MessageBox MB_OK|MB_ICONSTOP "请为 Cloudframe 选择空目录。" /SD IDOK
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  File "src-tauri\target\release\Cloudframe.exe"
  File "..\API.md"
  File "..\cloudframe.mjs"
  File "..\demo.mjs"
  SetOutPath "$INSTDIR\media"
  !include "src-tauri\target\media-install.nsh"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Cloudframe" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Cloudframe"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Cloudframe.exe"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ReadRegStr $0 HKCU "${EXT}" ""
  ${If} $0 == ""
    WriteRegStr HKCU "${EXT}" "" "Cloudframe.Project"
  ${EndIf}
  WriteRegStr HKCU "${EXT}\OpenWithProgids" "Cloudframe.Project" ""
  WriteRegStr HKCU "${CLASS}" "" "Cloudframe 工程"
  WriteRegStr HKCU "${CLASS}\DefaultIcon" "" "$INSTDIR\Cloudframe.exe,0"
  WriteRegStr HKCU "${CLASS}\shell\open\command" "" '"$INSTDIR\Cloudframe.exe" "%1"'
  CreateShortcut "$DESKTOP\Cloudframe.lnk" "$INSTDIR\Cloudframe.exe"
  CreateShortcut "$SMPROGRAMS\Cloudframe.lnk" "$INSTDIR\Cloudframe.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  ReadRegStr $1 HKCU "Software\Cloudframe" "InstallDir"
  ${If} $1 != $INSTDIR
    Abort
  ${EndIf}
  ClearErrors
  Delete "$INSTDIR\Cloudframe.exe"
  IfErrors 0 +3
    MessageBox MB_OK|MB_ICONSTOP "请先退出 Cloudframe。" /SD IDOK
    Abort
  Delete "$DESKTOP\Cloudframe.lnk"
  Delete "$SMPROGRAMS\Cloudframe.lnk"
  Delete "$INSTDIR\API.md"
  Delete "$INSTDIR\cloudframe.mjs"
  Delete "$INSTDIR\demo.mjs"
  !include "src-tauri\target\media-uninstall.nsh"
  RMDir "$INSTDIR\media"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  ReadRegStr $0 HKCU "${EXT}" ""
  ${If} $0 == "Cloudframe.Project"
    DeleteRegValue HKCU "${EXT}" ""
  ${EndIf}
  DeleteRegValue HKCU "${EXT}\OpenWithProgids" "Cloudframe.Project"
  DeleteRegKey /ifempty HKCU "${EXT}\OpenWithProgids"
  DeleteRegKey /ifempty HKCU "${EXT}"
  DeleteRegKey HKCU "${CLASS}"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegValue HKCU "Software\Cloudframe" "InstallDir"
  DeleteRegKey /ifempty HKCU "Software\Cloudframe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
