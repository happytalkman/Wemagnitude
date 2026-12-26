import { Schema } from "effect"
import { mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { valid as validSemver } from "semver"
import { releaseUrl } from "../../src/acquisition"

/** What every package-manager channel shares: release identity, artifact location, and manifest output. */

export const RELEASE_REPOSITORY = "magnitudedev/magnitude" as const

export const ReleaseVersion = Schema.String.pipe(
  Schema.filter(value => validSemver(value) !== null && /^[0-9]/.test(value) && value.trim() === value, {
    message: () => "Expected a canonical semver version",
  }),
)
export const ArtifactSha256 = Schema.String.pipe(Schema.pattern(/^[0-9a-fA-F]{64}$/))

/** The public download of one signed release artifact. Channels never host or rebuild their own. */
export const releaseArtifactUrl = (version: string, filename: string): string =>
  releaseUrl(`https://github.com/${RELEASE_REPOSITORY}/releases/download`, version, filename)

export interface PackageManifest {
  readonly directory: string
  readonly files: Readonly<Record<string, string>>
}

/** A generator option: its command-line flag, else its release-environment variable. */
export const manifestOption = (flag: string, variable?: string): string | undefined => {
  const index = process.argv.indexOf(flag)
  return index === -1 ? (variable === undefined ? undefined : process.env[variable]) : process.argv[index + 1]
}

/** Write a rendered manifest below the requested output root and return its directory. */
export const writePackageManifest = async (outputRoot: string, manifest: PackageManifest): Promise<string> => {
  const directory = join(resolve(outputRoot), manifest.directory)
  await mkdir(directory, { recursive: true })
  for (const [name, content] of Object.entries(manifest.files)) await writeFile(join(directory, name), content, "utf8")
  return directory
}
