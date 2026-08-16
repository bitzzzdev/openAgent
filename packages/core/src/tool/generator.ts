export * as ToolGenerator from "./generator"

import { Context, Effect, Layer, Schema } from "effect"
import { ToolDefinitionRecord, type ToolDefinitionRecordType } from "./metadata"
import { ToolStore } from "./store"
import { ToolSandbox } from "./sandbox"
import { DynamicTool } from "./dynamic-tool"
import { ApplicationTools } from "./application-tools"
import { makeGlobalNode } from "../effect/app-node"

export class ToolValidationError extends Schema.TaggedErrorClass<ToolValidationError>()("ToolGenerator.ValidationError", {
  tool: Schema.String,
  reason: Schema.String,
}) {}

export interface GenerateInput {
  readonly name: string
  readonly description: string
  readonly version?: string
  readonly source?: "generated" | "installed"
  readonly executionMethod?: "http" | "sandbox"
  readonly credentials?: string[]
  readonly permissions?: string[]
  readonly inputSchema?: unknown
  readonly outputSchema?: unknown
  readonly code?: string
  readonly endpoint?: string
  readonly method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH"
  readonly headers?: Record<string, string>
  readonly bodyTemplate?: string
  readonly testInput?: unknown
}

export interface Interface {
  readonly generate: (
    input: GenerateInput,
  ) => Effect.Effect<ToolDefinitionRecord, ToolValidationError>
  readonly loadAll: () => Effect.Effect<number>
}

export class Service extends Context.Service<Service, Interface>()("@openagent/ToolGenerator") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ToolStore.Service
    const sandbox = yield* ToolSandbox.Service
    const applications = yield* ApplicationTools.Service

    const validate = (input: GenerateInput): Effect.Effect<void, ToolValidationError> =>
      Effect.gen(function* () {
        if (!input.name || !/^[a-zA-Z0-9_\-\.]+$/.test(input.name)) {
          return yield* new ToolValidationError({
            tool: input.name ?? "unknown",
            reason: `Invalid tool name "${input.name}". Must contain only letters, digits, _, -, .`,
          })
        }

        if (!input.description || input.description.trim().length < 5) {
          return yield* new ToolValidationError({
            tool: input.name,
            reason: `Tool description must be at least 5 characters long.`,
          })
        }

        const method = input.executionMethod ?? (input.endpoint ? "http" : "sandbox")

        if (method === "http") {
          if (!input.endpoint || (!input.endpoint.startsWith("http://") && !input.endpoint.startsWith("https://"))) {
            return yield* new ToolValidationError({
              tool: input.name,
              reason: `HTTP tool must specify a valid http:// or https:// endpoint.`,
            })
          }
        } else if (method === "sandbox") {
          if (!input.code || input.code.trim().length === 0) {
            return yield* new ToolValidationError({
              tool: input.name,
              reason: `Sandboxed tool must include implementation code.`,
            })
          }

          // Static checks for dangerous constructs
          const forbidden = ["process.exit", "require('child_process')", 'require("child_process")', "rmdirSync", "unlinkSync"]
          for (const pattern of forbidden) {
            if (input.code.includes(pattern)) {
              return yield* new ToolValidationError({
                tool: input.name,
                reason: `Security violation: Disallowed pattern "${pattern}" in generated tool code.`,
              })
            }
          }
        }
      })

    const registerLive = (record: ToolDefinitionRecord) =>
      Effect.gen(function* () {
        if (!record.enabled) return
        const tool = DynamicTool.fromRecord(record, sandbox)
        yield* Effect.scoped(applications.register({ [record.name]: tool })).pipe(Effect.ignore)
      })

    return Service.of({
      generate: Effect.fn("ToolGenerator.generate")(function* (input: GenerateInput) {
        yield* validate(input)

        const record = new ToolDefinitionRecord({
          name: input.name,
          description: input.description,
          version: input.version ?? "1.0.0",
          source: input.source ?? "generated",
          executionMethod: input.executionMethod ?? (input.endpoint ? "http" : "sandbox"),
          credentials: input.credentials ?? [],
          permissions: input.permissions ?? (input.endpoint ? ["network.request"] : []),
          inputSchema: input.inputSchema ?? { type: "object" },
          outputSchema: input.outputSchema ?? { type: "object" },
          code: input.code,
          endpoint: input.endpoint,
          method: input.method,
          headers: input.headers,
          bodyTemplate: input.bodyTemplate,
          enabled: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })

        // Optional Sandbox test execution if testInput provided
        if (input.testInput !== undefined) {
          yield* sandbox
            .execute(record, input.testInput)
            .pipe(
              Effect.mapError(
                (err) =>
                  new ToolValidationError({
                    tool: input.name,
                    reason: `Sandbox validation test failed: ${err.message}`,
                  }),
              ),
            )
        }

        // Save to persistent store
        const saved = yield* store.save(record)

        // Register to live runtime
        yield* registerLive(saved)

        return saved
      }),

      loadAll: Effect.fn("ToolGenerator.loadAll")(function* () {
        const stored = yield* store.list()
        let count = 0
        for (const record of stored) {
          if (record.enabled) {
            yield* registerLive(record)
            count++
          }
        }
        return count
      }),
    })
  }),
)

export const defaultLayer = layer
export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [ToolStore.node, ToolSandbox.node, ApplicationTools.node],
})
