import { manifestOption, writePackageManifest } from "./build/package-manifest"
import { renderWingetManifests } from "./build/winget-manifest"

const version = manifestOption("--version", "MAGNITUDE_RELEASE_VERSION")
const installerSha256 = manifestOption("--sha256", "MAGNITUDE_WINDOWS_INSTALLER_SHA256")
const arm64InstallerSha256 = manifestOption("--arm64-sha256", "MAGNITUDE_WINDOWS_ARM64_INSTALLER_SHA256")
const releaseDate = manifestOption("--date") ?? new Date().toISOString().slice(0, 10)
if (!version || !installerSha256) {
  console.error("Usage: bun run packages/release/scripts/generate-winget-manifest.ts --version <semver> --sha256 <64-hex> [--arm64-sha256 <64-hex>] [--date YYYY-MM-DD] [--out <dir>]")
  process.exit(1)
}
const directory = await writePackageManifest(
  manifestOption("--out") ?? "dist/winget",
  renderWingetManifests({ version, installerSha256, ...(arm64InstallerSha256 ? { arm64InstallerSha256 } : {}), releaseDate }),
)
console.log(`Wrote WinGet manifests to ${directory}`)
