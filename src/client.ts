import type { DesiAgentClient } from "@ugm/desiagent";
import { resolveConfig, type CliConfig } from "./config.js";

export type ClientWithConfig = {
  client: DesiAgentClient;
  config: CliConfig;
};

export async function createClient(overrides: Partial<CliConfig>): Promise<ClientWithConfig> {
  const config = resolveConfig(overrides);
  const { setupDesiAgent } = await import("@ugm/desiagent");
  const client = await setupDesiAgent({
    llmProvider: config.provider as "openai" | "openrouter" | "ollama",
    modelName: config.model,
    openaiApiKey: process.env.OPENAI_API_KEY,
    openrouterApiKey: process.env.OPENROUTER_API_KEY,
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
    databasePath: config.databasePath,
    logLevel: config.logLevel as "debug" | "info" | "warn" | "error" | "silent",
  });

  return { client, config };
}
