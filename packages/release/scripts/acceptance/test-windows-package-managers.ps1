param([Parameter(Mandatory=$true)][string]$Root, [Parameter(Mandatory=$true)][string[]]$Managers)
# Installs, upgrades and removes the fixture installers through the named package managers with the generated manifests.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$release = Split-Path -Parent $PSScriptRoot
$installation = Join-Path $env:LOCALAPPDATA 'Programs\Magnitude'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MagnitudeDesktop'
$port = 18231
$downloads = 'https://github.com/magnitudedev/magnitude/releases/download/%40magnitudedev/cli%40'
function Invoke-Checked([scriptblock]$Command, [string]$Failure) {
  $global:LASTEXITCODE = 0
  & $Command | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "$Failure (exit $LASTEXITCODE)" }
}
function Write-Manifest([string]$Kind, [string]$Version) {
  # The published manifest with only its download host replaced by this machine.
  $hash = (Get-FileHash (Join-Path $Root "$Version\magnitude-desktop-windows-x64-$Version.exe") -Algorithm SHA256).Hash
  $out = Join-Path $Root "$Kind-$Version"
  $flag = if ($Kind -eq 'scoop') { '--x64-sha256' } else { '--sha256' }
  Invoke-Checked { bun (Join-Path $release "generate-$Kind-manifest.ts") --version $Version $flag $hash --out $out } "$Kind manifest generation failed"
  foreach ($file in Get-ChildItem $out -Recurse -File) {
    $text = [IO.File]::ReadAllText($file.FullName)
    [IO.File]::WriteAllText($file.FullName, $text.Replace("$downloads$Version/", "http://127.0.0.1:$port/$Version/"))
  }
  return $out
}
function Assert-Installed([string]$Version, [string]$Owner) {
  $values = Get-ItemProperty $registration -ErrorAction SilentlyContinue
  if ([string]$values.DisplayVersion -cne $Version) { throw "$Owner left version '$($values.DisplayVersion)', expected '$Version'" }
  $read = (& bun (Join-Path $PSScriptRoot 'read-windows-update-owner.ts') | Out-String).Trim()
  if ($read -cne $Owner) { throw "The app read update owner '$read', expected '$Owner'" }
  Write-Output "PASS $Owner $Version"
}
function Assert-Removed([string]$Owner) {
  $deadline = (Get-Date).AddSeconds(30)
  while (((Test-Path $installation) -or (Test-Path $registration)) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 100 }
  if ((Test-Path $installation) -or (Test-Path $registration)) { throw "$Owner did not remove the app" }
  Write-Output "PASS $Owner removal"
}
$server = Start-Process bun -PassThru -NoNewWindow -ArgumentList @('-e', "`"Bun.serve({hostname:'127.0.0.1',port:$port,fetch:r=>new Response(Bun.file(process.env.FIXTURE_ROOT+new URL(r.url).pathname))})`"") -Environment @{ FIXTURE_ROOT = $Root }
try {
  if ($Managers -contains 'scoop') {
    $scoopOld = Write-Manifest scoop 1.2.3
    $scoopNext = Write-Manifest scoop 1.2.4
    $bucket = Join-Path $Root 'scoop-bucket'
    New-Item -ItemType Directory (Join-Path $bucket 'bucket') | Out-Null
    function Publish-Bucket([string]$From) {
      Copy-Item (Join-Path $From 'bucket\magnitude.json') (Join-Path $bucket 'bucket\magnitude.json') -Force
      Invoke-Checked { git -C $bucket add . } 'Bucket update failed'
      Invoke-Checked { git -C $bucket -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m $From } 'Bucket commit failed'
    }
    Invoke-Checked { git init -q $bucket } 'Bucket creation failed'
    Publish-Bucket $scoopOld
    Invoke-Checked { scoop bucket add fixture ([Uri]$bucket).AbsoluteUri } 'Scoop refused the bucket'
    Invoke-Checked { scoop install fixture/magnitude } 'Scoop install failed'
    Assert-Installed '1.2.3' 'scoop'
    Publish-Bucket $scoopNext
    Invoke-Checked { scoop update } 'Scoop refresh failed'
    Invoke-Checked { scoop update magnitude } 'Scoop upgrade failed'
    Assert-Installed '1.2.4' 'scoop'
    Invoke-Checked { scoop uninstall magnitude } 'Scoop uninstall failed'
    Assert-Removed 'scoop'
  }
  if ($Managers -contains 'winget') {
    $wingetOld = Join-Path (Write-Manifest winget 1.2.3) 'manifests\m\MagnitudeAI\Magnitude\1.2.3'
    $wingetNext = Join-Path (Write-Manifest winget 1.2.4) 'manifests\m\MagnitudeAI\Magnitude\1.2.4'
    Invoke-Checked { winget settings --enable LocalManifestFiles } 'winget local manifests could not be enabled'
    $accept = @('--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity')
    Invoke-Checked { winget validate --manifest $wingetOld } 'winget rejected the manifest'
    Invoke-Checked { winget install --manifest $wingetOld @accept } 'winget install failed'
    Assert-Installed '1.2.3' 'winget'
    Invoke-Checked { winget upgrade --manifest $wingetNext @accept } 'winget upgrade failed'
    Assert-Installed '1.2.4' 'winget'
    Invoke-Checked { winget uninstall --manifest $wingetNext --silent --accept-source-agreements --disable-interactivity } 'winget uninstall failed'
    Assert-Removed 'winget'
  }
} finally { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
$global:LASTEXITCODE = 0
