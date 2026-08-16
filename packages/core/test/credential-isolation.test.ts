import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { SecretRedactor } from "../src/credential/redactor"
import { CredentialBroker } from "../src/credential/broker"
import { Global } from "../src/global"

describe("OpenAgent Credential Manager & Isolation", () => {
  test("SecretRedactor masks registered secrets in plain text", () => {
    SecretRedactor.register("super_secret_lin_token_9999", "LINEAR_TOKEN")

    const sample = "Connecting to API using super_secret_lin_token_9999 for request"
    const redacted = SecretRedactor.redact(sample)

    expect(redacted).not.toContain("super_secret_lin_token_9999")
    expect(redacted).toContain("[REDACTED:LINEAR_TOKEN]")
  })

  test("SecretRedactor automatically redacts common token patterns", () => {
    const bearerSample = "Authorization: Bearer mySecretToken1234567890abcdef"
    const redacted = SecretRedactor.redact(bearerSample)

    expect(redacted).not.toContain("mySecretToken1234567890abcdef")
    expect(redacted).toContain("Bearer [REDACTED]")
  })

  test("SecretRedactor redacts nested objects and sensitive keys", () => {
    const data = {
      user: "alice",
      api_key: "raw_api_secret_key_value",
      nested: {
        githubToken: "ghp_123456789012345678901234567890123456",
        message: "hello world",
      },
    }

    const redacted = SecretRedactor.redactObject(data)
    expect(redacted.api_key).toBe("[REDACTED]")
    expect(redacted.nested.githubToken).toBe("[REDACTED]")
    expect(redacted.user).toBe("alice")
    expect(redacted.nested.message).toBe("hello world")
  })

  test("CredentialBroker enforces strict credential isolation per tool", async () => {
    const testLayer = Layer.provideMerge(
      CredentialBroker.defaultLayer,
      Global.layerWith({ home: "/tmp/openagent-test-home" }),
    )

    const program = Effect.gen(function* () {
      const broker = yield* CredentialBroker.Service

      // Save credentials in broker
      yield* broker.set("CUSTOM_API_KEY_A", "secret_key_a_val_12345")
      yield* broker.set("CUSTOM_API_KEY_B", "secret_key_b_val_98765")

      // Tool 1: Declared CUSTOM_API_KEY_A only
      const tool1Name = "service_tool_a"
      const tool1Declared = ["CUSTOM_API_KEY_A"]

      // Tool 1 can access CUSTOM_API_KEY_A
      const token = yield* broker.resolveForTool(tool1Name, "CUSTOM_API_KEY_A", tool1Declared)
      expect(token).toBe("secret_key_a_val_12345")

      // Tool 1 ATTEMPTS to access CUSTOM_API_KEY_B without declaring it -> MUST FAIL!
      const unauthorizedAccess = yield* broker
        .resolveForTool(tool1Name, "CUSTOM_API_KEY_B", tool1Declared)
        .pipe(
          Effect.flip, // flips failure into success for assertion
        )

      expect(unauthorizedAccess._tag).toBe("CredentialBroker.UnauthorizedAccessError")

      // Metadata listing does NOT expose raw values
      const metadata = yield* broker.list()
      const item = metadata.find((m) => m.key === "CUSTOM_API_KEY_A")
      expect(item).toBeDefined()
      expect(item?.exists).toBe(true)
      expect((item as any).value).toBeUndefined()
    })

    await Effect.runPromise(program.pipe(Effect.provide(testLayer)))
  })
})
