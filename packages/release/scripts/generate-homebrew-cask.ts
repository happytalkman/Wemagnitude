import { renderHomebrewCask } from "./build/homebrew-manifest"
import { manifestOption, writePackageManifest } from "./build/package-manifest"

const version = manifestOption("--version", "MAGNITUDE_RELEASE_VERSION")
const arm64Sha256 = manifestOption("--arm64-sha256", "MAGNITUDE_MACOS_ARM64_DMG_SHA256")
const x64Sha256 = manifestOption("--x64-sha256", "MAGNITUDE_MACOS_X64_DMG_SHA256")
if (!version || !arm64Sha256 || !x64Sha256) {
  console.error("Usage: bun run packages/release/scripts/generate-homebrew-cask.ts --version <semver> --arm64-sha256 <64-hex> --x64-sha256 <64-hex> [--out <dir>]")
  process.exit(1)
}
const directory = await writePackageManifest(manifestOption("--out") ?? "dist/homebrew", renderHomebrewCask({ version, arm64Sha256, x64Sha256 }))
console.log(`Wrote Homebrew cask to ${directory}`)
