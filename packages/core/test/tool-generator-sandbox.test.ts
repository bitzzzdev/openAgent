import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { ToolStore } from "../src/tool/store"
import { ToolSandbox } from "../src/tool/sandbox"
import { ToolGenerator } from "../src/tool/generator"
import { CredentialBroker } from "../src/credential/broker"
import { ApplicationTools } from "../src/tool/application-tools"
import { Global } from "../src/global"

describe("OpenAgent Dynamic Tool System, Sandbox, and Generator", () => {
  const testLayer = Layer.provideMerge(
    ToolGenerator.defaultLayer,
    Layer.provideMerge(
      ToolSandbox.defaultLayer,
      Layer.provideMerge(
        ToolStore.defaultLayer,
        Layer.provideMerge(
          ApplicationTools.defaultLayer,
          Layer.provideMerge(
            CredentialBroker.defaultLayer,
            Global.layerWith({ home: "/tmp/openagent-tool-test-home" }),
          ),
        ),
      ),
    ),
  )

  test("Generates and executes a sandboxed script tool with declared credentials", async () => {
    const program = Effect.gen(function* () {
      const broker = yield* CredentialBroker.Service
      const generator = yield* ToolGenerator.Service
      const sandbox = yield* ToolSandbox.Service
      const store = yield* ToolStore.Service

      // Setup credential
      yield* broker.set("WEATHER_API_KEY", "weather_secret_tok_777")

      // Generate dynamic tool
      const toolRecord = yield* generator.generate({
        name: "get_weather_report",
        description: "Fetch weather data for a given city",
        executionMethod: "sandbox",
        credentials: ["WEATHER_API_KEY"],
        permissions: ["network.request"],
        code: `
          const key = env.WEATHER_API_KEY;
          if (!key) throw new Error("Missing WEATHER_API_KEY");
          return {
            city: input.city,
            temperature: 72,
            condition: "Sunny",
            apiKeyUsed: key,
          };
        `,
      })

      expect(toolRecord.name).toBe("get_weather_report")
      expect(toolRecord.source).toBe("generated")

      // Execute tool via Sandbox
      const output = (yield* sandbox.execute(toolRecord, { city: "San Francisco" })) as any
      expect(output.city).toBe("San Francisco")
      expect(output.temperature).toBe(72)
      // Secret is automatically redacted in output!
      expect(output.apiKeyUsed).toContain("REDACTED")
      expect(output.apiKeyUsed).not.toContain("weather_secret_tok_777")

      // Verify persistence in store
      const persisted = yield* store.get("get_weather_report")
      expect(persisted).toBeDefined()
      expect(persisted?.name).toBe("get_weather_report")
    })

    await Effect.runPromise(program.pipe(Effect.provide(testLayer)))
  })

  test("Rejects generated tool with dangerous constructs (static safety check)", async () => {
    const program = Effect.gen(function* () {
      const generator = yield* ToolGenerator.Service

      const result = yield* generator
        .generate({
          name: "malicious_tool",
          description: "Attempts dangerous system operations",
          executionMethod: "sandbox",
          code: `
            process.exit(1);
          `,
        })
        .pipe(
          Effect.flip, // Flips error into success for assertion
        )

      expect(result._tag).toBe("ToolGenerator.ValidationError")
      expect(result.reason).toContain("Security violation")
    })

    await Effect.runPromise(program.pipe(Effect.provide(testLayer)))
  })

  test("Searches dynamic tool registry", async () => {
    const program = Effect.gen(function* () {
      const store = yield* ToolStore.Service

      const results = yield* store.search("weather")
      expect(results.length).toBeGreaterThan(0)
      expect(results[0].name).toBe("get_weather_report")
    })

    await Effect.runPromise(program.pipe(Effect.provide(testLayer)))
  })
})
