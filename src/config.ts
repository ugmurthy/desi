import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type CliConfig = {
  provider: string;
  model: string;
  agent: string;
  temperature: number;
  databasePath: string;
  logLevel: string;
  enableAliases: boolean;
};

const DEFAULT_CONFIG: CliConfig = {
  provider: "openrouter",
  model: "google/gemini-2.5-flash-lite-preview-09-2025",
  agent: "DecomposerV8",
  temperature: 0.7,
  databasePath: "~/.desiAgent/data/agent.db",
  logLevel: "info",
  enableAliases: true,
};

const CONFIG_TEMPLATE: Omit<CliConfig, "enableAliases"> = {
  provider: DEFAULT_CONFIG.provider,
  model: DEFAULT_CONFIG.model,
  agent: DEFAULT_CONFIG.agent,
  temperature: DEFAULT_CONFIG.temperature,
  databasePath: DEFAULT_CONFIG.databasePath,
  logLevel: DEFAULT_CONFIG.logLevel,
};

const CONFIG_RELATIVE_PATH = path.join(".desiAgent", "cli.json");

export const CONFIG_PATH = path.join(os.homedir(), CONFIG_RELATIVE_PATH);

const SUPPORTED_KEYS = new Set<keyof CliConfig>([
  "provider",
  "model",
  "agent",
  "temperature",
  "databasePath",
  "logLevel",
  "enableAliases",
]);

type PartialConfig = Partial<CliConfig>;

function pruneUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
  return Object.fromEntries(entries) as Partial<T>;
}

export function getDefaultConfig(): CliConfig {
  return { ...DEFAULT_CONFIG };
}

export function getConfigPath(): string {
  return CONFIG_PATH;
}

export function expandPath(value: string): string {
  if (value.startsWith("~/")) {
    return path.join(os.homedir(), value.slice(2));
  }

  return value;
}

export function readConfigFile(): PartialConfig {
  if (!fs.existsSync(CONFIG_PATH)) {
    return {};
  }

  const raw = fs.readFileSync(CONFIG_PATH, "utf8");
  const parsed = JSON.parse(raw) as PartialConfig;
  return parsed ?? {};
}

export function ensureConfigDir(): void {
  const configDir = path.dirname(CONFIG_PATH);
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }
}

export function initConfigFile(): { created: boolean; path: string } {
  ensureConfigDir();
  if (fs.existsSync(CONFIG_PATH)) {
    return { created: false, path: CONFIG_PATH };
  }

  fs.writeFileSync(CONFIG_PATH, JSON.stringify(CONFIG_TEMPLATE, null, 2));
  return { created: true, path: CONFIG_PATH };
}

export function writeConfigFile(update: PartialConfig): void {
  ensureConfigDir();
  const current = readConfigFile();
  const next = { ...current, ...update };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
}

export function isSupportedKey(key: string): key is keyof CliConfig {
  return SUPPORTED_KEYS.has(key as keyof CliConfig);
}

export function parseEnvConfig(env: NodeJS.ProcessEnv): PartialConfig {
  return pruneUndefined({
    provider: env.DESI_DEFAULT_PROVIDER,
    model: env.DESI_DEFAULT_MODEL,
    agent: env.DESI_DEFAULT_AGENT,
    temperature: env.DESI_DEFAULT_TEMPERATURE
      ? Number(env.DESI_DEFAULT_TEMPERATURE)
      : undefined,
    databasePath: env.DESI_DATABASE_PATH,
    logLevel: env.DESI_LOG_LEVEL,
  });
}

export function resolveConfig(
  overrides: PartialConfig = {},
  env: NodeJS.ProcessEnv = process.env,
): CliConfig {
  const envConfig = parseEnvConfig(env);
  const fileConfig = readConfigFile();

  const merged: CliConfig = {
    ...DEFAULT_CONFIG,
    ...fileConfig,
    ...envConfig,
    ...pruneUndefined(overrides),
  };

  return {
    ...merged,
    databasePath: expandPath(merged.databasePath),
  };
}

export function parseValue(key: keyof CliConfig, value: string): CliConfig[keyof CliConfig] {
  if (key === "temperature") {
    const parsed = Number(value);
    if (Number.isNaN(parsed)) {
      throw new Error("temperature must be a number");
    }
    return parsed;
  }

  if (key === "enableAliases") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") {
      return true;
    }
    if (normalized === "false") {
      return false;
    }
    throw new Error("enableAliases must be true or false");
  }

  return value;
}
