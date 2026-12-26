import { BunContext, BunRuntime } from "@effect/platform-bun"
import { Console, Effect, Option } from "effect"
import { readExternalInstallation } from "../../../daemon-management/src/application-update/external-installation"

/** Prints who updates the installed Windows desktop app as the app itself decides it: `app`, a package manager, or `unknown`. */
BunRuntime.runMain(readExternalInstallation({ platform: "win32", layout: "Desktop", resources: ".", version: "0.0.0" }).pipe(
  Effect.map(Option.match({ onNone: () => "app", onSome: installation => installation.updater })),
  Effect.catchTag("InstallationOwnerUnknown", () => Effect.succeed("unknown")),
  Effect.flatMap(Console.log), Effect.provide(BunContext.layer)))
