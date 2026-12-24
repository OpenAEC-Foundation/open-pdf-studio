; ============================================================
; Check of the installer's own file name
;
; Copies of the installer have been offered under other names (#1418). The
; signature shows who built a file, not who hands it out, so the installer
; says which program it installs when its name no longer does.
;
; The name counts as ours when it holds "open", "pdf" and "studio" in that
; order, with at most one character between the words. That covers the release
; files, browser copies such as "... (1).exe", the updater ("Open PDF
; Studio-<version>-installer.exe") and winget ("OpenAEC.OpenPDFStudio...").
;
; scripts/installer-filename.test.mjs compiles and runs these functions.
; ============================================================

!include "LogicLib.nsh"

!define OPDS_DOWNLOAD_URL "github.com/OpenAEC-Foundation/open-pdf-studio/releases"

; In: a file name on the stack. Out: 1 when it carries the product name, else 0.
; LogicLib's == ignores case.
Function OpdsNameIsOurs
  Exch $0 ; file name
  Push $1 ; start of the word "open"
  Push $2 ; position after the last word found
  Push $3 ; part of the name
  Push $4 ; result
  StrCpy $4 0
  StrCpy $1 0
  ${Do}
    StrCpy $3 $0 4 $1
    ${If} $3 == ""
      ${ExitDo}
    ${EndIf}
    ${If} $3 == "open"
      IntOp $2 $1 + 4
      StrCpy $3 $0 3 $2
      ${If} $3 != "pdf"
        IntOp $2 $2 + 1
        StrCpy $3 $0 3 $2
      ${EndIf}
      ${If} $3 == "pdf"
        IntOp $2 $2 + 3
        StrCpy $3 $0 6 $2
        ${If} $3 != "studio"
          IntOp $2 $2 + 1
          StrCpy $3 $0 6 $2
        ${EndIf}
        ${If} $3 == "studio"
          StrCpy $4 1
          ${ExitDo}
        ${EndIf}
      ${EndIf}
    ${EndIf}
    IntOp $1 $1 + 1
  ${Loop}
  StrCpy $0 $4
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

; Asks to go on when the file was renamed; No is the default and stops before
; anything is installed. Never in a silent, passive or update run: nobody may
; be there to answer.
Function OpdsCheckFileName
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    Return
  ${EndIf}
  Push $0
  Push $EXEFILE
  Call OpdsNameIsOurs
  Pop $0
  ${If} $0 = 0
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$(opdsRenamed)" /SD IDYES IDYES go_on
    SetErrorLevel 1 ; cancelled by the user
    Quit
    go_on:
  ${EndIf}
  Pop $0
FunctionEnd
