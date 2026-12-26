import { FileSystem } from "@effect/platform"
import type { PlatformError } from "@effect/platform/Error"
import { Effect, Option, Schema } from "effect"
import { execFile } from "node:child_process"
import { dirname, join } from "node:path"
import { releaseChannelOf } from "@magnitudedev/release"
import { HOMEBREW_CASK_NAME, PackageManager, packageManagers } from "@magnitudedev/release/package-manager"
import { isDockerInstallation } from "@magnitudedev/release/linux-package"
import type { ExternalUpdater } from "@magnitudedev/sdk/desktop-host"
import type { InstallationLayout } from "../desktop-native/application-bootstrap"

/** An installation something else updates: a container's image or a package manager. The app only announces its releases. */
export interface ExternalInstallation {
  readonly updater: ExternalUpdater
  /** The command that gets the newest release. */
  readonly command: string
}

/** The image a container on this version pulls to upgrade: stable releases move `latest`, prereleases their channel's tag. */
export const containerInstallation = (version: string): ExternalInstallation => {
  const channel = releaseChannelOf(version)
  const tag = channel === "beta" || channel === "alpha" ? `:${channel}` : ""
  return { updater: "docker", command: `docker pull magnitudedev/magnitude${tag}` }
}
export const packageManagerInstallation = (manager: PackageManager): ExternalInstallation =>
  ({ updater: manager, command: packageManagers[manager].upgrade })

const instruction = ({ updater, command }: ExternalInstallation) => updater === "docker"
  ? `Pull the new image (${command}) and recreate the container.`
  : `Quit Magnitude, then run \`${command}\`.`
export const externalUpdateNotice = (version: string, installation: ExternalInstallation) =>
  `Magnitude ${version} is available. ${instruction(installation)}`
export const externalUpdateRefusal = (installation: ExternalInstallation) => installation.updater === "docker"
  ? `Magnitude in a container is updated by its image, not in place. ${instruction(installation)}`
  : `Magnitude was installed with ${packageManagers[installation.updater].name}, which also updates it. ${instruction(installation)}`
/** Why a chosen version is not installed here; only an image can be chosen by version. */
export const externalVersionRefusal = (version: string, installation: ExternalInstallation) => installation.updater === "docker"
  ? `Magnitude in a container is updated by its image, not in place. Pull the image (docker pull magnitudedev/magnitude:${version}) and recreate the container.`
  : externalUpdateRefusal(installation)

/**
 * The installing side's record could not be read, so whether something else owns updates is unknown.
 * The app must not update itself then: it could replace files a package manager tracks.
 */
export class InstallationOwnerUnknown extends Schema.TaggedError<InstallationOwnerUnknown>()("InstallationOwnerUnknown", { cause: Schema.String }) {
  override get message() {
    return "Updates are off because Magnitude couldn't read whether a package manager installed it. Restart Magnitude or try again."
  }
}
const ownerUnknown = (cause: unknown) => new InstallationOwnerUnknown({ cause: String(cause) })

/** Homebrew's own record of an installed cask: each version's folder links to the app it moved into place. */
const homebrewCaskrooms = ["/opt/homebrew", "/usr/local"].map(prefix => join(prefix, "Caskroom", HOMEBREW_CASK_NAME))
/** `value` when nothing is at the path; any other failure says nothing about the record. */
const whenAbsent = <B>(value: B) => <A, R>(read: Effect.Effect<A, PlatformError, R>) => read.pipe(
  Effect.catchIf(error => error._tag === "SystemError" && (error.reason === "NotFound" || error.reason === "BadResource"), () => Effect.succeed(value)))
export const isHomebrewInstallation = (bundle: string, caskrooms: readonly string[] = homebrewCaskrooms) => Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const installed = yield* fs.realPath(bundle)
  const linksHere = (path: string) => fs.realPath(path).pipe(Effect.map(target => target === installed), whenAbsent(false))
  return yield* Effect.exists(caskrooms, caskroom => fs.readDirectory(caskroom).pipe(
    whenAbsent<string[]>([]),
    Effect.flatMap(versions => Effect.exists(versions, version => linksHere(join(caskroom, version, "Magnitude.app"))))))
}).pipe(Effect.mapError(ownerUnknown))

const REGISTRATION = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MagnitudeDesktop"
/**
 * The package manager in `reg query` output for the whole registration. The whole key is read because
 * `reg` reports a missing value and a failed read alike; a registration without the value is the app's own.
 */
export const parseRegisteredPackageManager = (output: string): Effect.Effect<Option.Option<PackageManager>, InstallationOwnerUnknown> => {
  if (!/^HKEY_CURRENT_USER\\.*\\MagnitudeDesktop\s*$/mi.test(output)) return Effect.fail(ownerUnknown("The registration was not in the output."))
  const line = /^[ \t]+PackageManager[ \t]+(.*)$/m.exec(output)?.[1]
  return line === undefined ? Effect.succeedNone
    : Schema.decodeUnknown(PackageManager)(/^REG_SZ[ \t]+(\S+)\s*$/.exec(line)?.[1]).pipe(Effect.asSome, Effect.mapError(ownerUnknown))
}
const readRegisteredPackageManager = Effect.async<string, InstallationOwnerUnknown>(resume => {
  const child = execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe"), ["query", REGISTRATION],
    { encoding: "utf8", timeout: 5000, windowsHide: true },
    (error, stdout) => resume(error ? Effect.fail(ownerUnknown(error)) : Effect.succeed(stdout)))
  return Effect.sync(() => { child.kill() })
}).pipe(Effect.flatMap(parseRegisteredPackageManager))

/**
 * What updates this installation instead of the app, if anything. The desktop app, `serve` and update
 * commands all decide by this one reading, taken from the record the installing side keeps. Only a
 * record that was read and names nobody leaves updates to the app.
 */
export const readExternalInstallation = (options: {
  readonly platform: NodeJS.Platform
  readonly layout: InstallationLayout
  readonly resources: string
  readonly version: string
}): Effect.Effect<Option.Option<ExternalInstallation>, InstallationOwnerUnknown, FileSystem.FileSystem> => Effect.gen(function* () {
  if (options.platform === "linux") return (yield* isDockerInstallation(options.resources)) ? Option.some(containerInstallation(options.version)) : Option.none()
  if (options.layout !== "Desktop") return Option.none()
  if (options.platform === "win32") return Option.map(yield* readRegisteredPackageManager, packageManagerInstallation)
  return (yield* isHomebrewInstallation(dirname(dirname(options.resources)))) ? Option.some(packageManagerInstallation("homebrew")) : Option.none()
})
