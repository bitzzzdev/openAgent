export * as ToolMetadata from "./metadata"

import { Schema } from "effect"

export const Source = Schema.Literals(["builtin", "installed", "generated", "mcp"])
export type Source = typeof Source.Type

export const ExecutionMethod = Schema.Literals(["builtin", "sandbox", "process", "http", "mcp"])
export type ExecutionMethod = typeof ExecutionMethod.Type

export class ToolDefinitionRecord extends Schema.Class<ToolDefinitionRecord>("ToolDefinitionRecord")({
  name: Schema.String,
  description: Schema.String,
  version: Schema.String.pipe(Schema.withDecodingDefault(() => "1.0.0")),
  source: Source,
  executionMethod: ExecutionMethod,
  credentials: Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(() => [])),
  permissions: Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(() => [])),
  inputSchema: Schema.Unknown,
  outputSchema: Schema.Unknown,
  code: Schema.optional(Schema.String),
  endpoint: Schema.optional(Schema.String),
  method: Schema.optional(Schema.Literals(["GET", "POST", "PUT", "DELETE", "PATCH"])),
  headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  bodyTemplate: Schema.optional(Schema.String),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(() => true)),
  createdAt: Schema.Number.pipe(Schema.withDecodingDefault(() => Date.now())),
  updatedAt: Schema.Number.pipe(Schema.withDecodingDefault(() => Date.now())),
}) {}

export type ToolDefinitionRecordType = typeof ToolDefinitionRecord.Type
