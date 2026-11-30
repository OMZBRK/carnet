' Carnet : démarre le serveur en arrière-plan (sans fenêtre) puis ouvre l'application.
' Argument --background : démarre seulement le serveur (utilisé au démarrage de Windows).
Option Explicit

Const URL = "http://127.0.0.1:4317"
Dim sh, fso, appDir
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))

Function ServerUp()
  On Error Resume Next
  Dim http
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.Open "GET", URL & "/favicon.svg", False
  http.Send
  ServerUp = (Err.Number = 0 And http.Status = 200)
  On Error GoTo 0
End Function

Function FindBrowser()
  Dim candidates, p, i
  candidates = Array( _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%\BraveSoftware\Brave-Browser\Application\brave.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles%\Google\Chrome\Application\chrome.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"), _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"))
  FindBrowser = ""
  For i = 0 To UBound(candidates)
    p = candidates(i)
    If fso.FileExists(p) Then
      FindBrowser = p
      Exit Function
    End If
  Next
End Function

sh.CurrentDirectory = appDir
If ServerUp() Then
  ' Déjà lancé : node vérifie la version et redémarre le serveur s'il est resté sur un ancien code.
  sh.Run "cmd /c node server.js > """ & appDir & "\data\launch.log"" 2>&1", 0, True
Else
  sh.Run "cmd /c node server.js > """ & appDir & "\data\server.log"" 2>&1", 0, False
  Dim waited
  waited = 0
  Do While Not ServerUp() And waited < 15000
    WScript.Sleep 300
    waited = waited + 300
  Loop
End If

Dim background
background = False
If WScript.Arguments.Count > 0 Then background = (WScript.Arguments(0) = "--background")

If Not background Then
  Dim browser
  browser = FindBrowser()
  If browser <> "" Then
    sh.Run """" & browser & """ --app=" & URL, 1, False
  Else
    sh.Run URL, 1, False
  End If
End If
