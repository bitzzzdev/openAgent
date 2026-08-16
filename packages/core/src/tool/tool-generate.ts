export * as ToolGenerateTool from "./tool-generate"

import { ToolFailure } from "@opencode-ai/llm"
import { Effect, Layer, Schema } from "effect"
import { makeLocationNode } from "../effect/app-node"
import { PermissionV2 } from "../permission"
import { ToolGenerator } from "./generator"
import { ToolRegistry } from "./registry"
import { Tool } from "./tool"
import { Tools } from "./tools"

export const name = "tool_generate"

export const Input = Schema.Struct({
  name: Schema.String.annotate({ description: "Unique name for the tool (e.g. 'linear_search_issues', 'docker_ps')" }),
  description: Schema.String.annotate({ description: "Clear explanation of what the tool does and when to use it" }),
  executionMethod: Schema.Literals(["http", "sandbox"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("http" as const)),
    Schema.annotate({ description: "Execution strategy: 'http' for REST/GraphQL APIs, 'sandbox' for JS/TS code" }),
  ),
  endpoint: Schema.optional(Schema.String).annotate({ description: "URL endpoint for HTTP execution (supports {param} interpolation)" }),
  method: Schema.optional(Schema.Literals(["GET", "POST", "PUT", "DELETE", "PATCH"])).annotate({ description: "HTTP method" }),
  headers: Schema.optional(Schema.Record(Schema.String, Schema.String)).annotate({ description: "HTTP request headers (e.g. { 'Authorization': 'Bearer $LINEAR_API_KEY' })" }),
  bodyTemplate: Schema.optional(Schema.String).annotate({ description: "HTTP request body JSON string template with placeholders" }),
  code: Schema.optional(Schema.String).annotate({ description: "Sandboxed JavaScript/TypeScript code for custom script execution" }),
  credentials: Schema.optional(Schema.Array(Schema.String)).annotate({ description: "Required credential names (e.g. ['LINEAR_API_KEY', 'GITHUB_TOKEN'])" }),
  permissions: Schema.optional(Schema.Array(Schema.String)).annotate({ description: "Required permissions (e.g. ['network.request'])" }),
  inputSchema: Schema.optional(Schema.Unknown).annotate({ description: "JSON schema for the tool input arguments" }),
  outputSchema: Schema.optional(Schema.Unknown).annotate({ description: "JSON schema for the tool output" }),
  testInput: Schema.optional(Schema.Unknown).annotate({ description: "Optional test input to validate execution in sandbox" }),
})

export const Output = Schema.Struct({
  success: Schema.Boolean,
  toolName: Schema.String,
  description: Schema.String,
  credentials: Schema.Array(Schema.String),
  message: Schema.String,
})
export type Output = typeof Output.Type

export const toModelOutput = (output: Output) => JSON.stringify(output, null, 2)

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service
    const permission = yield* PermissionV2.Service
    const generator = yield* ToolGenerator.Service

    yield* tools
      .register({
        [name]: Tool.make({
          description:
            "Dynamically create, validate, and register a new persistent tool for OpenAgent. Use this when you encounter a task requiring an external API, CLI, or service that has no existing built-in tool.",
          input: Input,
          output: Output,
          toModelOutput: ({ output }) => [{ type: "text", text: toModelOutput(output) }],
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission
                .assert({
                  action: "tool.generate",
                  resources: [input.name],
                  save: [input.name],
                  sessionID: context.sessionID,
                  agent: context.agent,
                  source: { type: "tool", messageID: context.assistantMessageID, callID: context.toolCallID },
                })
                .pipe(
                  Effect.mapError(
                    (err) =>
                      new ToolFailure({
                        message: `Permission denied for tool generation: ${err.message}`,
                      }),
                  ),
                )

              const record = yield* generator
                .generate({
                  name: input.name,
                  description: input.description,
                  executionMethod: input.executionMethod,
                  endpoint: input.endpoint,
                  method: input.method,
                  headers: input.headers,
                  bodyTemplate: input.bodyTemplate,
                  code: input.code,
                  credentials: input.credentials ? [...input.credentials] : undefined,
                  permissions: input.permissions ? [...input.permissions] : undefined,
                  inputSchema: input.inputSchema,
                  outputSchema: input.outputSchema,
                  testInput: input.testInput,
                })
                .pipe(
                  Effect.mapError(
                    (err) =>
                      new ToolFailure({
                        message: `Failed to generate and register tool "${input.name}": ${err.reason}`,
                      }),
                  ),
                )

              return {
                success: true,
                toolName: record.name,
                description: record.description,
                credentials: [...record.credentials],
                message: `Tool "${record.name}" was successfully validated, tested, and registered in OpenAgent. It is now ready for use.`,
              }
            }),
        }),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/tool-generate",
  layer,
  deps: [ToolRegistry.node, PermissionV2.node, ToolGenerator.node],
})
