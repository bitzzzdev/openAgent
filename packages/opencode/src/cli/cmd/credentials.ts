import { EOL } from "os"
import { Effect } from "effect"
import { effectCmd, fail } from "../effect-cmd"
import { UI } from "../ui"
import { CredentialBroker } from "@opencode-ai/core/credential/broker"
import { ToolStore } from "@opencode-ai/core/tool/store"

export const CredentialsCommand = effectCmd({
  command: "credentials [subcommand] [key] [value] [label]",
  aliases: ["cred", "secrets"],
  describe: "manage credentials and API keys with secure isolation",
  builder: (yargs) =>
    yargs
      .positional("subcommand", {
        describe: "subcommand: list, set, remove",
        type: "string",
        default: "list",
      })
      .positional("key", {
        describe: "credential key name (e.g. GITHUB_TOKEN, LINEAR_API_KEY)",
        type: "string",
      })
      .positional("value", {
        describe: "credential secret value",
        type: "string",
      })
      .positional("label", {
        describe: "optional human-readable label",
        type: "string",
      })
      .option("json", {
        describe: "output credential metadata as JSON",
        type: "boolean",
      }),
  instance: false,
  handler: Effect.fn("Cli.credentials")(function* (args) {
    const broker = yield* CredentialBroker.Service
    const store = yield* ToolStore.Service

    const sub = args.subcommand ?? "list"

    if (sub === "list") {
      const creds = yield* broker.list()
      const tools = yield* store.list()

      // Map credentials to tools that require them
      const usageMap = new Map<string, string[]>()
      for (const t of tools) {
        for (const c of t.credentials) {
          const list = usageMap.get(c) ?? []
          list.push(t.name)
          usageMap.set(c, list)
        }
      }

      if (args.json) {
        const metadata = creds.map((c) => ({
          key: c.key,
          label: c.label,
          exists: c.exists,
          source: c.source,
          usedBy: usageMap.get(c.key) ?? [],
        }))
        process.stdout.write(JSON.stringify(metadata, null, 2) + EOL)
        return
      }

      UI.println(UI.Style.TEXT_HIGHLIGHT_BOLD + "OpenAgent Credential Manager (Isolated & Redacted)" + UI.Style.TEXT_NORMAL)
      UI.println("")

      if (creds.length === 0) {
        UI.println(`  ${UI.Style.TEXT_DIM}No credentials currently configured.${UI.Style.TEXT_NORMAL}`)
        UI.println(`  ${UI.Style.TEXT_DIM}Add one with: openagent credentials set <KEY_NAME> <VALUE>${UI.Style.TEXT_NORMAL}`)
        return
      }

      for (const c of creds) {
        const status = c.exists ? `${UI.Style.TEXT_SUCCESS}✓${UI.Style.TEXT_NORMAL}` : `${UI.Style.TEXT_DANGER}○${UI.Style.TEXT_NORMAL}`
        const usedBy = usageMap.get(c.key)
        const usageText = usedBy && usedBy.length > 0 ? ` (used by: ${usedBy.join(", ")})` : ""
        UI.println(`  ${status} ${UI.Style.TEXT_NORMAL_BOLD}${c.key.padEnd(28)}${UI.Style.TEXT_NORMAL} ${UI.Style.TEXT_DIM}[${c.source}]${usageText}${UI.Style.TEXT_NORMAL}`)
      }
      return
    }

    if (sub === "set") {
      if (!args.key || !args.value) {
        return yield* fail("Please provide key and value: openagent credentials set <KEY> <VALUE> [label]")
      }
      yield* broker.set(args.key, args.value, args.label)
      UI.println(UI.Style.TEXT_SUCCESS_BOLD + `Credential "${args.key}" securely stored and registered.` + UI.Style.TEXT_NORMAL)
      return
    }

    if (sub === "remove" || sub === "delete") {
      if (!args.key) return yield* fail("Please specify key: openagent credentials remove <KEY>")
      const removed = yield* broker.remove(args.key)
      if (removed) {
        UI.println(UI.Style.TEXT_SUCCESS_BOLD + `Credential "${args.key}" removed from store.` + UI.Style.TEXT_NORMAL)
      } else {
        UI.println(UI.Style.TEXT_WARNING + `Credential "${args.key}" was not found in stored credentials (it may still be defined in environment).` + UI.Style.TEXT_NORMAL)
      }
      return
    }

    return yield* fail(`Unknown credentials subcommand "${sub}". Use: list, set, remove`)
  }),
})
