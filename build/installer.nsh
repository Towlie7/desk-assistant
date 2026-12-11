; Project Makise: extra installer pages and options (included by electron-builder, see build.nsis.include).

; A welcome page, so the sidebar art shows from the start.
!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Finish page with two choices: start her now, and put a shortcut on the desktop.
; Updates install silently and never show this page, so an update leaves your shortcut as it is.
!macro customFinishPage
  Function StartApp
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd

  Function CreateDesktopLink
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Start Project Makise now"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Create a desktop shortcut"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "CreateDesktopLink"
  !insertmacro MUI_PAGE_FINISH
!macroend

; Keeping the desktop shortcut across updates. The program used to be called Desk Assistant; when the program file's
; name changes, the old version's uninstaller removes its shortcuts during the update. So: note at start-up
; (before anything is removed) whether there was a desktop shortcut under either name, and afterwards make sure
; there is one under the current name (and none under the old one), including when an update installs silently.
!ifndef OLD_SHORTCUT
  !define OLD_SHORTCUT "Desk Assistant"
!endif
!ifndef BUILD_UNINSTALLER
  Var hadDesktopLink
!endif

!macro customInit
  StrCpy $hadDesktopLink "0"
  ${if} ${FileExists} "$DESKTOP\${OLD_SHORTCUT}.lnk"
  ${orIf} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
    StrCpy $hadDesktopLink "1"
  ${endIf}
!macroend

!macro customInstall
  ${if} ${FileExists} "$DESKTOP\${OLD_SHORTCUT}.lnk"
    WinShell::UninstShortcut "$DESKTOP\${OLD_SHORTCUT}.lnk"
    Delete "$DESKTOP\${OLD_SHORTCUT}.lnk"
  ${endIf}
  ${if} $hadDesktopLink == "1"
  ${andIfNot} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${endIf}
!macroend

; Uninstalling removes the desktop shortcut too (but not when an update replaces the old version).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    WinShell::UninstShortcut "$DESKTOP\${SHORTCUT_NAME}.lnk"
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  ${endIf}
!macroend
