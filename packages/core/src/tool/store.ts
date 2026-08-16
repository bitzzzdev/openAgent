export * as ToolStore from "./store"

import { Context, Effect, Layer, Schema } from "effect"
import path from "path"
import fs from "fs/promises"
import { Global } from "../global"
import { ToolDefinitionRecord, type ToolDefinitionRecordType } from "./metadata"
import { makeGlobalNode } from "../effect/app-node"

export class ToolNotFoundError extends Schema.TaggedErrorClass<ToolNotFoundError>()("ToolStore.NotFoundError", {
  name: Schema.String,
  message: Schema.String,
}) {}

export interface Interface {
  readonly list: () => Effect.Effect<ReadonlyArray<ToolDefinitionRecord>>
  readonly get: (name: string) => Effect.Effect<ToolDefinitionRecord | undefined>
  readonly save: (record: ToolDefinitionRecordType) => Effect.Effect<ToolDefinitionRecord>
  readonly remove: (name: string) => Effect.Effect<boolean>
  readonly setEnabled: (name: string, enabled: boolean) => Effect.Effect<void, ToolNotFoundError>
  readonly search: (query: string) => Effect.Effect<ReadonlyArray<ToolDefinitionRecord>>
}

export class Service extends Context.Service<Service, Interface>()("@openagent/ToolStore") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const toolsDir = Global.Path.tools
    const toolsFile = path.join(toolsDir, "tools.json")

    const loadStore = async (): Promise<Record<string, ToolDefinitionRecord>> => {
      try {
        const raw = await fs.readFile(toolsFile, "utf8")
        const parsed = JSON.parse(raw) as Record<string, unknown>
        const records: Record<string, ToolDefinitionRecord> = {}
        for (const [name, data] of Object.entries(parsed)) {
          try {
            records[name] = Schema.decodeUnknownSync(ToolDefinitionRecord)(data)
          } catch {
            // skip corrupted records
          }
        }
        return records
      } catch {
        return {}
      }
    }

    const saveStore = async (store: Record<string, ToolDefinitionRecord>) => {
      await fs.mkdir(toolsDir, { recursive: true })
      await fs.writeFile(toolsFile, JSON.stringify(store, null, 2))
    }

    return Service.of({
      list: Effect.fn("ToolStore.list")(function* () {
        const store = yield* Effect.promise(() => loadStore())
        return Object.values(store)
      }),

      get: Effect.fn("ToolStore.get")(function* (name: string) {
        const store = yield* Effect.promise(() => loadStore())
        return store[name]
      }),

      save: Effect.fn("ToolStore.save")(function* (record: ToolDefinitionRecordType) {
        const store = yield* Effect.promise(() => loadStore())
        const item = new ToolDefinitionRecord({
          ...record,
          updatedAt: Date.now(),
        })
        store[record.name] = item
        yield* Effect.promise(() => saveStore(store))
        return item
      }),

      remove: Effect.fn("ToolStore.remove")(function* (name: string) {
        const store = yield* Effect.promise(() => loadStore())
        if (store[name]) {
          delete store[name]
          yield* Effect.promise(() => saveStore(store))
          return true
        }
        return false
      }),

      setEnabled: Effect.fn("ToolStore.setEnabled")(function* (name: string, enabled: boolean) {
        const store = yield* Effect.promise(() => loadStore())
        const item = store[name]
        if (!item) {
          return yield* new ToolNotFoundError({
            name,
            message: `Tool "${name}" not found in store.`,
          })
        }
        store[name] = new ToolDefinitionRecord({
          ...item,
          enabled,
          updatedAt: Date.now(),
        })
        yield* Effect.promise(() => saveStore(store))
      }),

      search: Effect.fn("ToolStore.search")(function* (query: string) {
        const store = yield* Effect.promise(() => loadStore())
        const q = query.toLowerCase().trim()
        if (!q) return Object.values(store)
        return Object.values(store).filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            t.source.toLowerCase().includes(q) ||
            t.credentials.some((c) => c.toLowerCase().includes(q)),
        )
      }),
    })
  }),
)

export const defaultLayer = layer
export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node] })
