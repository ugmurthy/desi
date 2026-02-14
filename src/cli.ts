#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getConfigPath,
  initConfigFile,
  isSupportedKey,
  parseValue,
  resolveConfig,
  writeConfigFile,
  type CliConfig,
} from "./config.js";
import { createClient } from "./client.js";
import { initDatabase } from "./db.js";

type CommandHandler = (args: string[]) => void | Promise<void>;
const symbols: Record<string, string> = {
          writeFile: '📄',
          readFile: '📖',
          inference: '✨',
          webSearch: '🔎',
          fetchURLs: '🌐',
          readEmail: '📧',
          sendEmail: '✉️',
        };
const COMMANDS: Record<string, CommandHandler> = {
  "config:init": handleConfigInit,
  "config:get": handleConfigGet,
  "config:set": handleConfigSet,
  "db:init": handleDbInit,
  "create": handlePlanCreate,
  "exec": handlePlanExec,
  "run": handlePlanExec,
  "clarify": handlePlanClarify,
  "plan:create": handlePlanCreate,
  "plan:exec": handlePlanExec,
  "plan:run": handlePlanExec,
  "plan:clarify": handlePlanClarify,
  "plan:list": handlePlanList,
  "plan:show": handlePlanShow,
  "start": handleExecStart,
  "resume": handleExecResume,
  "monitor": handleExecMonitor,
  "steps": handleExecSteps,
  "exec:start": handleExecStart,
  "exec:resume": handleExecResume,
  "exec:monitor": handleExecMonitor,
  "exec:list": handleExecList,
  "exec:show": handleExecShow,
  "exec:steps": handleExecSteps,
  "agents:list": handleAgentsList,
  "artifacts:list": handleArtifactsList,
  "artifacts:get": handleArtifactsGet,
  "results:view": handleResultsView,
};

const ALIASES_FLAG = "  --aliases <true|false>                 Enable or disable top-level aliases";
const DATABASE_FLAG = "  --database <path>                      Database file path";
const JSON_FLAG = "  --json                                 Machine-readable JSON output";
const INIT_DB_FLAG = "  --init-db                              Auto-initialize database if missing";
const HELP_FLAG = "  --help                                 Show this help message";

const CONFIG_OVERRIDE_FLAGS = [
  "  --provider <openai|openrouter|ollama>  LLM provider",
  "  --model <model>                        Model name",
  "  --agent <agentName>                    Agent to use",
  "  --temperature <0-2>                    Sampling temperature",
  "  --database <path>                      Database file path",
  "  --log-level <debug|info|warn|error|silent>  Log level",
  ALIASES_FLAG,
];

type CommandHelp = {
  description: string;
  usage: string;
  options?: string[];
  globalFlags?: string[];
  examples?: string[];
};

const COMMAND_HELP: Record<string, CommandHelp> = {
  "plan:create": {
    description: "Create a plan (DAG) from a goal.",
    usage: "desi plan create [options]",
    options: [
      "  --goal <text>                        Goal text",
      "  --file <path>                        Read goal text from file (or stdin if omitted)",
      "  --cron <schedule>                    Cron schedule for the plan",
      "  --timezone <tz>                      Timezone for the cron schedule",
      "  --schedule-active <true|false>       Whether the schedule is active",
    ],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi plan create --goal \"Summarize today's tech news\"",
      "  desi plan create --file goal.txt --cron \"0 9 * * *\" --timezone \"America/Los_Angeles\"",
    ],
  },
  "plan:exec": {
    description: "Create and execute a plan from a goal.",
    usage: "desi plan exec [options]",
    options: [
      "  --goal <text>                        Goal text",
      "  --file <path>                        Read goal text from file (or stdin if omitted)",
      "  --cron <schedule>                    Cron schedule for the plan",
      "  --timezone <tz>                      Timezone for the cron schedule",
      "  --schedule-active <true|false>       Whether the schedule is active",
      "  --raw                                Stream raw execution events",
    ],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi plan exec --goal \"Investigate feature parity\"",
      "  desi plan exec --file goal.txt --raw",
    ],
  },
  "plan:run": {
    description: "Alias for plan exec.",
    usage: "desi plan run [options]",
    options: [
      "  --goal <text>                        Goal text",
      "  --file <path>                        Read goal text from file (or stdin if omitted)",
      "  --cron <schedule>                    Cron schedule for the plan",
      "  --timezone <tz>                      Timezone for the cron schedule",
      "  --schedule-active <true|false>       Whether the schedule is active",
      "  --raw                                Stream raw execution events",
    ],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi plan run --goal \"Investigate feature parity\"",
    ],
  },
  "plan:clarify": {
    description: "Resume a plan requiring clarification.",
    usage: "desi plan clarify <dagId> [options]",
    options: [
      "  --file <path>                        Read clarification response from file (or stdin if omitted)",
    ],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi plan clarify dag_123 --file response.txt",
    ],
  },
  "plan:list": {
    description: "List DAGs.",
    usage: "desi plan list [options]",
    options: [
      "  --status <status>                    Filter by status",
      "  --limit <n>                          Limit results",
      "  --offset <n>                         Offset results",
    ],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi plan list --status completed",
    ],
  },
  "plan:show": {
    description: "Inspect a DAG.",
    usage: "desi plan show <dagId> [options]",
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi plan show dag_123",
    ],
  },
  "exec:start": {
    description: "Execute a DAG.",
    usage: "desi exec start <dagId> [options]",
    options: ["  --raw                                Stream raw execution events"],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi exec start dag_123",
    ],
  },
  "exec:resume": {
    description: "Resume a suspended execution.",
    usage: "desi exec resume <executionId> [options]",
    options: ["  --raw                                Stream raw execution events"],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi exec resume exec_123",
    ],
  },
  "exec:monitor": {
    description: "Stream events for an execution.",
    usage: "desi exec monitor <executionId> [options]",
    options: ["  --raw                                Stream raw execution events"],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi exec monitor exec_123",
    ],
  },
  "exec:list": {
    description: "List executions.",
    usage: "desi exec list [options]",
    options: [
      "  --dag <dagId>                        Filter by DAG id",
      "  --status <status>                    Filter by status",
      "  --limit <n>                          Limit results",
      "  --offset <n>                         Offset results",
    ],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi exec list --status running",
    ],
  },
  "exec:show": {
    description: "Inspect an execution and steps.",
    usage: "desi exec show <executionId> [options]",
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi exec show exec_123",
    ],
  },
  "exec:steps": {
    description: "List sub-steps for an execution.",
    usage: "desi exec steps <executionId> [options]",
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi exec steps exec_123",
    ],
  },
  "agents:list": {
    description: "List available agents.",
    usage: "desi agents list [options]",
    options: ["  --name <agentName>                  Show details for a single agent"],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi agents list",
      "  desi agents list --name ralph",
    ],
  },
  "artifacts:list": {
    description: "List artifacts.",
    usage: "desi artifacts list [options]",
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi artifacts list",
    ],
  },
  "artifacts:get": {
    description: "Download an artifact.",
    usage: "desi artifacts get <filename> [options]",
    options: ["  --out <path>                        Output path for the artifact"],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi artifacts get result.json",
      "  desi artifacts get result.json --out /tmp/result.json",
    ],
  },
  "results:view": {
    description: "Display final result for an execution.",
    usage: "desi results view <executionId> [options]",
    options: ["  --out <file>                        Write the result to a file"],
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, JSON_FLAG, INIT_DB_FLAG, HELP_FLAG],
    examples: [
      "  desi results view exec_123",
      "  desi results view exec_123 --out result.txt",
    ],
  },
  "config:init": {
    description: "Write default config template.",
    usage: "desi config init",
    globalFlags: [HELP_FLAG],
    examples: ["  desi config init"],
  },
  "config:get": {
    description: "Print resolved config (or a single key).",
    usage: "desi config get [key]",
    globalFlags: [...CONFIG_OVERRIDE_FLAGS, HELP_FLAG],
    examples: [
      "  desi config get",
      "  desi config get provider",
    ],
  },
  "config:set": {
    description: "Update config value.",
    usage: "desi config set <key> <value>",
    globalFlags: [HELP_FLAG],
    examples: [
      "  desi config set provider openai",
    ],
  },
  "db:init": {
    description: "Initialize the local database.",
    usage: "desi db init [options]",
    options: ["  --force                              Recreate database tables"],
    globalFlags: [DATABASE_FLAG, HELP_FLAG],
    examples: [
      "  desi db init",
      "  desi db init --force",
    ],
  },
};

const ALIAS_COMMAND_KEYS = new Set(["create", "exec", "run", "clarify", "start", "resume", "monitor", "steps"]);

const COMMAND_ALIASES: Record<string, string> = {
  create: "plan:create",
  exec: "plan:exec",
  run: "plan:run",
  clarify: "plan:clarify",
  start: "exec:start",
  resume: "exec:resume",
  monitor: "exec:monitor",
  steps: "exec:steps",
};

function exitWithError(message: string): never {
  console.error(message);
  process.exit(1);
}

function printHelp(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(
    fs.readFileSync(path.join(currentDir, "..", "..", "package.json"), "utf8"),
  );
  console.log(`desi v${pkg.version} — ${pkg.description}

Usage: desi <command> <subcommand> [options]

Commands:
  create                    Alias for plan create
  exec                      Alias for plan exec
  run                       Alias for plan run
  clarify <dagId>           Alias for plan clarify
  plan create               Create a plan (DAG) from a goal
  plan exec                 Create and execute a plan from a goal
  plan run                  Alias for plan exec
  plan clarify <dagId>      Resume a plan requiring clarification
  plan list                 List DAGs
  plan show <dagId>         Inspect a DAG

  start <dagId>             Alias for exec start
  resume <executionId>      Alias for exec resume
  monitor <executionId>     Alias for exec monitor
  steps <executionId>       Alias for exec steps
  exec start <dagId>        Execute a DAG
  exec resume <executionId> Resume a suspended execution
  exec monitor <executionId> Stream events for an execution
  exec list                 List executions
  exec show <executionId>   Inspect an execution and steps
  exec steps <executionId>  List sub-steps for an execution

  agents list               List available agents
  artifacts list            List artifacts
  artifacts get <filename>  Download an artifact

  results view <executionId> Display final result for an execution

  config init               Write default config template
  config get [key]          Print resolved config (or a single key)
  config set <key> <value>  Update config value

  db init                   Initialize the local database

Global Flags:
  --provider <openai|openrouter|ollama>  LLM provider
  --model <model>                        Model name
  --agent <agentName>                    Agent to use
  --temperature <0-2>                    Sampling temperature
  --database <path>                      Database file path
  --log-level <debug|info|warn|error|silent>  Log level
  --aliases <true|false>                 Enable or disable top-level aliases
  --json                                 Machine-readable JSON output
  --init-db                              Auto-initialize database if missing
  --help                                 Show this help message

Examples:
  desi plan exec --goal "Summarize today's tech news"`);
}

function printCommandHelp(commandKey: string): void {
  const help = COMMAND_HELP[commandKey];
  if (!help) {
    exitWithError(`Unknown command: ${commandKey.replace(":", " ")}`);
  }

  const lines: string[] = [];
  lines.push(help.description);
  lines.push("");
  lines.push(`Usage: ${help.usage}`);

  if (help.options && help.options.length > 0) {
    lines.push("");
    lines.push("Options:");
    lines.push(...help.options);
  }

  if (help.globalFlags && help.globalFlags.length > 0) {
    lines.push("");
    lines.push("Global Flags:");
    lines.push(...help.globalFlags);
  }

  if (help.examples && help.examples.length > 0) {
    lines.push("");
    lines.push("Examples:");
    lines.push(...help.examples);
  }

  console.log(lines.join("\n"));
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
    "--aliases",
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
      case "--aliases":
        if (value.toLowerCase() === "true") {
          overrides.enableAliases = true;
          break;
        }
        if (value.toLowerCase() === "false") {
          overrides.enableAliases = false;
          break;
        }
        exitWithError("--aliases must be true or false");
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
    exitWithError("Usage: desi config set <key> <value>");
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
      console.log(`Next: desi plan clarify ${result.dagId} --file <response.txt>`);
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

async function handlePlanExec(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const goalFlag = getFlagValue(args, "--goal");
  const fileFlag = getFlagValue(args, "--file");
  const cronSchedule = getFlagValue(args, "--cron");
  const timezone = getFlagValue(args, "--timezone");
  const scheduleActive = getFlagValue(args, "--schedule-active");
  const rawMode = args.includes("--raw");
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
    const result = await client.dags.createAndExecuteFromGoal({
      goalText,
      agentName: config.agent,
      temperature: config.temperature,
      cronSchedule: cronSchedule?.trim() || undefined,
      timezone: timezone?.trim() || undefined,
      scheduleActive: scheduleActive ? scheduleActive === "true" : undefined,
    });

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    }

    if (result.status === "clarification_required") {
      if (!jsonOutput) {
        const clarificationQuery =
          "clarificationQuery" in result ? result.clarificationQuery : "";
        console.log("DAG requires clarification.");
        console.log(`dagId: ${result.dagId}`);
        if (clarificationQuery) {
          console.log(`clarificationQuery: ${clarificationQuery}`);
        }
        console.log(`Next: desi plan clarify ${result.dagId} --file <response.txt>`);
      }
      return;
    }

    if (result.status === "validation_error") {
      exitWithError(`DAG planning failed with status: ${result.status}`);
    }

    if (!("executionId" in result)) {
      exitWithError(`Unexpected response: ${JSON.stringify(result)}`);
    }

    if (!jsonOutput) {
      console.log(`DAG created: ${result.dagId}`);
      console.log(`Execution started: ${result.executionId}`);
    }

    await monitorExecution(client, result.executionId, {
      rawMode,
      jsonOutput,
    });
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
    exitWithError("Usage: desi plan clarify <dagId> [--file <path>] [--json]");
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
      console.log(`Next: desi plan clarify ${result.dagId} --file <response.txt>`);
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

function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, "Z");
}

async function handlePlanList(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const status = getFlagValue(args, "--status");
  const limit = getFlagValue(args, "--limit");
  const offset = getFlagValue(args, "--offset");

  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (limit) filter.limit = Number(limit);
  if (offset) filter.offset = Number(offset);

  const { client } = await createClient(overrides);
  try {
    const dags = await client.dags.list(filter as any);

    if (jsonOutput) {
      console.log(JSON.stringify(dags, null, 2));
      return;
    }

    if (dags.length === 0) {
      console.log("No plans found.");
      return;
    }

    for (const dag of dags) {
      console.log(`${dag.id}  ${dag.status.padEnd(12)}  ${dag.dagTitle || "(untitled)"}  ${formatDate(dag.createdAt)}`);
    }
  } finally {
    await client.shutdown();
  }
}

async function handlePlanShow(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const dagId = remaining[0];

  if (!dagId || isFlag(dagId)) {
    exitWithError("Usage: desi plan show <dagId>");
  }

  const { client } = await createClient(overrides);
  try {
    const dag = await client.dags.get(dagId);

    if (jsonOutput) {
      console.log(JSON.stringify(dag, null, 2));
      return;
    }

    console.log(`ID:        ${dag.id}`);
    console.log(`Title:     ${dag.dagTitle || "(untitled)"}`);
    console.log(`Status:    ${dag.status}`);
    console.log(`Created:   ${formatDate(dag.createdAt)}`);
    console.log(`Updated:   ${formatDate(dag.updatedAt)}`);

    const meta = dag.metadata;
    if (meta) {
      if (meta.agentName) console.log(`Agent:     ${meta.agentName}`);
      if (meta.cronSchedule) console.log(`Schedule:  ${meta.cronSchedule}`);
      if (meta.scheduleActive != null) console.log(`Active:    ${meta.scheduleActive}`);
      if (meta.timezone) console.log(`Timezone:  ${meta.timezone}`);

      if (meta.result) {
        const result = meta.result;
        if (result.objective) console.log(`Objective: ${result.objective}`);
        if (Array.isArray(result.nodes)) {
          console.log(`Nodes (${result.nodes.length}):`);
          for (const node of result.nodes) {
            const label = node.label || node.taskId || node.id || "";
            const desc = node.description || node.task || "";
            console.log(`  - ${label}${desc ? ": " + desc : ""}`);
          }
        }
        if (Array.isArray(result.edges)) {
          console.log(`Edges (${result.edges.length}):`);
          for (const edge of result.edges) {
            console.log(`  ${edge.from} -> ${edge.to}${edge.condition ? " [" + edge.condition + "]" : ""}`);
          }
        }
      }
    }
  } finally {
    await client.shutdown();
  }
}

// --- US-005: Start and resume executions ---

async function handleExecStart(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const rawMode = args.includes("--raw");
  const dagId = remaining[0];

  if (!dagId || isFlag(dagId)) {
    exitWithError("Usage: desi exec start <dagId> [--raw] [--json]");
  }

  const { client, config } = await createClient(overrides);
  try {
    const result = await client.dags.execute(dagId, {
      provider: config.provider,
      model: config.model,
    });

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Execution started: ${result.id}`);
      console.log(`Status: ${result.status}`);
    }

    await monitorExecution(client, result.id, { rawMode, jsonOutput });
  } finally {
    await client.shutdown();
  }
}

async function handleExecResume(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const rawMode = args.includes("--raw");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desi exec resume <executionId> [--raw] [--json]");
  }

  const { client } = await createClient(overrides);
  try {
    const result = await client.dags.resume(executionId);

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Execution resumed: ${result.id}`);
      console.log(`Status: ${result.status}`);
      if (result.retryCount > 0) {
        console.log(`Retry count: ${result.retryCount}`);
      }
    }

    await monitorExecution(client, result.id, { rawMode, jsonOutput });
  } finally {
    await client.shutdown();
  }
}

// --- US-006: Monitor executions via streaming events ---

const STATUS_GLYPHS: Record<string, string> = {
  waiting: "○",
  running: "⟳",
  completed: "✓",
  failed: "✗",
  pending: "○",
};

function renderProgressBar(completed: number, total: number, width: number = 20): string {
  const filled = total > 0 ? Math.min(Math.round((completed / total) * width), width) : 0;
  const empty = width - filled;
  return "[" + "■".repeat(filled) + "□".repeat(empty) + "]";
}

async function monitorExecution(
  client: Awaited<ReturnType<typeof createClient>>["client"],
  executionId: string,
  options: { rawMode: boolean; jsonOutput: boolean },
): Promise<void> {
  const tasks: Map<string, { label: string; status: string; duration?: string }> = new Map();
  let totalTasks = 0;
  let completedTasks = 0;
  let currentWave = 0;
  let executionCompleted = false;

  const stream = client.executions.streamEvents(executionId);

  for await (const event of stream) {
    if (options.rawMode) {
      console.log(JSON.stringify(event));
      continue;
    }

    const data = event.data ?? {};

    switch (event.type) {
      case "execution:started": {
        const total = data.totalTasks ?? data.total ?? 0;
        if (total) {
          totalTasks = total;
        }
        console.log(`Execution ${executionId} started (${totalTasks} tasks)`);
        break;
      }

      case "execution:wave_started":
        currentWave = data.wave ?? currentWave + 1;
        break;

      case "execution:task_started": {
        const taskId = data.taskId ?? data.subStepId ?? "";
        const label = data.toolOrPromptName ?? data.description ?? taskId;
        tasks.set(taskId, { label, status: "running" });
        break;
      }

      case "execution:task_progress": {
        const taskId = data.taskId ?? data.subStepId ?? "";
        const existing = tasks.get(taskId);
        if (existing) {
          existing.status = "running";
        }
        break;
      }

      case "execution:task_completed": {
        const taskId = data.taskId ?? data.subStepId ?? "";
        const existing = tasks.get(taskId);
        const durationMs = data.durationMs;
        const duration = durationMs != null ? `${(durationMs / 1000).toFixed(1)}s` : undefined;
        if (existing) {
          existing.status = "completed";
          existing.duration = duration;
        } else {
          const label = data.toolOrPromptName ?? data.description ?? taskId;
          tasks.set(taskId, { label, status: "completed", duration });
        }
        completedTasks += 1;
        break;
      }

      case "execution:task_failed": {
        const taskId = data.taskId ?? data.subStepId ?? "";
        const existing = tasks.get(taskId);
        if (existing) {
          existing.status = "failed";
        } else {
          const label = data.toolOrPromptName ?? data.description ?? taskId;
          tasks.set(taskId, { label, status: "failed" });
        }
        break;
      }

      case "execution:wave_completed": {
        if (data.completedTasks != null) {
          completedTasks = data.completedTasks;
        }
        if (data.totalTasks != null) {
          totalTasks = data.totalTasks;
        }
        if (data.wave != null) {
          currentWave = data.wave;
        }
        break;
      }

      case "execution:synthesis_started":
        console.log("Synthesizing results...");
        break;

      case "execution:synthesis_completed":
        break;

      case "execution:completed":
        if (data.completedTasks != null) {
          completedTasks = data.completedTasks;
        }
        if (data.totalTasks != null) {
          totalTasks = data.totalTasks;
        }
        executionCompleted = true;
        break;

      case "execution:failed":
        if (data.completedTasks != null) {
          completedTasks = data.completedTasks;
        }
        if (data.totalTasks != null) {
          totalTasks = data.totalTasks;
        }
        console.error(`Execution failed: ${event.error?.message ?? "unknown error"}`);
        break;

      case "execution:suspended":
        console.log(`Execution suspended: ${data.suspendedReason ?? "unknown reason"}`);
        console.log(`Resume with: desi exec resume ${executionId}`);
        break;

      default:
        break;
    }

    if (!options.rawMode) {
      const bar = renderProgressBar(completedTasks, totalTasks, totalTasks + 1);
      process.stdout.write(
        `\x1b[2K\r${bar} ${completedTasks}/${totalTasks} tasks — Wave ${currentWave} running`,
      );
    }
  }

  if (!options.rawMode) {
    process.stdout.write("\n");

    for (const [, task] of tasks) {
      const glyph = STATUS_GLYPHS[task.status] ?? "?";
      const durationStr = task.duration ? ` (${task.duration})` : "";
      console.log(`  ${glyph} ${task.label}${durationStr}`);
    }
  }

  if (executionCompleted) {
    const execution = await client.executions.get(executionId);
    if (options.jsonOutput) {
      console.log(JSON.stringify({ finalResult: execution.finalResult }, null, 2));
    } else if (execution.finalResult) {
      console.log("\n----------------------------------------\n");
      console.log("Final Result:");
      console.log(execution.finalResult);
    }
  }
}

async function handleExecMonitor(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const rawMode = args.includes("--raw");
  const jsonOutput = args.includes("--json");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desi exec monitor <executionId> [--raw] [--json]");
  }

  const { client } = await createClient(overrides);
  try {
    await monitorExecution(client, executionId, { rawMode, jsonOutput });
  } finally {
    await client.shutdown();
  }
}

// --- US-007: List and inspect executions and steps ---

async function handleExecList(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const dagId = getFlagValue(args, "--dag");
  const status = getFlagValue(args, "--status");
  const limit = getFlagValue(args, "--limit");
  const offset = getFlagValue(args, "--offset");

  const filter: Record<string, unknown> = {};
  if (dagId) filter.dagId = dagId;
  if (status) filter.status = status;
  if (limit) filter.limit = Number(limit);
  if (offset) filter.offset = Number(offset);

  const { client } = await createClient(overrides);
  try {
    const executions = await client.executions.list(filter as any);

    if (jsonOutput) {
      console.log(JSON.stringify(executions, null, 2));
      return;
    }

    if (executions.length === 0) {
      console.log("No executions found.");
      return;
    }

    for (const exec of executions) {
      const duration = exec.durationMs != null ? `${(exec.durationMs / 1000).toFixed(1)}s` : "—";
      console.log(`${exec.id}  ${exec.status.padEnd(12)}  ${exec.completedTasks}/${exec.totalTasks} tasks  ${duration}  ${formatDate(exec.startedAt)}`);
    }
  } finally {
    await client.shutdown();
  }
}

async function handleExecShow(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desi exec show <executionId>");
  }

  const { client } = await createClient(overrides);
  try {
    const exec = await client.executions.getWithSubSteps(executionId);

    if (jsonOutput) {
      console.log(JSON.stringify(exec, null, 2));
      return;
    }

    console.log(`ID:           ${exec.id}`);
    console.log(`DAG:          ${exec.dagId ?? "—"}`);
    console.log(`Status:       ${exec.status}`);
    console.log(`Started:      ${formatDate(exec.startedAt)}`);
    console.log(`Completed:    ${formatDate(exec.completedAt)}`);
    const duration = exec.durationMs != null ? `${(exec.durationMs / 1000).toFixed(1)}s` : "—";
    console.log(`Duration:     ${duration}`);
    console.log(`Tasks:        ${exec.completedTasks}/${exec.totalTasks} completed, ${exec.failedTasks} failed, ${exec.waitingTasks} waiting`);
    console.log(`Costs :       $${(exec?.totalCostUsd)}`);
    console.log(`Prompt tokens:${exec.totalUsage?.promptTokens }`)
    console.log(`Completion tokens:${exec.totalUsage?.completionTokens }  `)
    console.log(`Total tokens: ${exec.totalUsage?.totalTokens }`)
    if (exec.suspendedReason) {
      console.log(`Suspended:  ${exec.suspendedReason}`);
      console.log(`Resume with: desi exec resume ${exec.id}`);
    }

    if (exec.subSteps && exec.subSteps.length > 0) {
      console.log(`\nSub-steps (${exec.subSteps.length}):`);
      for (const step of exec.subSteps) {
        const glyph = STATUS_GLYPHS[step.status] ?? "?";
        const stepDuration = step.durationMs != null ? ` (${(step.durationMs / 1000).toFixed(1)}s)` : "";
        const errorStr = step.error ? ` — ${step.error}` : "";
        console.log(`  ${glyph} ${step.taskId} ${symbols[step.toolOrPromptName]} ${step.actionType}:${step.toolOrPromptName}${stepDuration}${errorStr}`);
      }
    }
  } finally {
    await client.shutdown();
  }
}

async function handleExecSteps(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desi exec steps <executionId>");
  }

  const { client } = await createClient(overrides);
  try {
    const steps = await client.executions.getSubSteps(executionId);

    if (jsonOutput) {
      console.log(JSON.stringify(steps, null, 2));
      return;
    }

    if (steps.length === 0) {
      console.log("No sub-steps found.");
      return;
    }

    for (const step of steps) {
      const glyph = STATUS_GLYPHS[step.status] ?? "?";
      const stepDuration = step.durationMs != null ? `(${(step.durationMs / 1000).toFixed(1)}s)` : "";
      const deps = step.dependencies.length > 0 ? ` deps:[${step.dependencies.join(",")}]` : "";
      const errorStr = step.error ? ` error: ${step.error}` : "";
      console.log(`  ${glyph} ${step.taskId} ${symbols[step.toolOrPromptName]} ${step.actionType}:${step.toolOrPromptName}  ${step.status}  ${stepDuration}${deps}${errorStr}`);
    }
  } finally {
    await client.shutdown();
  }
}

// --- US-008: Agents and artifacts ---

async function handleAgentsList(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const name = getFlagValue(args, "--name");

  const { client } = await createClient(overrides);
  try {
    const agents = await client.agents.list();

    if (name) {
      const agent = agents.find(
        (a) => a.name.toLowerCase() === name.toLowerCase(),
      );
      if (!agent) {
        exitWithError(`Agent not found: ${name}`);
      }
      if (jsonOutput) {
        console.log(JSON.stringify(agent, null, 2));
      } else {
        console.log(`Name:    ${agent.name}`);
        console.log(`Version: ${agent.version}`);
        console.log(`Prompt:\n${agent.systemPrompt}`);
      }
      return;
    }

    if (jsonOutput) {
      console.log(JSON.stringify(agents, null, 2));
      return;
    }

    if (agents.length === 0) {
      console.log("No agents found.");
      return;
    }

    for (const agent of agents) {
      console.log(`${agent.name}  v${agent.version}`);
    }
  } finally {
    await client.shutdown();
  }
}

async function handleArtifactsList(args: string[]): Promise<void> {
  const { overrides } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");

  const { client } = await createClient(overrides);
  try {
    const artifacts = await client.artifacts.list();

    if (jsonOutput) {
      console.log(JSON.stringify(artifacts, null, 2));
      return;
    }

    if (artifacts.length === 0) {
      console.log("No artifacts found.");
      return;
    }

    for (const artifact of artifacts) {
      console.log(artifact);
    }
  } finally {
    await client.shutdown();
  }
}

async function handleArtifactsGet(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const outFlag = getFlagValue(args, "--out");
  const filename = remaining[0];

  if (!filename || isFlag(filename)) {
    exitWithError("Usage: desi artifacts get <filename> [--out <path>]");
  }

  const { client } = await createClient(overrides);
  try {
    const data = await client.artifacts.get(filename);
    const outPath = outFlag ?? path.join(process.cwd(), path.basename(filename));
    fs.writeFileSync(outPath, data);

    if (jsonOutput) {
      console.log(JSON.stringify({ filename, savedTo: outPath, size: data.length }, null, 2));
    } else {
      console.log(`Saved ${filename} to ${outPath} (${data.length} bytes)`);
    }
  } finally {
    await client.shutdown();
  }
}

// --- US-009: View execution results ---

async function handleResultsView(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const outFlag = getFlagValue(args, "--out");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desi results view <executionId> [--out <file>] [--json]");
  }

  const { client } = await createClient(overrides);
  try {
    const exec = await client.executions.get(executionId);

    if (exec.status !== "completed") {
      console.error(`Warning: execution status is '${exec.status}', not 'completed'.`);
    }

    const result = exec.finalResult ?? "";

    if (outFlag) {
      fs.writeFileSync(outFlag, result, "utf8");
      if (jsonOutput) {
        console.log(JSON.stringify({ executionId, status: exec.status, savedTo: outFlag }, null, 2));
      } else {
        console.log(`Result saved to ${outFlag}`);
      }
      return;
    }

    if (jsonOutput) {
      console.log(JSON.stringify({ executionId, status: exec.status, finalResult: result }, null, 2));
      return;
    }

    console.log(result);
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
  //console.error("Dispatching", argv);
  //console.error("argv len ",argv.length);

  if (argv.length == 0 && argv.includes("--help")) {
    printHelp();
    return;
  }
  const { overrides: configOverrides } = parseConfigOverrides(argv);
  const config = resolveConfig(configOverrides);
  const [command, subcommandCandidate] = argv;
  if (!command) {
    printHelp();
    return;
  }
  let subcommand: string | undefined;
  let rest: string[] = [];
  if (subcommandCandidate && !subcommandCandidate.startsWith("-")) {
    const candidateKey = `${command}:${subcommandCandidate}`;
    if (COMMANDS[candidateKey]) {
      subcommand = subcommandCandidate;
      rest = argv.slice(2);
    } else {
      rest = argv.slice(1);
    }
  } else {
    rest = argv.slice(1);
  }

  const key = subcommand ? `${command}:${subcommand}` : command;
  if (!config.enableAliases && ALIAS_COMMAND_KEYS.has(key)) {
    exitWithError(`Unknown command: ${command} ${subcommand ?? ""}`.trim());
  }
  const resolvedKey = config.enableAliases && COMMAND_ALIASES[key] ? COMMAND_ALIASES[key] : key;
  const handler = COMMANDS[resolvedKey];
  if (!handler) {

    printHelp();
    exitWithError(`Unknown command: ${command} ${subcommand ?? ""}`.trim());
  }
  
  if (rest.includes("--help")) {
    
    printCommandHelp(resolvedKey);
    return;
  }

  if (!(command === "config" || resolvedKey === "db:init")) {
    const { overrides } = parseConfigOverrides(rest);
    await ensureDatabaseInitialized(argv, overrides);
  }

  await handler(rest);
}

dispatch(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  exitWithError(message);
});
