import { EOL } from "os"
import { Effect } from "effect"
import { effectCmd, fail } from "../effect-cmd"
import { UI } from "../ui"
import { ToolStore } from "@opencode-ai/core/tool/store"
import { ToolSandbox } from "@opencode-ai/core/tool/sandbox"

const builtinTools = [
  { name: "read", description: "Read files from the filesystem", source: "builtin" },
  { name: "write", description: "Create or overwrite files", source: "builtin" },
  { name: "edit", description: "Apply precise line edits to files", source: "builtin" },
  { name: "glob", description: "Find files matching glob patterns", source: "builtin" },
  { name: "grep", description: "Search file contents with ripgrep", source: "builtin" },
  { name: "bash", description: "Execute shell commands in workspace", source: "builtin" },
  { name: "webfetch", description: "Fetch web pages and convert to markdown", source: "builtin" },
  { name: "websearch", description: "Search the web via search engines", source: "builtin" },
  { name: "todowrite", description: "Manage structured session todo items", source: "builtin" },
  { name: "question", description: "Ask the user interactive clarifying questions", source: "builtin" },
  { name: "skill", description: "Load specialized skills and custom workflows", source: "builtin" },
  { name: "tool_generate", description: "Dynamically create and register tools", source: "builtin" },
]

export const ToolsCommand = effectCmd({
  command: "tools [subcommand] [name]",
  describe: "manage OpenAgent tools (built-in, installed, generated)",
  builder: (yargs) =>
    yargs
      .positional("subcommand", {
        describe: "subcommand: list, inspect, test, remove, enable, disable",
        type: "string",
        default: "list",
      })
      .positional("name", {
        describe: "tool name",
        type: "string",
      })
      .option("json", {
        describe: "output tool information as JSON",
        type: "boolean",
      }),
  instance: false,
  handler: Effect.fn("Cli.tools")(function* (args) {
    const store = yield* ToolStore.Service
    const sandbox = yield* ToolSandbox.Service

    const sub = args.subcommand ?? "list"

    if (sub === "list") {
      const stored = yield* store.list()

      if (args.json) {
        process.stdout.write(JSON.stringify({ builtins: builtinTools, dynamic: stored }, null, 2) + EOL)
        return
      }

      UI.println(UI.Style.TEXT_HIGHLIGHT_BOLD + "OpenAgent Tool Registry" + UI.Style.TEXT_NORMAL)
      UI.println("")

      UI.println(UI.Style.TEXT_INFO_BOLD + "BUILT-IN TOOLS:" + UI.Style.TEXT_NORMAL)
      for (const t of builtinTools) {
        UI.println(`  ${UI.Style.TEXT_SUCCESS}✓${UI.Style.TEXT_NORMAL} ${UI.Style.TEXT_NORMAL_BOLD}${t.name.padEnd(16)}${UI.Style.TEXT_NORMAL} ${UI.Style.TEXT_DIM}${t.description}${UI.Style.TEXT_NORMAL}`)
      }

      UI.println("")
      UI.println(UI.Style.TEXT_INFO_BOLD + "GENERATED & DYNAMIC TOOLS:" + UI.Style.TEXT_NORMAL)
      if (stored.length === 0) {
        UI.println(`  ${UI.Style.TEXT_DIM}(No generated tools yet. The agent creates them dynamically as needed)${UI.Style.TEXT_NORMAL}`)
      } else {
        for (const t of stored) {
          const status = t.enabled ? `${UI.Style.TEXT_SUCCESS}✓${UI.Style.TEXT_NORMAL}` : `${UI.Style.TEXT_DIM}○${UI.Style.TEXT_NORMAL}`
          const creds = t.credentials.length > 0 ? ` [creds: ${t.credentials.join(", ")}]` : ""
          UI.println(`  ${status} ${UI.Style.TEXT_NORMAL_BOLD}${t.name.padEnd(16)}${UI.Style.TEXT_NORMAL} ${t.description}${UI.Style.TEXT_DIM}${creds}${UI.Style.TEXT_NORMAL}`)
        }
      }
      return
    }

    if (sub === "inspect") {
      if (!args.name) return yield* fail("Please specify a tool name: openagent tools inspect <name>")
      const builtin = builtinTools.find((t) => t.name === args.name)
      if (builtin) {
        UI.println(UI.Style.TEXT_HIGHLIGHT_BOLD + `Tool: ${builtin.name}` + UI.Style.TEXT_NORMAL)
        UI.println(`Type: Built-in`)
        UI.println(`Description: ${builtin.description}`)
        return
      }

      const record = yield* store.get(args.name)
      if (!record) return yield* fail(`Tool "${args.name}" not found.`)

      if (args.json) {
        process.stdout.write(JSON.stringify(record, null, 2) + EOL)
        return
      }

      UI.println(UI.Style.TEXT_HIGHLIGHT_BOLD + `Tool: ${record.name}` + UI.Style.TEXT_NORMAL)
      UI.println(`Description: ${record.description}`)
      UI.println(`Source: ${record.source}`)
      UI.println(`Method: ${record.executionMethod}`)
      UI.println(`Status: ${record.enabled ? "enabled" : "disabled"}`)
      UI.println(`Credentials: ${record.credentials.length > 0 ? record.credentials.join(", ") : "none"}`)
      UI.println(`Permissions: ${record.permissions.length > 0 ? record.permissions.join(", ") : "none"}`)
      if (record.endpoint) UI.println(`Endpoint: ${record.endpoint}`)
      return
    }

    if (sub === "remove" || sub === "delete") {
      if (!args.name) return yield* fail("Please specify a tool name: openagent tools remove <name>")
      const removed = yield* store.remove(args.name)
      if (removed) {
        UI.println(UI.Style.TEXT_SUCCESS_BOLD + `Tool "${args.name}" removed successfully.` + UI.Style.TEXT_NORMAL)
      } else {
        return yield* fail(`Tool "${args.name}" not found in dynamic registry.`)
      }
      return
    }

    if (sub === "enable") {
      if (!args.name) return yield* fail("Please specify a tool name: openagent tools enable <name>")
      const record = yield* store.get(args.name)
      if (!record) return yield* fail(`Tool "${args.name}" not found in dynamic registry.`)
      yield* store.setEnabled(args.name, true).pipe(Effect.orDie)
      UI.println(UI.Style.TEXT_SUCCESS_BOLD + `Tool "${args.name}" enabled.` + UI.Style.TEXT_NORMAL)
      return
    }

    if (sub === "disable") {
      if (!args.name) return yield* fail("Please specify a tool name: openagent tools disable <name>")
      const record = yield* store.get(args.name)
      if (!record) return yield* fail(`Tool "${args.name}" not found in dynamic registry.`)
      yield* store.setEnabled(args.name, false).pipe(Effect.orDie)
      UI.println(UI.Style.TEXT_SUCCESS_BOLD + `Tool "${args.name}" disabled.` + UI.Style.TEXT_NORMAL)
      return
    }

    return yield* fail(`Unknown tools subcommand "${sub}". Use: list, inspect, remove, enable, disable`)
  }),
})
