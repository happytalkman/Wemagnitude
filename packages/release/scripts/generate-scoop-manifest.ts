import { manifestOption, writePackageManifest } from "./build/package-manifest"
import { renderScoopManifest } from "./build/scoop-manifest"

const version = manifestOption("--version", "MAGNITUDE_RELEASE_VERSION")
const x64Sha256 = manifestOption("--x64-sha256", "MAGNITUDE_WINDOWS_INSTALLER_SHA256")
const arm64Sha256 = manifestOption("--arm64-sha256", "MAGNITUDE_WINDOWS_ARM64_INSTALLER_SHA256")
if (!version || !x64Sha256) {
  console.error("Usage: bun run packages/release/scripts/generate-scoop-manifest.ts --version <semver> --x64-sha256 <64-hex> [--arm64-sha256 <64-hex>] [--out <dir>]")
  process.exit(1)
}
const directory = await writePackageManifest(
  manifestOption("--out") ?? "dist/scoop",
  renderScoopManifest({ version, x64Sha256, ...(arm64Sha256 ? { arm64Sha256 } : {}) }),
)
console.log(`Wrote Scoop manifest to ${directory}`)
