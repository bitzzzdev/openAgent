export * as CredentialBroker from "./broker"

import { Context, Effect, Layer, Schema } from "effect"
import path from "path"
import fs from "fs/promises"
import { Global } from "../global"
import { SecretRedactor } from "./redactor"
import { makeGlobalNode } from "../effect/app-node"

export class CredentialNotFoundError extends Schema.TaggedErrorClass<CredentialNotFoundError>()(
  "CredentialBroker.NotFoundError",
  {
    key: Schema.String,
    message: Schema.String,
  },
) {}

export class UnauthorizedCredentialAccessError extends Schema.TaggedErrorClass<UnauthorizedCredentialAccessError>()(
  "CredentialBroker.UnauthorizedAccessError",
  {
    tool: Schema.String,
    key: Schema.String,
    message: Schema.String,
  },
) {}

export interface CredentialMetadata {
  readonly key: string
  readonly label: string
  readonly exists: boolean
  readonly source: "env" | "store"
  readonly updatedAt?: number
}

interface StoredCredential {
  key: string
  value: string
  label?: string
  updatedAt: number
}

export interface Interface {
  readonly list: () => Effect.Effect<ReadonlyArray<CredentialMetadata>>
  readonly getMetadata: (key: string) => Effect.Effect<CredentialMetadata | undefined>
  readonly set: (key: string, value: string, label?: string) => Effect.Effect<void>
  readonly remove: (key: string) => Effect.Effect<boolean>
  readonly resolveForTool: (
    tool: string,
    key: string,
    declaredCredentials: ReadonlyArray<string>,
  ) => Effect.Effect<string, UnauthorizedCredentialAccessError | CredentialNotFoundError>
  readonly resolveManyForTool: (
    tool: string,
    declaredCredentials: ReadonlyArray<string>,
  ) => Effect.Effect<Record<string, string>, UnauthorizedCredentialAccessError | CredentialNotFoundError>
}

export class Service extends Context.Service<Service, Interface>()("@openagent/CredentialBroker") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const credDir = Global.Path.credentials
    const credFile = path.join(credDir, "store.json")

    const loadStore = async (): Promise<Record<string, StoredCredential>> => {
      try {
        const raw = await fs.readFile(credFile, "utf8")
        const parsed = JSON.parse(raw) as Record<string, StoredCredential>
        // Register all store secrets with Redactor
        for (const item of Object.values(parsed)) {
          if (item?.value) {
            SecretRedactor.register(item.value, item.key)
          }
        }
        return parsed
      } catch {
        return {}
      }
    }

    const saveStore = async (store: Record<string, StoredCredential>) => {
      await fs.mkdir(credDir, { recursive: true })
      await fs.writeFile(credFile, JSON.stringify(store, null, 2), { mode: 0o600 })
    }

    // Initialize redactor from env
    SecretRedactor.registerFromEnv()

    return Service.of({
      list: Effect.fn("CredentialBroker.list")(function* () {
        const store = yield* Effect.promise(() => loadStore())
        const results = new Map<string, CredentialMetadata>()

        // 1. Check known environment variables
        const standardKeys = [
          "OPENAI_API_KEY",
          "ANTHROPIC_API_KEY",
          "GITHUB_TOKEN",
          "LINEAR_API_KEY",
          "DISCORD_TOKEN",
          "AWS_ACCESS_KEY_ID",
          "AWS_SECRET_ACCESS_KEY",
          "SLACK_BOT_TOKEN",
          "NOTION_API_KEY",
          "GOOGLE_GENERATIVE_AI_API_KEY",
        ]

        for (const key of standardKeys) {
          if (process.env[key]) {
            results.set(key, {
              key,
              label: key,
              exists: true,
              source: "env",
            })
          }
        }

        // Also check any extra env vars matching KEY/TOKEN/SECRET
        for (const [key, val] of Object.entries(process.env)) {
          if (val && !results.has(key)) {
            const upper = key.toUpperCase()
            if (upper.includes("TOKEN") || upper.includes("API_KEY") || upper.includes("SECRET")) {
              results.set(key, {
                key,
                label: key,
                exists: true,
                source: "env",
              })
            }
          }
        }

        // 2. Check stored credentials
        for (const [key, stored] of Object.entries(store)) {
          results.set(key, {
            key,
            label: stored.label || key,
            exists: true,
            source: "store",
            updatedAt: stored.updatedAt,
          })
        }

        return Array.from(results.values())
      }),

      getMetadata: Effect.fn("CredentialBroker.getMetadata")(function* (key: string) {
        const store = yield* Effect.promise(() => loadStore())
        if (store[key]) {
          return {
            key,
            label: store[key].label || key,
            exists: true,
            source: "store" as const,
            updatedAt: store[key].updatedAt,
          }
        }
        if (process.env[key]) {
          return {
            key,
            label: key,
            exists: true,
            source: "env" as const,
          }
        }
        return undefined
      }),

      set: Effect.fn("CredentialBroker.set")(function* (key: string, value: string, label?: string) {
        const store = yield* Effect.promise(() => loadStore())
        store[key] = {
          key,
          value,
          label: label || key,
          updatedAt: Date.now(),
        }
        yield* Effect.promise(() => saveStore(store))
        SecretRedactor.register(value, key)
      }),

      remove: Effect.fn("CredentialBroker.remove")(function* (key: string) {
        const store = yield* Effect.promise(() => loadStore())
        if (store[key]) {
          delete store[key]
          yield* Effect.promise(() => saveStore(store))
          return true
        }
        return false
      }),

      resolveForTool: Effect.fn("CredentialBroker.resolveForTool")(function* (
        tool: string,
        key: string,
        declaredCredentials: ReadonlyArray<string>,
      ) {
        // Strict Credential Isolation:
        // A tool can ONLY request credentials that are explicitly listed in its declaredCredentials!
        if (!declaredCredentials.includes(key)) {
          return yield* new UnauthorizedCredentialAccessError({
            tool,
            key,
            message: `Security violation: Tool "${tool}" attempted to access credential "${key}" without declaring it in its metadata.`,
          })
        }

        // Check environment first
        const envVal = process.env[key]
        if (envVal) {
          SecretRedactor.register(envVal, key)
          return envVal
        }

        // Check stored secrets
        const store = yield* Effect.promise(() => loadStore())
        if (store[key]?.value) {
          SecretRedactor.register(store[key].value, key)
          return store[key].value
        }

        return yield* new CredentialNotFoundError({
          key,
          message: `Required credential "${key}" for tool "${tool}" was not found in environment or credential store.`,
        })
      }),

      resolveManyForTool: Effect.fn("CredentialBroker.resolveManyForTool")(function* (
        tool: string,
        declaredCredentials: ReadonlyArray<string>,
      ) {
        const store = yield* Effect.promise(() => loadStore())
        const resolved: Record<string, string> = {}

        for (const key of declaredCredentials) {
          const envVal = process.env[key]
          if (envVal) {
            resolved[key] = envVal
            SecretRedactor.register(envVal, key)
          } else if (store[key]?.value) {
            resolved[key] = store[key].value
            SecretRedactor.register(store[key].value, key)
          } else {
            return yield* new CredentialNotFoundError({
              key,
              message: `Required credential "${key}" for tool "${tool}" is missing.`,
            })
          }
        }

        return resolved
      }),
    })
  }),
)

export const defaultLayer = layer
export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node] })
