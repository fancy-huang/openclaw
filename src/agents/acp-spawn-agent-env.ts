import type { OpenClawConfig } from "../config/config.js";
import { resolveAgentEffectiveModelPrimary } from "./agent-scope.js";
import { PROVIDER_ENV_API_KEY_CANDIDATES } from "./model-auth-env-vars.js";
import { isNonSecretApiKeyMarker } from "./model-auth-markers.js";
import { getCustomProviderApiKey } from "./model-auth.js";
import { normalizeProviderId } from "./model-selection.js";
import { splitModelRef } from "./subagent-spawn.js";

/**
 * Resolve per-agent env overrides for the ACP-spawned CC process.
 * Extracts the target agent's provider API key and baseUrl from config
 * so the spawned process gets the correct credentials instead of
 * inheriting potentially polluted process.env values.
 */
export function resolveAcpSpawnAgentEnv(params: {
  cfg: OpenClawConfig;
  agentId: string;
}): Record<string, string> | undefined {
  const modelRef = resolveAgentEffectiveModelPrimary(params.cfg, params.agentId);
  if (!modelRef) {
    return undefined;
  }
  const { provider } = splitModelRef(modelRef);
  if (!provider) {
    return undefined;
  }
  const normalizedProvider = normalizeProviderId(provider);
  const apiKey = getCustomProviderApiKey(params.cfg, normalizedProvider);
  if (!apiKey || isNonSecretApiKeyMarker(apiKey)) {
    return undefined;
  }
  const candidates = PROVIDER_ENV_API_KEY_CANDIDATES[normalizedProvider];
  if (!candidates?.length) {
    return undefined;
  }
  // Inject the API key into ALL candidate env var names for this provider.
  // Auth resolution checks candidates in priority order and returns the first
  // populated key, so a stale higher-priority variable in process.env would
  // beat a single lower-priority injection.
  const env: Record<string, string> = {};
  for (const candidate of candidates) {
    env[candidate] = apiKey;
  }
  const providers = params.cfg.models?.providers ?? {};
  const providerConfig =
    providers[provider] ?? providers[normalizedProvider] ?? providers[provider.toLowerCase()];
  if (providerConfig && typeof providerConfig.baseUrl === "string" && providerConfig.baseUrl) {
    // Derive base URL env var from the first candidate (highest priority).
    const baseUrlEnvName = `${candidates[0].replace(/_API_KEY$|_OAUTH_TOKEN$|_TOKEN$/, "")}_BASE_URL`;
    env[baseUrlEnvName] = providerConfig.baseUrl;
  }
  return env;
}
