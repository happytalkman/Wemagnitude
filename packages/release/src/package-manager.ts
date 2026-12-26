import { Schema } from "effect"

/** The package managers that install the signed desktop release and then own its updates. */
export const PackageManager = Schema.Literal("homebrew", "winget", "scoop")
export type PackageManager = typeof PackageManager.Type

export const HOMEBREW_CASK_NAME = "magnitude"
export const SCOOP_MANIFEST_NAME = "magnitude"
export const WINGET_PACKAGE_ID = "MagnitudeAI.Magnitude"

/** How a person refers to each package manager, and the command that updates this package with it. */
export const packageManagers: Readonly<Record<PackageManager, { readonly name: string; readonly upgrade: string }>> = {
  homebrew: { name: "Homebrew", upgrade: `brew upgrade --cask ${HOMEBREW_CASK_NAME}` },
  winget: { name: "winget", upgrade: `winget upgrade --id ${WINGET_PACKAGE_ID} --exact` },
  scoop: { name: "Scoop", upgrade: `scoop update ${SCOOP_MANIFEST_NAME}` },
}

/**
 * Windows package managers name themselves to the installer, which records the name with the
 * installation's registration. Running the installer without it returns updates to the app.
 */
export const windowsPackageManagerArgument = (manager: Exclude<PackageManager, "homebrew">) => `/PACKAGEMANAGER=${manager}`
