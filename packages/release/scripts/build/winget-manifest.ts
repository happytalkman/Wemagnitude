import { Schema } from "effect"
import { releaseTag } from "../../src/contracts"
import { WINGET_PACKAGE_ID, windowsPackageManagerArgument } from "../../src/package-manager"
import { windowsDesktopInstaller } from "../../src/targets"
import { ArtifactSha256, releaseArtifactUrl, ReleaseVersion, RELEASE_REPOSITORY, type PackageManifest } from "./package-manifest"

export const WINGET_PUBLISHER = "Magnitude AI Inc." as const
export const WINGET_MANIFEST_VERSION = "1.6.0" as const

export const WingetManifestInput = Schema.Struct({
  version: ReleaseVersion,
  installerSha256: ArtifactSha256,
  arm64InstallerSha256: Schema.optional(ArtifactSha256),
  releaseDate: Schema.String.pipe(Schema.pattern(/^\d{4}-\d{2}-\d{2}$/)),
  publisher: Schema.optionalWith(Schema.NonEmptyString, { default: () => WINGET_PUBLISHER }),
})

export type WingetManifestInputEncoded = typeof WingetManifestInput.Encoded

const yamlString = (value: string): string =>
  /[:#[\]{}&*!|>'"%@`]/.test(value) ? JSON.stringify(value) : value

/** Render the official three-file Microsoft `winget-pkgs` 1.6.0 manifest set for a release. */
export const renderWingetManifests = (raw: WingetManifestInputEncoded): PackageManifest => {
  const input = Schema.decodeUnknownSync(WingetManifestInput)(raw)
  const installerUrl = releaseArtifactUrl(input.version, windowsDesktopInstaller("windows-x64-msvc", input.version))
  const arm64InstallerUrl = releaseArtifactUrl(input.version, windowsDesktopInstaller("windows-arm64-msvc", input.version))
  const releaseNotesUrl = `https://github.com/${RELEASE_REPOSITORY}/releases/tag/${encodeURIComponent(releaseTag(input.version))}`
  const sha256 = input.installerSha256.toUpperCase()
  const arm64Sha256 = input.arm64InstallerSha256?.toUpperCase()
  const directory = `manifests/m/MagnitudeAI/Magnitude/${input.version}`

  const versionYaml = [
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.${WINGET_MANIFEST_VERSION}.schema.json`,
    `PackageIdentifier: ${WINGET_PACKAGE_ID}`,
    `PackageVersion: ${input.version}`,
    "DefaultLocale: en-US",
    "ManifestType: version",
    `ManifestVersion: ${WINGET_MANIFEST_VERSION}`,
    "",
  ].join("\n")

  const installerYaml = [
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.${WINGET_MANIFEST_VERSION}.schema.json`,
    `PackageIdentifier: ${WINGET_PACKAGE_ID}`,
    `PackageVersion: ${input.version}`,
    "Platform:",
    "- Windows.Desktop",
    "MinimumOSVersion: 10.0.17763.0",
    "InstallerType: nullsoft",
    "Scope: user",
    "InstallModes:",
    "- interactive",
    "- silent",
    "InstallerSwitches:",
    "  Silent: /S",
    "  SilentWithProgress: /S",
    `  Custom: ${windowsPackageManagerArgument("winget")}`,
    "UpgradeBehavior: install",
    // winget finds the installed app by this field when it is given a manifest; it does not read the one in AppsAndFeaturesEntries.
    "ProductCode: MagnitudeDesktop",
    "Commands:",
    "- magnitude",
    `ReleaseDate: ${input.releaseDate}`,
    "AppsAndFeaturesEntries:",
    "- DisplayName: Magnitude",
    `  Publisher: ${yamlString(input.publisher)}`,
    `  DisplayVersion: ${input.version}`,
    "Installers:",
    "- Architecture: x64",
    `  InstallerUrl: ${installerUrl}`,
    `  InstallerSha256: ${sha256}`,
    ...(arm64Sha256 === undefined
      ? []
      : [
        "- Architecture: arm64",
        `  InstallerUrl: ${arm64InstallerUrl}`,
        `  InstallerSha256: ${arm64Sha256}`,
      ]),
    "ManifestType: installer",
    `ManifestVersion: ${WINGET_MANIFEST_VERSION}`,
    "",
  ].join("\n")

  const localeYaml = [
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.${WINGET_MANIFEST_VERSION}.schema.json`,
    `PackageIdentifier: ${WINGET_PACKAGE_ID}`,
    `PackageVersion: ${input.version}`,
    "PackageLocale: en-US",
    `Publisher: ${yamlString(input.publisher)}`,
    "PublisherUrl: https://magnitude.dev",
    `PublisherSupportUrl: https://github.com/${RELEASE_REPOSITORY}/issues`,
    "PackageName: Magnitude",
    "PackageUrl: https://magnitude.dev",
    "License: Apache-2.0",
    `LicenseUrl: https://github.com/${RELEASE_REPOSITORY}/blob/main/LICENSE`,
    `Copyright: Copyright (c) ${input.publisher}`,
    "ShortDescription: Discover and run local AI models with native GPU acceleration and agent harness integration.",
    "Moniker: magnitude",
    "Tags:",
    "- ai",
    "- llm",
    "- local-ai",
    "- inference",
    "- cli",
    `ReleaseNotesUrl: ${releaseNotesUrl}`,
    "ManifestType: defaultLocale",
    `ManifestVersion: ${WINGET_MANIFEST_VERSION}`,
    "",
  ].join("\n")

  return {
    directory,
    files: {
      [`${WINGET_PACKAGE_ID}.yaml`]: versionYaml,
      [`${WINGET_PACKAGE_ID}.installer.yaml`]: installerYaml,
      [`${WINGET_PACKAGE_ID}.locale.en-US.yaml`]: localeYaml,
    },
  }
}
