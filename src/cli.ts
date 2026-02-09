#!/usr/bin/env node
import {
  getConfigPath,
  initConfigFile,
  isSupportedKey,
  parseValue,
  resolveConfig,
  writeConfigFile,
  type CliConfig,
} from "./config";

type CommandHandler = (args: string[]) => void;

const COMMANDS: Record<string, CommandHandler> = {
  "config:init": handleConfigInit,
  "config:get": handleConfigGet,
  "config:set": handleConfigSet,
};

function exitWithError(message: string): void {
  console.error(message);
  process.exit(1);
}

function getArgValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) {
    return undefined;
  }
  return args[index + 1];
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

function dispatch(argv: string[]): void {
  const [command, subcommand, ...rest] = argv;
  if (!command) {
    exitWithError("Usage: desicli <command>");
  }
  const key = subcommand ? `${command}:${subcommand}` : command;
  const handler = COMMANDS[key];
  if (!handler) {
    exitWithError(`Unknown command: ${command} ${subcommand ?? ""}`.trim());
  }
  handler(rest);
}

dispatch(process.argv.slice(2));
