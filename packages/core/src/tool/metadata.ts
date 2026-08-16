export * as ToolMetadata from "./metadata"

import { DateTime, Effect, Schema } from "effect"

export const Source = Schema.Literals(["builtin", "installed", "generated", "mcp"])
export type Source = typeof Source.Type

export const ExecutionMethod = Schema.Literals(["builtin", "sandbox", "process", "http", "mcp"])
export type ExecutionMethod = typeof ExecutionMethod.Type

export class ToolDefinitionRecord extends Schema.Class<ToolDefinitionRecord>("ToolDefinitionRecord")({
  name: Schema.String,
  description: Schema.String,
  version: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed("1.0.0"))),
  source: Source,
  executionMethod: ExecutionMethod,
  credentials: Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([] as readonly string[]))),
  permissions: Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([] as readonly string[]))),
  inputSchema: Schema.Unknown,
  outputSchema: Schema.Unknown,
  code: Schema.optional(Schema.String),
  endpoint: Schema.optional(Schema.String),
  method: Schema.optional(Schema.Literals(["GET", "POST", "PUT", "DELETE", "PATCH"])),
  headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  bodyTemplate: Schema.optional(Schema.String),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  createdAt: Schema.Number.pipe(
    Schema.withDecodingDefault(DateTime.nowAsDate.pipe(Effect.map((d) => d.getTime()))),
  ),
  updatedAt: Schema.Number.pipe(
    Schema.withDecodingDefault(DateTime.nowAsDate.pipe(Effect.map((d) => d.getTime()))),
  ),
}) {}

export type ToolDefinitionRecordType = typeof ToolDefinitionRecord.Type
