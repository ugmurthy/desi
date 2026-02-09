#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  getConfigPath,
  initConfigFile,
  isSupportedKey,
  parseValue,
  resolveConfig,
  writeConfigFile,
  type CliConfig,
} from "./config";
import { initDatabase } from "./db";

type CommandHandler = (args: string[]) => void | Promise<void>;

const COMMANDS: Record<string, CommandHandler> = {
  "config:init": handleConfigInit,
  "config:get": handleConfigGet,
  "config:set": handleConfigSet,
  "db:init": handleDbInit,
};

function exitWithError(message: string): never {
  console.error(message);
  process.exit(1);
}

async function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => {
      resolve(data.trim());
    });
    process.stdin.on("error", reject);
  });
}

function parseConfigOverrides(args: string[]): { overrides: Partial<CliConfig>; remaining: string[] } {
  const overrides: Partial<CliConfig> = {};
  const remaining: string[] = [];
  const possibleFlags = new Set([
    "--provider",
    "--model",
    "--agent",
    "--temperature",
    "--database",
    "--log-level",
  ]);
  for (let index = 0; index < args.length; index += 1) {
    const current = args[index];
    if (!possibleFlags.has(current)) {
      remaining.push(current);
      continue;
    }
    const value = args[index + 1];
    if (!value) {
      continue;
    }
    switch (current) {
      case "--provider":
        overrides.provider = value;
        break;
      case "--model":
        overrides.model = value;
        break;
      case "--agent":
        overrides.agent = value;
        break;
      case "--temperature":
        overrides.temperature = Number(value);
        break;
      case "--database":
        overrides.databasePath = value;
        break;
      case "--log-level":
        overrides.logLevel = value;
        break;
      default:
        break;
    }
    index += 1;
  }

  return { overrides, remaining };
}

function handleConfigInit(): void {
  const result = initConfigFile();
  if (result.created) {
    console.log(`Created config at ${result.path}`);
    return;
  }
  console.log(`Config already exists at ${result.path}`);
}

function handleConfigGet(args: string[]): void {
  const { overrides, remaining } = parseConfigOverrides(args);
  const resolved = resolveConfig(overrides);
  const key = remaining[0];
  if (key) {
    if (!isSupportedKey(key)) {
      exitWithError(`Unsupported key: ${key}`);
    }
    const value = resolved[key as keyof CliConfig];
    console.log(typeof value === "string" ? value : String(value));
    return;
  }
  console.log(JSON.stringify(resolved, null, 2));
}

function handleConfigSet(args: string[]): void {
  const key = args[0];
  const value = args[1];
  if (!key || !value) {
    exitWithError("Usage: desicli config set <key> <value>");
  }
  if (!isSupportedKey(key)) {
    exitWithError(`Unsupported key: ${key}`);
  }
  const typedKey = key as keyof CliConfig;
  const parsed = parseValue(typedKey, value);
  writeConfigFile({ [typedKey]: parsed });
  console.log(`Updated ${key} in ${getConfigPath()}`);
}

function resolveDatabasePath(overrides: Partial<CliConfig>): string {
  return resolveConfig(overrides).databasePath;
}

function ensureDatabaseDir(databasePath: string): void {
  const dir = path.dirname(databasePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function handleDbInit(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const force = args.includes("--force");
  const databasePath = resolveDatabasePath(overrides);
  ensureDatabaseDir(databasePath);
  const report = await initDatabase(databasePath, { force });
  console.log(
    `Initialized database at ${databasePath} (tables: ${report.tables}, views: ${report.views}, agents: ${report.agents})`,
  );
}

async function ensureDatabaseInitialized(
  argv: string[],
  overrides: Partial<CliConfig>,
): Promise<void> {
  const databasePath = resolveDatabasePath(overrides);
  if (fs.existsSync(databasePath)) {
    return;
  }

  const autoInit = argv.includes("--init-db");
  if (autoInit) {
    await handleDbInit(["--database", databasePath, "--init-db"]);
    return;
  }

  if (!process.stdin.isTTY) {
    exitWithError(
      `Database not found at ${databasePath}. Re-run with --init-db to initialize automatically.`,
    );
  }

  console.log(`Database not found at ${databasePath}. Initialize now? (y/N)`);
  const response = (await readStdin()).toLowerCase();
  if (response === "y" || response === "yes") {
    await handleDbInit(["--database", databasePath, "--init-db"]);
    return;
  }

  exitWithError("Database initialization cancelled.");
}

async function dispatch(argv: string[]): Promise<void> {
  const [command, subcommand, ...rest] = argv;
  if (!command) {
    exitWithError("Usage: desicli <command>");
  }
  const key = subcommand ? `${command}:${subcommand}` : command;
  const handler = COMMANDS[key];
  if (!handler) {
    exitWithError(`Unknown command: ${command} ${subcommand ?? ""}`.trim());
  }

  if (!(command === "config" || key === "db:init")) {
    const { overrides } = parseConfigOverrides(rest);
    await ensureDatabaseInitialized(argv, overrides);
  }

  await handler(rest);
}

dispatch(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  exitWithError(message);
});
