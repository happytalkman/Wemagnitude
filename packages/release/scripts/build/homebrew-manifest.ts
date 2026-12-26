import { Schema } from "effect"
import { HOMEBREW_CASK_NAME } from "../../src/package-manager"
import { desktopInstaller, MACOS_DEPLOYMENT_TARGET } from "../../src/targets"
import { ArtifactSha256, releaseArtifactUrl, ReleaseVersion, RELEASE_REPOSITORY, type PackageManifest } from "./package-manifest"

/** Homebrew names macOS releases; a new deployment target does not compile until it is named here. */
const homebrewMacosName = { "15.0": "sequoia" } as const satisfies Record<typeof MACOS_DEPLOYMENT_TARGET, string>

export const HomebrewCaskInput = Schema.Struct({
  version: ReleaseVersion,
  arm64Sha256: ArtifactSha256,
  x64Sha256: ArtifactSha256,
})

/**
 * Render the cask that installs the signed release DMGs. The app finds itself in the Caskroom and
 * leaves updates to Homebrew, so the cask declares no `auto_updates`. Models and settings in
 * `~/.magnitude` are user data and are never listed for removal.
 */
export const renderHomebrewCask = (raw: typeof HomebrewCaskInput.Encoded): PackageManifest => {
  const input = Schema.decodeUnknownSync(HomebrewCaskInput)(raw)
  const architecture = (block: "on_arm" | "on_intel", host: "darwin-arm64" | "darwin-x64", sha256: string) => [
    `  ${block} do`,
    `    sha256 "${sha256.toLowerCase()}"`,
    "",
    `    url "${releaseArtifactUrl(input.version, desktopInstaller(host))}",`,
    `        verified: "github.com/${RELEASE_REPOSITORY}/"`,
    "  end",
  ]
  const cask = [
    `cask "${HOMEBREW_CASK_NAME}" do`,
    `  version "${input.version}"`,
    "",
    ...architecture("on_arm", "darwin-arm64", input.arm64Sha256),
    ...architecture("on_intel", "darwin-x64", input.x64Sha256),
    "",
    "  name \"Magnitude\"",
    "  desc \"Discover and run local AI models\"",
    "  homepage \"https://magnitude.dev/\"",
    "",
    `  depends_on macos: :${homebrewMacosName[MACOS_DEPLOYMENT_TARGET]}`,
    "",
    "  app \"Magnitude.app\"",
    "  binary \"#{appdir}/Magnitude.app/Contents/Resources/magnitude\"",
    "",
    "  uninstall quit: \"dev.magnitude.desktop\"",
    "",
    "  zap trash: [",
    "    \"~/Library/Preferences/dev.magnitude.desktop.plist\",",
    "    \"~/Library/Saved Application State/dev.magnitude.desktop.savedState\",",
    "  ]",
    "end",
    "",
  ].join("\n")
  return { directory: "Casks", files: { [`${HOMEBREW_CASK_NAME}.rb`]: cask } }
}
