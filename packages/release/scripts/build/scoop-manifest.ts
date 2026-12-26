import { Schema } from "effect"
import { SCOOP_MANIFEST_NAME, windowsPackageManagerArgument } from "../../src/package-manager"
import { windowsDesktopInstaller } from "../../src/targets"
import { ArtifactSha256, releaseArtifactUrl, ReleaseVersion, type PackageManifest } from "./package-manifest"

export const ScoopManifestInput = Schema.Struct({
  version: ReleaseVersion,
  x64Sha256: ArtifactSha256,
  arm64Sha256: Schema.optional(ArtifactSha256),
})

/**
 * The installer registers where it put the app, which need not be Scoop's directory. Removal runs
 * that registered uninstaller and waits for its self-copy to finish; an app already removed through
 * Windows Settings has no registration and nothing left to do.
 */
const uninstallScript = [
  "$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MagnitudeDesktop'",
  "$registration = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue",
  "if ($registration) {",
  "  $uninstaller = Join-Path $registration.InstallLocation 'Uninstall Magnitude.exe'",
  "  $process = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -PassThru",
  "  if ($process.ExitCode -ne 0) { throw \"Quit Magnitude from its tray menu, then retry (uninstaller exit code $($process.ExitCode)).\" }",
  "  $deadline = [DateTime]::UtcNow.AddSeconds(30)",
  "  while ((Test-Path -LiteralPath $key) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 200 }",
  "  if (Test-Path -LiteralPath $key) { throw 'Magnitude could not be removed. Quit it from its tray menu, then retry.' }",
  "}",
]

/**
 * Render the Scoop manifest that runs the signed Windows installers. The installer publishes the
 * `magnitude` command itself, so the manifest declares no shims. Each release renders its manifest,
 * so it carries no `checkver` or `autoupdate` that would compute versions and hashes a second way.
 */
export const renderScoopManifest = (raw: typeof ScoopManifestInput.Encoded): PackageManifest => {
  const input = Schema.decodeUnknownSync(ScoopManifestInput)(raw)
  const download = (host: "windows-x64-msvc" | "windows-arm64-msvc", sha256: string) => ({
    url: releaseArtifactUrl(input.version, windowsDesktopInstaller(host, input.version)),
    hash: sha256.toLowerCase(),
  })
  const manifest = {
    version: input.version,
    description: "Discover and run local AI models",
    homepage: "https://magnitude.dev",
    license: "Apache-2.0",
    architecture: {
      "64bit": download("windows-x64-msvc", input.x64Sha256),
      ...(input.arm64Sha256 === undefined ? {} : { arm64: download("windows-arm64-msvc", input.arm64Sha256) }),
    },
    installer: { args: ["/S", windowsPackageManagerArgument("scoop")] },
    uninstaller: { script: uninstallScript },
  }
  return { directory: "bucket", files: { [`${SCOOP_MANIFEST_NAME}.json`]: `${JSON.stringify(manifest, null, 4)}\n` } }
}
