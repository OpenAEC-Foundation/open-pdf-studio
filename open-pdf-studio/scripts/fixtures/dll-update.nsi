; Disposable regression installer: no registry, app shutdown or system files.
Unicode true
Name "Open PDF Studio DLL update regression"
OutFile "${OUTPUT}"
RequestExecutionLevel user
SilentInstall silent
InstallDir "$TEMP\opds-dll-test-unused"
!include "${HOOKS}"
Section
  SetOutPath $INSTDIR
  !ifndef OMIT_PREINSTALL
    !insertmacro NSIS_HOOK_PREINSTALL
  !endif
  ; Test-only: report a failed write instead of showing Abort/Retry/Ignore.
  SetOverwrite try
  ClearErrors
  File /oname=pdfium.dll "${PAYLOAD}"
  IfErrors failed
  File /oname=open-pdf-thumbnails.dll "${PAYLOAD}"
  IfErrors failed
  SetErrorLevel 0
  Quit
failed:
  SetErrorLevel 23
SectionEnd
