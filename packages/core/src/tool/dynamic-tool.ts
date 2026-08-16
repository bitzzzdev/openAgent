export * as DynamicTool from "./dynamic-tool"

import { Effect, Schema } from "effect"
import { Tool } from "./tool"
import { ToolDefinitionRecord } from "./metadata"
import { ToolSandbox } from "./sandbox"

export function fromRecord(
  record: ToolDefinitionRecord,
  sandbox: ToolSandbox.Interface,
): Tool.AnyTool {
  return Tool.make({
    description: record.description,
    input: Schema.Unknown,
    output: Schema.Unknown,
    execute: (input: unknown) => {
      return sandbox.execute(record, input).pipe(
        Effect.mapError((failure) => failure),
      )
    },
  })
}
