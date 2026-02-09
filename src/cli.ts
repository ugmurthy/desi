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
  "plan:list": handlePlanList,
  "plan:show": handlePlanShow,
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
    exitWithError("Usage: desicli plan show <dagId>");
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
  const dagId = remaining[0];

  if (!dagId || isFlag(dagId)) {
    exitWithError("Usage: desicli exec start <dagId> [--json]");
  }

  const { client, config } = await createClient(overrides);
  try {
    const result = await client.dags.execute(dagId, {
      provider: config.provider,
      model: config.model,
    });

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    console.log(`Execution started: ${result.id}`);
    console.log(`Status: ${result.status}`);
  } finally {
    await client.shutdown();
  }
}

async function handleExecResume(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const jsonOutput = args.includes("--json");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desicli exec resume <executionId> [--json]");
  }

  const { client } = await createClient(overrides);
  try {
    const result = await client.dags.resume(executionId);

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    console.log(`Execution resumed: ${result.id}`);
    console.log(`Status: ${result.status}`);
    if (result.retryCount > 0) {
      console.log(`Retry count: ${result.retryCount}`);
    }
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
  const filled = total > 0 ? Math.round((completed / total) * width) : 0;
  const empty = width - filled;
  return "[" + "■".repeat(filled) + "□".repeat(empty) + "]";
}

async function handleExecMonitor(args: string[]): Promise<void> {
  const { overrides, remaining } = parseConfigOverrides(args);
  const rawMode = args.includes("--raw");
  const jsonOutput = args.includes("--json");
  const executionId = remaining[0];

  if (!executionId || isFlag(executionId)) {
    exitWithError("Usage: desicli exec monitor <executionId> [--raw] [--json]");
  }

  const { client } = await createClient(overrides);
  try {
    const tasks: Map<string, { label: string; status: string; duration?: string }> = new Map();
    let totalTasks = 0;
    let completedTasks = 0;
    let currentWave = 0;
    let executionCompleted = false;

    const stream = client.executions.streamEvents(executionId);

    for await (const event of stream) {
      if (rawMode) {
        console.log(JSON.stringify(event));
        continue;
      }

      const data = event.data ?? {};

      switch (event.type) {
        case "execution:started":
          totalTasks = data.totalTasks ?? 0;
          console.log(`Execution ${executionId} started (${totalTasks} tasks)`);
          break;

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

        case "execution:wave_completed":
          break;

        case "execution:synthesis_started":
          console.log("Synthesizing results...");
          break;

        case "execution:synthesis_completed":
          break;

        case "execution:completed":
          executionCompleted = true;
          break;

        case "execution:failed":
          console.error(`Execution failed: ${event.error?.message ?? "unknown error"}`);
          break;

        case "execution:suspended":
          console.log(`Execution suspended: ${data.suspendedReason ?? "unknown reason"}`);
          console.log(`Resume with: desicli exec resume ${executionId}`);
          break;

        default:
          break;
      }

      if (!rawMode) {
        const bar = renderProgressBar(completedTasks, totalTasks);
        process.stdout.write(`\r${bar} ${completedTasks}/${totalTasks} tasks — Wave ${currentWave} running`);
      }
    }

    if (!rawMode) {
      process.stdout.write("\n");

      for (const [, task] of tasks) {
        const glyph = STATUS_GLYPHS[task.status] ?? "?";
        const durationStr = task.duration ? ` (${task.duration})` : "";
        console.log(`  ${glyph} ${task.label}${durationStr}`);
      }
    }

    if (executionCompleted) {
      const execution = await client.executions.get(executionId);
      if (jsonOutput) {
        console.log(JSON.stringify({ finalResult: execution.finalResult }, null, 2));
      } else if (execution.finalResult) {
        console.log("\nFinal Result:");
        console.log(execution.finalResult);
      }
    }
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
    exitWithError("Usage: desicli exec show <executionId>");
  }

  const { client } = await createClient(overrides);
  try {
    const exec = await client.executions.getWithSubSteps(executionId);

    if (jsonOutput) {
      console.log(JSON.stringify(exec, null, 2));
      return;
    }

    console.log(`ID:         ${exec.id}`);
    console.log(`DAG:        ${exec.dagId ?? "—"}`);
    console.log(`Status:     ${exec.status}`);
    console.log(`Started:    ${formatDate(exec.startedAt)}`);
    console.log(`Completed:  ${formatDate(exec.completedAt)}`);
    const duration = exec.durationMs != null ? `${(exec.durationMs / 1000).toFixed(1)}s` : "—";
    console.log(`Duration:   ${duration}`);
    console.log(`Tasks:      ${exec.completedTasks}/${exec.totalTasks} completed, ${exec.failedTasks} failed, ${exec.waitingTasks} waiting`);

    if (exec.suspendedReason) {
      console.log(`Suspended:  ${exec.suspendedReason}`);
      console.log(`Resume with: desicli exec resume ${exec.id}`);
    }

    if (exec.subSteps && exec.subSteps.length > 0) {
      console.log(`\nSub-steps (${exec.subSteps.length}):`);
      for (const step of exec.subSteps) {
        const glyph = STATUS_GLYPHS[step.status] ?? "?";
        const stepDuration = step.durationMs != null ? ` (${(step.durationMs / 1000).toFixed(1)}s)` : "";
        const errorStr = step.error ? ` — ${step.error}` : "";
        console.log(`  ${glyph} ${step.taskId} ${step.actionType}:${step.toolOrPromptName}${stepDuration}${errorStr}`);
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
    exitWithError("Usage: desicli exec steps <executionId>");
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
      console.log(`  ${glyph} ${step.taskId}  ${step.actionType}:${step.toolOrPromptName}  ${step.status}  ${stepDuration}${deps}${errorStr}`);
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
    exitWithError("Usage: desicli artifacts get <filename> [--out <path>]");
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
    exitWithError("Usage: desicli results view <executionId> [--out <file>] [--json]");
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
