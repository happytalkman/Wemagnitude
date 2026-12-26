param([Parameter(Mandatory=$true)][string]$Root)
# Setup records the package manager that runs it, and the app reads that record from the real registry.
$ErrorActionPreference = 'Stop'
$installation = Join-Path $env:LOCALAPPDATA 'Programs\Magnitude'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MagnitudeDesktop'
if ((Test-Path $installation) -or (Test-Path $registration)) { throw 'Update owner test requires an unused installation' }
$old = Join-Path $Root '1.2.3\magnitude-desktop-windows-x64-1.2.3.exe'
$next = Join-Path $Root '1.2.4\magnitude-desktop-windows-x64-1.2.4.exe'
function Invoke-Setup([string]$Path, [string[]]$Arguments) {
  $process = Start-Process -FilePath $Path -ArgumentList $Arguments -PassThru
  if (!$process.WaitForExit(60000)) { Stop-Process -Id $process.Id -Force; throw "Setup timed out: $Arguments" }
  if ($process.ExitCode -ne 0) { throw "Setup returned $($process.ExitCode): $Arguments" }
}
function Assert-Owner([string]$Version, [string]$Recorded, [string]$Owner) {
  $values = Get-ItemProperty $registration -ErrorAction SilentlyContinue
  if ([string]$values.DisplayVersion -cne $Version) { throw "Registered version is '$($values.DisplayVersion)', expected '$Version'" }
  if ([string]$values.PackageManager -cne $Recorded) { throw "Recorded package manager is '$($values.PackageManager)', expected '$Recorded'" }
  $read = (& bun (Join-Path $PSScriptRoot 'read-windows-update-owner.ts') | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $read -cne $Owner) { throw "The app read update owner '$read', expected '$Owner'" }
}
Assert-Owner '' '' 'unknown'
Invoke-Setup $old @('/S', '/PACKAGEMANAGER=scoop')
Assert-Owner '1.2.3' 'scoop' 'scoop'
Invoke-Setup $next @('/S', '/PACKAGEMANAGER=winget')
Assert-Owner '1.2.4' 'winget' 'winget'
Invoke-Setup $next @('/S')
Assert-Owner '1.2.4' '' 'app'
Invoke-Setup $next @('/S', '/PACKAGEMANAGER=other')
Assert-Owner '1.2.4' 'other' 'unknown'
# Unattended removal runs the command setup registered, as winget does.
$quiet = [string](Get-ItemProperty $registration).QuietUninstallString
if ($quiet -cne "`"$installation\Uninstall Magnitude.exe`" /S") { throw "Registered unattended removal is '$quiet'" }
Invoke-Setup (Join-Path $installation 'Uninstall Magnitude.exe') @('/S')
$deadline = (Get-Date).AddSeconds(30)
while (((Test-Path $installation) -or (Test-Path $registration)) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 100 }
if ((Test-Path $installation) -or (Test-Path $registration)) { throw 'Uninstaller did not finish' }
Assert-Owner '' '' 'unknown'
Write-Output 'PASS setup records its package manager and the app reads it'
$global:LASTEXITCODE = 0
