# Installe Carnet comme une application Windows :
#  - raccourci « Carnet » sur le Bureau et dans le menu Démarrer (ouvre l'application dans sa propre fenêtre)
#  - démarrage discret du serveur à l'ouverture de session (sans fenêtre noire)
# Désinstallation : powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Uninstall
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$appDir   = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $PSScriptRoot 'launch.vbs'
$icon     = Join-Path $appDir 'public\icons\carnet.ico'
$wscript  = Join-Path $env:WINDIR 'System32\wscript.exe'

$targets = @{
  Desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Carnet.lnk'
  Menu    = Join-Path ([Environment]::GetFolderPath('Programs')) 'Carnet.lnk'
  Startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Carnet (serveur).lnk'
}

if ($Uninstall) {
  foreach ($p in $targets.Values) { if (Test-Path $p) { Remove-Item $p -Force; Write-Host "Supprimé : $p" } }
  Write-Host "`nCarnet est désinstallé (tes données dans le dossier data sont conservées)."
  exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance l'installation." -ForegroundColor Red
  exit 1
}

New-Item -ItemType Directory -Force (Join-Path $appDir 'data') | Out-Null
$shell = New-Object -ComObject WScript.Shell

function New-Shortcut($path, $arguments, $description) {
  $s = $shell.CreateShortcut($path)
  $s.TargetPath = $wscript
  $s.Arguments = "`"$launcher`" $arguments".Trim()
  $s.WorkingDirectory = $appDir
  $s.IconLocation = $icon
  $s.Description = $description
  $s.Save()
  Write-Host "Créé : $path"
}

New-Shortcut $targets.Desktop '' 'Ouvrir Carnet'
New-Shortcut $targets.Menu '' 'Ouvrir Carnet'
New-Shortcut $targets.Startup '--background' 'Démarre le serveur Carnet en arrière-plan'

Write-Host "`nCarnet est installé. Ouvre-le avec l'icône « Carnet » du Bureau ou du menu Démarrer."
Write-Host "Le serveur démarrera désormais tout seul, sans fenêtre, à chaque ouverture de session."
