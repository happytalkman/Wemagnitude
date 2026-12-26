import { describe, expect, it } from "vitest"
import { renderHomebrewCask } from "./homebrew-manifest"

describe("Homebrew cask generation", () => {
  const arm64Sha256 = "B9".repeat(32)
  const x64Sha256 = "c".repeat(64)
  const render = () => renderHomebrewCask({ version: "0.3.53", arm64Sha256, x64Sha256 })
  const block = (cask: string, name: string) => cask.match(new RegExp(`  ${name} do\\n([\\s\\S]*?)\\n  end`))![1]!

  it("pairs each architecture's checksum with that architecture's DMG", () => {
    const rendered = render()
    expect(rendered.directory).toBe("Casks")
    expect(Object.keys(rendered.files)).toEqual(["magnitude.rb"])
    const cask = rendered.files["magnitude.rb"]!
    const downloads = "https://github.com/magnitudedev/magnitude/releases/download/%40magnitudedev/cli%400.3.53"
    expect(block(cask, "on_arm")).toContain(`sha256 "${"b9".repeat(32)}"`)
    expect(block(cask, "on_arm")).toContain(`url "${downloads}/magnitude-desktop-darwin-arm64.dmg"`)
    expect(block(cask, "on_intel")).toContain(`sha256 "${x64Sha256}"`)
    expect(block(cask, "on_intel")).toContain(`url "${downloads}/magnitude-desktop-darwin-x64.dmg"`)
  })

  it("leaves updates to Homebrew, quitting the app first, and never removes models or settings", () => {
    const cask = render().files["magnitude.rb"]!
    expect(cask).not.toContain("auto_updates")
    expect(cask).toContain("uninstall quit: \"dev.magnitude.desktop\"")
    expect(cask).toContain("#{appdir}/Magnitude.app/Contents/Resources/magnitude")
    expect(cask).not.toContain("~/.magnitude")
  })

  it("rejects malformed versions and hashes", () => {
    expect(() => renderHomebrewCask({ version: "v0.3.53", arm64Sha256, x64Sha256 })).toThrow()
    expect(() => renderHomebrewCask({ version: "0.3.53", arm64Sha256: "short", x64Sha256 })).toThrow()
  })
})
