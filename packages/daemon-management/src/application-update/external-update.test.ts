import { BunContext } from "@effect/platform-bun"
import { generateKeyPairSync } from "node:crypto"
import { chmod, mkdir, mkdtemp, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Option, Schema, Stream } from "effect"
import { describe, expect, it } from "vitest"
import type { ApplicationUpdateState } from "@magnitudedev/sdk/desktop-host"
import type { UpdateOutcome } from "@magnitudedev/release/hosted-update"
import { UpdateManifest, signUpdateManifest } from "../../../release/src/hosted-update/manifest"
import { PreparedUpdateStore } from "../desktop-native/prepared-update"
import { ApplicationUpdateFailed, ApplicationUpdateSource } from "./application-update"
import { containerInstallation, externalUpdateRefusal, externalVersionRefusal, InstallationOwnerUnknown, isHomebrewInstallation, packageManagerInstallation, parseRegisteredPackageManager, readExternalInstallation, type ExternalInstallation } from "./external-installation"
import { externalUpdateVersions, initializeExternalApplicationUpdate, makeExternalApplicationUpdate, presentExternalUpdate, recordExternalUpgrade } from "./external-update"

const manifest = Schema.decodeUnknownSync(UpdateManifest)({ protocol: 1, tag: "@magnitudedev/cli@2.0.0", version: "2.0.0", commit: "a".repeat(40), artifact: {
  id: "desktop-linux-x64-deb", target: { os: "linux", arch: "x64", package: "deb" }, filename: "magnitude.deb", bytes: 100, sha256: "a".repeat(64),
} })
const candidate = (await Effect.runPromise(signUpdateManifest(manifest, generateKeyPairSync("ed25519").privateKey))).release

const source = (check: ApplicationUpdateSource["check"]) => ApplicationUpdateSource.of({ check,
  download: () => Effect.die("An external installation never downloads an update"), stage: () => Effect.die("An external installation never stages an update") })
const settled = <A>(changes: Stream.Stream<A & { readonly check: { readonly _tag: string } }>) =>
  changes.pipe(Stream.filter(state => state.check._tag !== "Checking" && state.check._tag !== "Idle"), Stream.runHead)

const image = containerInstallation("1.0.0")

describe("external updates", () => {
  it("announces a newer release as an image and keeps checking, but never downloads or installs it", () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const offers = [Option.some(candidate), Option.none()]
    const reasons: string[] = []
    const updates = yield* makeExternalApplicationUpdate(image).pipe(Effect.provideService(ApplicationUpdateSource,
      source(reason => Effect.sync(() => { reasons.push(reason); return offers.shift()! }))))
    yield* updates.check("launch")
    yield* settled(updates.changes)
    expect((yield* updates.state).transfer).toEqual({ _tag: "ExternalUpdate", version: "2.0.0", ...image })
    for (const refused of [updates.download, updates.discard, updates.requireReady, updates.setAutoDownload(true)]) {
      expect((yield* Effect.flip(refused)).message).toBe(externalUpdateRefusal(image))
    }
    expect(externalUpdateRefusal(image)).toContain("docker pull magnitudedev/magnitude")
    expect(["2.0.0", "2.1.0-beta.1", "2.1.0-alpha.3"].map(version => containerInstallation(version).command))
      .toEqual(["docker pull magnitudedev/magnitude", "docker pull magnitudedev/magnitude:beta", "docker pull magnitudedev/magnitude:alpha"])
    yield* updates.check("scheduled")
    yield* updates.changes.pipe(Stream.filter(state => state.transfer._tag === "Idle"), Stream.runHead)
    expect(reasons).toEqual(["launch", "scheduled"])
  }))))
  it("keeps an announced image when a later check fails", () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    let calls = 0
    const updates = yield* makeExternalApplicationUpdate(image).pipe(Effect.provideService(ApplicationUpdateSource,
      source(() => calls++ === 0 ? Effect.succeed(Option.some(candidate)) : new ApplicationUpdateFailed({ message: "Could not check for updates." }))))
    yield* updates.check("launch")
    yield* settled(updates.changes)
    yield* updates.check("manual")
    yield* updates.changes.pipe(Stream.filter(state => state.check._tag === "Failed"), Stream.runHead)
    expect((yield* updates.state).transfer).toEqual({ _tag: "ExternalUpdate", version: "2.0.0", ...image })
  }))))
  it("names each announced version once while it stays announced", async () => {
    const state = (transfer: { readonly _tag: "Idle" } | ({ readonly _tag: "ExternalUpdate"; readonly version: string } & ExternalInstallation)): ApplicationUpdateState =>
      ({ transfer, check: { _tag: "Idle" }, preference: { _tag: "Unavailable", message: "" }, previousVersion: Option.none(), availableVersions: Option.some({ _tag: "Idle" }), downgradeMode: Option.some("Docker") })
    const versions = await Effect.runPromise(Stream.runCollect(externalUpdateVersions(Stream.make(state({ _tag: "Idle" }),
      state({ _tag: "ExternalUpdate", version: "2.0.0", ...image }), state({ _tag: "ExternalUpdate", version: "2.0.0", ...image }), state({ _tag: "ExternalUpdate", version: "2.1.0", ...image })))))
    expect([...versions]).toEqual(["2.0.0", "2.1.0"])
  })
  it("reports an upgrade only when a newer version starts on the data directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "magnitude-container-upgrade-"))
    const recorded: UpdateOutcome[] = []
    const store = { recordOutcome: (outcome: UpdateOutcome) => Effect.sync(() => { recorded.push(outcome) }) } as unknown as PreparedUpdateStore
    const start = (version: string) => Effect.runPromise(recordExternalUpgrade(root, version).pipe(
      Effect.provideService(PreparedUpdateStore, store), Effect.provide(BunContext.layer)))
    try {
      await start("1.0.0")
      await start("1.0.0")
      expect(recorded).toEqual([])
      await start("1.1.0")
      expect(recorded).toEqual([{ outcome: "applied", version: "1.1.0", from: Option.some("1.0.0"), reason: Option.none() }])
      await start("1.0.5")
      await start("1.0.5")
      expect(recorded).toHaveLength(1)
      await start("1.2.0-beta.1")
      expect(recorded[1]).toEqual({ outcome: "applied", version: "1.2.0-beta.1", from: Option.some("1.0.5"), reason: Option.none() })
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  it("announces a package manager's release with its command, drops an earlier download, and never installs", () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "magnitude-external-"))), path => Effect.promise(() => rm(path, { recursive: true, force: true })))
    let discarded = 0
    const store = { discard: Effect.sync(() => { discarded++ }), recordOutcome: () => Effect.void } as unknown as PreparedUpdateStore
    const homebrew = packageManagerInstallation("homebrew")
    const updates = yield* initializeExternalApplicationUpdate(homebrew, root, "1.0.0").pipe(
      Effect.provideService(ApplicationUpdateSource, source(() => Effect.succeed(Option.some(candidate)))),
      Effect.provideService(PreparedUpdateStore, store), Effect.provide(BunContext.layer))
    expect(discarded).toBe(1)
    yield* updates.check("launch")
    yield* settled(updates.changes)
    const state = yield* updates.state
    expect(state.transfer).toEqual({ _tag: "ExternalUpdate", version: "2.0.0", updater: "homebrew", command: "brew upgrade --cask magnitude" })
    expect(state.downgradeMode).toEqual(Option.some("PackageManager"))
    for (const refused of [updates.download, updates.requireReady, updates.setAutoDownload(true), updates.setPinnedVersion(Option.some("1.0.0")), updates.installVersion("1.5.0")]) {
      expect((yield* Effect.flip(refused)).message).toBe("Magnitude was installed with Homebrew, which also updates it. Quit Magnitude, then run `brew upgrade --cask magnitude`.")
    }
    expect(externalVersionRefusal("1.5.0", image)).toContain("docker pull magnitudedev/magnitude:1.5.0")
  }))))
  it("presents a finite check as the external update, and hides a download it would not install", () => {
    const winget = packageManagerInstallation("winget")
    const state = (transfer: ApplicationUpdateState["transfer"]): ApplicationUpdateState => ({ transfer, check: { _tag: "Idle" },
      preference: { _tag: "Known", autoDownload: true, pinnedVersion: Option.none() }, previousVersion: Option.none(), availableVersions: Option.none(), downgradeMode: Option.some("InPlace") })
    const available = presentExternalUpdate(winget, state({ _tag: "Available", version: "2.0.0", bytes: 1, failed: Option.none() }))
    expect(available.transfer).toEqual({ _tag: "ExternalUpdate", version: "2.0.0", updater: "winget", command: "winget upgrade --id MagnitudeAI.Magnitude --exact" })
    expect(available.preference._tag).toBe("Unavailable")
    expect(presentExternalUpdate(winget, state({ _tag: "Ready", version: "2.0.0" })).transfer).toEqual({ _tag: "Idle" })
  })
  it.skipIf(process.platform === "win32")("belongs to Homebrew only while its Caskroom links to this app", async () => {
    const root = await mkdtemp(join(tmpdir(), "magnitude-caskroom-"))
    const app = join(root, "Applications/Magnitude.app")
    const other = join(root, "Other/Magnitude.app")
    const caskroom = join(root, "Caskroom/magnitude")
    const owned = (bundle: string) => Effect.runPromise(isHomebrewInstallation(bundle, [join(root, "missing"), caskroom]).pipe(Effect.provide(BunContext.layer)))
    try {
      await mkdir(app, { recursive: true })
      await mkdir(other, { recursive: true })
      expect(await owned(app)).toBe(false)
      await mkdir(join(caskroom, ".metadata"), { recursive: true })
      await mkdir(join(caskroom, "2.0.0"))
      expect(await owned(app)).toBe(false)
      await symlink(app, join(caskroom, "2.0.0/Magnitude.app"))
      expect(await owned(app)).toBe(true)
      expect(await owned(other)).toBe(false)
      await rm(caskroom, { recursive: true })
      expect(await owned(app)).toBe(false)
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("does not take an unreadable Homebrew record for the app's own", async () => {
    const root = await mkdtemp(join(tmpdir(), "magnitude-caskroom-"))
    const app = join(root, "Magnitude.app")
    const caskroom = join(root, "Caskroom/magnitude")
    const read = (bundle: string) => Effect.runPromise(isHomebrewInstallation(bundle, [caskroom]).pipe(Effect.flip, Effect.provide(BunContext.layer)))
    try {
      await mkdir(app)
      await mkdir(caskroom, { recursive: true })
      await chmod(caskroom, 0)
      expect(await read(app)).toBeInstanceOf(InstallationOwnerUnknown)
      await chmod(caskroom, 0o700)
      expect(await read(join(root, "missing.app"))).toBeInstanceOf(InstallationOwnerUnknown)
    } finally {
      await chmod(caskroom, 0o700)
      await rm(root, { recursive: true, force: true })
    }
  })
  it("leaves updates to the app only when Windows' registration was read and names no package manager", () => {
    const output = (values: string) => `\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MagnitudeDesktop\r\n    DisplayName    REG_SZ    Magnitude\r\n${values}\r\n`
    const read = (text: string) => Effect.runSync(parseRegisteredPackageManager(text))
    const unknown = (text: string) => expect(Effect.runSync(Effect.flip(parseRegisteredPackageManager(text)))).toBeInstanceOf(InstallationOwnerUnknown)
    expect(read(output("    PackageManager    REG_SZ    scoop\r\n"))).toEqual(Option.some("scoop"))
    expect(read(output("    PackageManager    REG_SZ    winget\r\n"))).toEqual(Option.some("winget"))
    expect(read(output(""))).toEqual(Option.none())
    unknown(output("    PackageManager    REG_SZ    other\r\n"))
    unknown(output("    PackageManager    REG_SZ    \r\n    NoModify    REG_DWORD    0x1\r\n"))
    unknown(output("    PackageManager    REG_DWORD    0x1\r\n"))
    unknown("")
  })
  it.skipIf(process.platform === "win32")("reports an unknown owner when Windows' registry can't be queried", async () => {
    const error = await Effect.runPromise(readExternalInstallation({ platform: "win32", layout: "Desktop", resources: "/", version: "1.0.0" }).pipe(Effect.flip, Effect.provide(BunContext.layer)))
    expect(error).toBeInstanceOf(InstallationOwnerUnknown)
    expect(error.message).toContain("Updates are off")
  })
})
