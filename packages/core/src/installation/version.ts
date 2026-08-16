declare global {
  const OPENAGENT_VERSION: string
  const OPENCODE_VERSION: string
  const OPENAGENT_CHANNEL: string
  const OPENCODE_CHANNEL: string
}

export const InstallationVersion =
  typeof OPENAGENT_VERSION === "string"
    ? OPENAGENT_VERSION
    : typeof OPENCODE_VERSION === "string"
      ? OPENCODE_VERSION
      : "1.0.0"
export const InstallationChannel =
  typeof OPENAGENT_CHANNEL === "string"
    ? OPENAGENT_CHANNEL
    : typeof OPENCODE_CHANNEL === "string"
      ? OPENCODE_CHANNEL
      : "local"
export const InstallationLocal = InstallationChannel === "local"
