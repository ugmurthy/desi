# desiCLI Functional Spec

## Purpose

Provide a simple, publishable CLI (built with Bun, distributed via npm) for planning and executing desiAgent DAGs, monitoring progress through streaming events, inspecting executions/sub-steps, listing available agents/artifacts, and viewing results.

This spec is grounded in the desiAgent SDK and example scripts in `desiAgent/examples` and uses the event model described in `desiAgent/docs/EXECUTION-EVENTS.md`.

## Non-Goals

- Building a web UI (CLI-only).
- Replacing the desiAgent SDK (CLI is a thin client over the SDK).
- Editing DAG definitions manually (only inspect and execute).

## CLI Name & Distribution

- Package name: `desicli`.
- Binary name: `desicli` (invoke as `desicli ...`).
- Built with Bun, published to npmjs (CommonJS/ESM build so Node can run it).
- Entry point: `bin/desi` with a shebang for Node compatibility.
- `desiagent` is a Bun-first dependency and must be installed with Bun in development (publish output should be Node-compatible).

## Global Configuration

### Environment Variables

- `OPENAI_API_KEY`
- `OPENROUTER_API_KEY`
- `OLLAMA_BASE_URL`
- `DESI_DATABASE_PATH`
- `DESI_DEFAULT_PROVIDER`
- `DESI_DEFAULT_MODEL`
- `DESI_DEFAULT_AGENT`
- `DESI_DEFAULT_TEMPERATURE`
- `DESI_LOG_LEVEL`

### Config File

- Path: `~/.desiAgent/cli.json` (default).
- Schema:

```json
{
  "provider": "openrouter",
  "model": "google/gemini-2.5-flash-lite-preview-09-2025",
  "agent": "DecomposerV8",
  "temperature": 0.7,
  "databasePath": "~/.desiAgent/data/agent.db",
  "logLevel": "info"
}
```

### Published Usage & Secrets

- `desicli` does not bundle or inject API keys; users must provide credentials at runtime.
- Use `~/.desiAgent/cli.json` for non-secret defaults (provider, model, agent, temperature, databasePath, logLevel).
- Missing secrets like API keys must come from environment variables or prompting, never from the config file.

### Precedence

1. CLI flags
2. Environment variables
3. Config file
4. Hard-coded defaults

### `desi config`

- `desi config get [key]` prints resolved config (or single key).
- `desi config set <key> <value>` updates `~/.desiAgent/cli.json`.
- `desi config init` writes a default config template.

### Database Initialization

- On first run, the CLI should verify that `databasePath` exists.
- If missing, it should prompt to initialize (or auto-init with `--init-db`).
- SDK Mapping: `initDB(databasePath, { force?: boolean })` from `desiagent`.
- Expose manual command: `desicli db init [--force]`.

## Command Overview

```
desicli plan create           # Create a plan (DAG) from a goal
desicli plan clarify          # Resume a plan requiring clarification
desicli plan list             # List DAGs
desicli plan show             # Inspect a DAG

desicli exec start            # Execute a DAG
desicli exec monitor          # Stream events for an execution
desicli exec list             # List executions
desicli exec show             # Inspect an execution and steps
desicli exec steps            # List sub-steps for an execution

desicli agents list           # List agents
desicli artifacts list        # List artifacts
desicli artifacts get         # Download artifact

desicli results view          # Display final result for an execution

desicli db init               # Initialize the local database
```

### Common Flags

- `--provider <openai|openrouter|ollama>`
- `--model <model>`
- `--agent <agentName>`
- `--temperature <0-2>`
- `--database <path>`
- `--log-level <debug|info|warn|error|silent>`
- `--json` for machine-readable output

## Detailed Command Specs

### 1) Creating a Plan (DAG)

#### `desicli plan create`

**Input sources**

- `--goal <text>`
- `--file <path>`
- stdin (if no `--goal` or `--file`)

**Flags**

- `--agent <agentName>` defaults to config value
- `--temperature <num>` defaults to config value
- `--cron <expr>` optional scheduling
- `--timezone <tz>` optional scheduling
- `--schedule-active <true|false>` optional scheduling

**SDK Mapping**

- `client.dags.createFromGoal({ goalText, agentName, temperature, cronSchedule, timezone, scheduleActive })`

**Outputs**

- On success: `dagId`
- On clarification required: `dagId` + `clarificationQuery`
- On validation error: error summary

**Example**

```
desicli plan create --file goal.md
```

#### `desicli plan clarify`

Resumes a plan when `createFromGoal` returns `clarification_required`.

**Input**

- `desicli plan clarify <dagId> --file clarifications.txt`
- `desicli plan clarify <dagId>` (read from stdin)

**SDK Mapping**

- `client.dags.resumeFromClarification(dagId, userResponse)`

### 2) Monitor Execution via Events

#### `desicli exec monitor <executionId>`

Streams events and renders a visually appealing progress display.

**Event Source**

- `client.executions.streamEvents(executionId)`

**Display Requirements**

- Single-line header: progress bar + counts (`completed/total`) + current wave.
- Live task list with status glyphs (waiting, running, completed, failed).
- Tool and inference tasks rendered with sub-step durations.
- Optional `--raw` to print raw event JSON only.
- On completion (`execution:completed`), auto-fetch `finalResult` and print it after the progress summary.

**Event Types** (from `EXECUTION-EVENTS.md`)

- `execution:started`
- `execution:wave_started`
- `execution:task_started`
- `execution:task_progress`
- `execution:task_completed`
- `execution:task_failed`
- `execution:wave_completed`
- `execution:synthesis_started`
- `execution:synthesis_completed`
- `execution:completed`
- `execution:failed`
- `execution:suspended`

**Example**

```
desicli exec monitor exec_123
```

### 3) Inspecting DAGs, Executions, Execution Steps

#### `desicli plan list`

- Filters: `--status <status>`, `--limit <n>`, `--offset <n>`
- SDK: `client.dags.list({ status, limit, offset })`

#### `desicli plan show <dagId>`

- SDK: `client.dags.get(dagId)`
- Prints objective, nodes, edges, status, scheduling metadata.

#### `desicli exec list`

- Filters: `--dag <dagId>`, `--status <status>`, `--limit`, `--offset`
- SDK: `client.executions.list({ dagId, status, limit, offset })`

#### `desicli exec show <executionId>`

- SDK: `client.executions.getWithSubSteps(executionId)`
- Summarizes status, duration, totals, and basic sub-step listing.

#### `desicli exec steps <executionId>`

- SDK: `client.executions.getSubSteps(executionId)`
- Includes tool/inference name, dependencies, duration, status, error.

### 4) Listing Agents, Artifacts

#### `desicli agents list`

- SDK: `client.agents.list()`
- Optional `--name <name>` to show a single agent prompt.

#### `desicli artifacts list`

- SDK: `client.artifacts.list()`

#### `desicli artifacts get <filename>`

- SDK: `client.artifacts.get(filename)`
- Writes to current directory by default.

### 5) Viewing Results

#### `desicli results view <executionId>`

- SDK: `client.executions.get(executionId)`
- Prints `finalResult` to stdout (or saves to `--out <file>`).
- Warns if status is not `completed`.

### 6) Default Values and Settings

Settings are surfaced through `desi config` and can be overridden per command.

**Keys**

- `provider`
- `model`
- `agent`
- `temperature`
- `databasePath`
- `logLevel`

### 7) Database Initialization

#### `desicli db init`

- Creates the SQLite schema and seed data using `initDB`.
- Flags: `--force` overwrites existing database file.
- Prints number of tables/views created and agents seeded.

## UX Requirements

- Simple, readable output with limited color palette.
- Progress view must be visually appealing while remaining CLI-safe.
- Use a single-line progress bar plus a compact task list (see below).
- Prefer `chalk` for colorized output with graceful fallback to plain text when `NO_COLOR` is set or stdout is not TTY.

**Example Progress UI**

```
[■■■□□] 3/5 tasks — Wave 2 running
  ✓ task-1 webSearch (1.2s)
  ✓ task-2 fetchURLs (0.8s)
  ⟳ task-3 inference: "Analyzing..."
  ○ task-4 writeFile (waiting)
  ○ task-5 sendEmail (waiting)
```

## Error Handling

- Any SDK error is rendered with a short description and optional `--debug` to show stack.
- For `clarification_required`, commands must show `clarificationQuery` and next-step hint.
- For `suspended` executions, show `suspendedReason` and offer `desicli exec resume` (future).

## Telemetry and Logging

- No telemetry by default.
- `--log-level` forwarded into `setupDesiAgent`.

## Decisions

- Binary name is `desicli`.
- Event schema follows `EXECUTION-EVENTS.md` only.
- `desicli exec monitor` auto-fetches results on completion.
