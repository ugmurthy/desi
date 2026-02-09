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
import { createClient } from "./client";
import { initDatabase } from "./db";

type CommandHandler = (args: string[]) => void | Promise<void>;

const COMMANDS: Record<string, CommandHandler> = {
  "config:init": handleConfigInit,
  "config:get": handleConfigGet,
  "config:set": handleConfigSet,
  "db:init": handleDbInit,
  "plan:create": handlePlanCreate,
  "plan:clarify": handlePlanClarify,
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

function isFlag(value: string | undefined): boolean {
  return Boolean(value && value.startsWith("-"));
}

function getFlagValue(args: string[], flag: string): string | undefined {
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

async function readTextSource(options: {
  flagValue?: string;
  stdinLabel: string;
}): Promise<string> {
  if (options.flagValue) {
    if (!fs.existsSync(options.flagValue)) {
      exitWithError(`File not found: ${options.flagValue}`);
    }
    const content = fs.readFileSync(options.flagValue, "utf8").trim();
    if (!content) {
      exitWithError(`File is empty: ${options.flagValue}`);
    }
    return content;
  }

  if (!process.stdin.isTTY) {
    const content = await readStdin();
    if (!content) {
      exitWithError(`${options.stdinLabel} is empty.`);
    }
    return content;
  }

  exitWithError(
    `${options.stdinLabel} not provided. Use --file <path> or pipe input via stdin.`,
  );
}

async function handlePlanCreate(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const goalFlag = getFlagValue(args, "--goal");
  const fileFlag = getFlagValue(args, "--file");
  const cronSchedule = getFlagValue(args, "--cron");
  const timezone = getFlagValue(args, "--timezone");
  const scheduleActive = getFlagValue(args, "--schedule-active");
  const jsonOutput = args.includes("--json");

  if (goalFlag && fileFlag) {
    exitWithError("Provide only one of --goal or --file.");
  }

  let goalText = "";
  if (goalFlag) {
    goalText = goalFlag.trim();
  } else {
    goalText = await readTextSource({
      flagValue: fileFlag,
      stdinLabel: "Goal",
    });
  }

  if (!goalText) {
    exitWithError("Goal text is required.");
  }

  const { client, config } = await createClient(overrides);
  try {
    const result = await client.dags.createFromGoal({
      goalText,
      agentName: config.agent,
      temperature: config.temperature,
      cronSchedule: cronSchedule?.trim() || undefined,
      timezone: timezone?.trim() || undefined,
      scheduleActive: scheduleActive ? scheduleActive === "true" : undefined,
    });

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (result.status === "clarification_required") {
      console.log("DAG requires clarification.");
      console.log(`dagId: ${result.dagId}`);
      console.log(`clarificationQuery: ${result.clarificationQuery}`);
      console.log(`Next: desicli plan clarify ${result.dagId} --file <response.txt>`);
      return;
    }

    if (result.status === "success") {
      console.log(`DAG created with ID: ${result.dagId}`);
      return;
    }

    exitWithError(`DAG planning failed with status: ${result.status}`);
  } finally {
    await client.shutdown();
  }
}

async function handlePlanClarify(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const dagId = remaining[0];
  const fileFlag = getFlagValue(args, "--file");

  if (!dagId || isFlag(dagId)) {
    exitWithError("Usage: desicli plan clarify <dagId> [--file <path>] [--json]");
  }

  const userResponse = await readTextSource({
    flagValue: fileFlag,
    stdinLabel: "Clarification response",
  });

  const { client } = await createClient(overrides);
  try {
    const result = await client.dags.resumeFromClarification(dagId, userResponse);
    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (result.status === "clarification_required") {
      console.log(`DAG still requires clarification.`);
      console.log(`dagId: ${result.dagId}`);
      console.log(`clarificationQuery: ${result.clarificationQuery}`);
      console.log(`Next: desicli plan clarify ${result.dagId} --file <response.txt>`);
      return;
    }

    if (result.status === "success") {
      console.log(`DAG updated with ID: ${result.dagId}`);
      return;
    }

    exitWithError(`DAG clarification failed with status: ${result.status}`);
  } finally {
    await client.shutdown();
  }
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
