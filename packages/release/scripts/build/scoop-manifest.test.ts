import { describe, expect, it } from "vitest"
import { renderScoopManifest } from "./scoop-manifest"

describe("Scoop manifest generation", () => {
  const x64Sha256 = "B9".repeat(32)
  const arm64Sha256 = "c".repeat(64)
  const downloads = "https://github.com/magnitudedev/magnitude/releases/download/%40magnitudedev/cli%400.3.53"
  const manifest = (input: Parameters<typeof renderScoopManifest>[0]) =>
    JSON.parse(renderScoopManifest(input).files["magnitude.json"]!)

  it("pairs each architecture's checksum with that architecture's installer", () => {
    expect(renderScoopManifest({ version: "0.3.53", x64Sha256 }).directory).toBe("bucket")
    expect(manifest({ version: "0.3.53", x64Sha256, arm64Sha256 }).architecture).toEqual({
      "64bit": { url: `${downloads}/magnitude-desktop-windows-x64-0.3.53.exe`, hash: "b9".repeat(32) },
      arm64: { url: `${downloads}/magnitude-desktop-windows-arm64-0.3.53.exe`, hash: arm64Sha256 },
    })
    expect(Object.keys(manifest({ version: "0.3.53", x64Sha256 }).architecture)).toEqual(["64bit"])
  })

  it("runs the installer silently and removes the app through its registered uninstaller", () => {
    const { installer, uninstaller } = manifest({ version: "0.3.53", x64Sha256 })
    expect(installer).toEqual({ args: ["/S", "/PACKAGEMANAGER=scoop"] })
    const script = uninstaller.script.join("\n")
    expect(script).toContain("CurrentVersion\\Uninstall\\MagnitudeDesktop")
    expect(script).toContain("$registration.InstallLocation 'Uninstall Magnitude.exe'")
    expect(script).not.toContain(".magnitude")
  })

  it("rejects malformed versions and hashes", () => {
    expect(() => renderScoopManifest({ version: "v0.3.53", x64Sha256 })).toThrow()
    expect(() => renderScoopManifest({ version: "0.3.53", x64Sha256: "short" })).toThrow()
  })
})
