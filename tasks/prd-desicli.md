# PRD: desiCLI

## Introduction/Overview

Build `desicli`, a publishable CLI (Bun-built, Node-compatible) that wraps the desiAgent SDK to plan and execute DAGs, monitor executions via streaming events, inspect plans/executions/steps, manage configuration, and support database initialization. The CLI must provide readable terminal output and optional machine-readable JSON while respecting configuration precedence and secret handling rules.

## Goals

- Provide a complete CLI surface area matching the functional spec, including `exec resume`.
- Ensure configuration and environment precedence is consistent and discoverable.
- Deliver a polished execution monitor UI with raw mode and auto-result display.
- Support `--json` output for all list/show-style commands.
- Maintain Node-compatible build output and Bun-first development setup.

## User Stories

### US-001: Initialize CLI configuration
**Description:** As a user, I want to initialize and edit CLI defaults so that repeated commands use my preferred provider/model/agent.

**Acceptance Criteria:**
- [ ] `desicli config init` writes a default `~/.desiAgent/cli.json` if it does not exist
- [ ] `desicli config get` prints fully-resolved config with precedence applied
- [ ] `desicli config get <key>` prints the resolved value for the key
- [ ] `desicli config set <key> <value>` updates `~/.desiAgent/cli.json`
- [ ] `desicli config` commands do not read or store secret keys in the file
- [ ] CLI flags override env and config values for applicable keys
- [ ] Typecheck/lint passes

### US-002: Initialize local database
**Description:** As a user, I want to initialize the local desiAgent database so that planning and execution can persist state.

**Acceptance Criteria:**
- [ ] `desicli db init` invokes `initDB(databasePath, { force?: boolean })`
- [ ] `--force` overwrites existing database file
- [ ] Command reports tables/views created and agents seeded
- [ ] On first run of other commands, CLI checks for database existence and prompts to initialize or auto-inits with `--init-db`
- [ ] Typecheck/lint passes

### US-003: Create and clarify plans
**Description:** As a user, I want to create plans from goals and resolve clarifications so that I can generate valid DAGs.

**Acceptance Criteria:**
- [ ] `desicli plan create` accepts `--goal`, `--file`, or stdin when no goal/file provided
- [ ] `plan create` maps to `client.dags.createFromGoal({ goalText, agentName, temperature, cronSchedule, timezone, scheduleActive })`
- [ ] On `clarification_required`, prints `dagId`, `clarificationQuery`, and next-step hint
- [ ] `desicli plan clarify <dagId>` reads user response from `--file` or stdin
- [ ] `plan clarify` maps to `client.dags.resumeFromClarification(dagId, userResponse)`
- [ ] `--json` prints machine-readable response for create/clarify
- [ ] Typecheck/lint passes

### US-004: List and inspect plans
**Description:** As a user, I want to list and inspect DAGs to understand their structure and status.

**Acceptance Criteria:**
- [ ] `desicli plan list` supports `--status`, `--limit`, `--offset`
- [ ] `plan list` maps to `client.dags.list({ status, limit, offset })`
- [ ] `desicli plan show <dagId>` maps to `client.dags.get(dagId)`
- [ ] Output includes objective, nodes, edges, status, and scheduling metadata
- [ ] `--json` is supported for list/show
- [ ] Typecheck/lint passes

### US-005: Start and resume executions
**Description:** As a user, I want to start and resume executions so that I can run DAGs and continue suspended workflows.

**Acceptance Criteria:**
- [ ] `desicli exec start` starts a DAG execution using the SDK mapping from the functional spec
- [ ] `desicli exec resume <executionId>` resumes a suspended execution via SDK mapping (to be confirmed if method name differs)
- [ ] On suspended execution, CLI shows `suspendedReason` and suggests `desicli exec resume`
- [ ] `--json` is supported for start/resume
- [ ] Typecheck/lint passes

### US-006: Monitor executions via streaming events
**Description:** As a user, I want to watch execution progress in a compact UI so that I can see task status and final results in real time.

**Acceptance Criteria:**
- [ ] `desicli exec monitor <executionId>` streams events from `client.executions.streamEvents(executionId)`
- [ ] Progress UI includes a single-line progress bar, completed/total counts, and current wave
- [ ] Task list shows status glyphs (waiting/running/completed/failed)
- [ ] Tool and inference tasks show sub-step durations when available
- [ ] `--raw` prints raw event JSON only
- [ ] On `execution:completed`, CLI auto-fetches and prints `finalResult`
- [ ] `--json` prints machine-readable final output
- [ ] Typecheck/lint passes

### US-007: List and inspect executions and steps
**Description:** As a user, I want to list executions and inspect their sub-steps to debug or audit progress.

**Acceptance Criteria:**
- [ ] `desicli exec list` supports `--dag`, `--status`, `--limit`, `--offset`
- [ ] `exec list` maps to `client.executions.list({ dagId, status, limit, offset })`
- [ ] `desicli exec show <executionId>` maps to `client.executions.getWithSubSteps(executionId)`
- [ ] `desicli exec steps <executionId>` maps to `client.executions.getSubSteps(executionId)`
- [ ] Output summarizes status, duration, totals, and sub-steps
- [ ] `--json` supported for list/show/steps
- [ ] Typecheck/lint passes

### US-008: List agents and artifacts, download artifacts
**Description:** As a user, I want to list agents and artifacts and fetch artifacts to inspect results.

**Acceptance Criteria:**
- [ ] `desicli agents list` maps to `client.agents.list()`
- [ ] `--name <name>` prints a single agent prompt
- [ ] `desicli artifacts list` maps to `client.artifacts.list()`
- [ ] `desicli artifacts get <filename>` maps to `client.artifacts.get(filename)` and writes to cwd (or `--out`)
- [ ] `--json` supported for list/get
- [ ] Typecheck/lint passes

### US-009: View execution results
**Description:** As a user, I want to view final execution results to capture outputs or save them.

**Acceptance Criteria:**
- [ ] `desicli results view <executionId>` maps to `client.executions.get(executionId)`
- [ ] Prints `finalResult` to stdout or saves with `--out <file>`
- [ ] Warns if execution status is not `completed`
- [ ] `--json` supported
- [ ] Typecheck/lint passes

### US-010: Build and distribution
**Description:** As a maintainer, I want the CLI built with Bun and published as a Node-compatible package.

**Acceptance Criteria:**
- [ ] `bin/desi` has a Node-compatible shebang
- [ ] Build produces CommonJS and ESM outputs for npm distribution
- [ ] `desiagent` remains Bun-first in dev, but published output runs in Node
- [ ] README or docs mention required env vars for secrets
- [ ] Typecheck/lint passes

## Functional Requirements

1. FR-1: CLI name is `desicli` with binary `desicli` and entry point `bin/desi`.
2. FR-2: Implement configuration file at `~/.desiAgent/cli.json` with schema from the functional spec.
3. FR-3: Configuration precedence is CLI flags > env vars > config file > defaults.
4. FR-4: `desicli config get/set/init` commands operate on the config file and resolved values.
5. FR-5: CLI must not store or read secrets from the config file; only env vars or prompt.
6. FR-6: CLI initializes database if missing and supports `desicli db init [--force]`.
7. FR-7: `desicli plan create/clarify/list/show` map to SDK methods in the spec.
8. FR-8: `desicli exec start/monitor/list/show/steps/resume` map to SDK methods in the spec and forthcoming resume mapping.
9. FR-9: `desicli agents list` and `desicli artifacts list/get` map to SDK methods in the spec.
10. FR-10: `desicli results view` prints or saves `finalResult`.
11. FR-11: `--json` is supported for all list/show-style commands and for create/clarify/start/resume outputs.
12. FR-12: `exec monitor` supports progress UI, raw JSON mode, and auto-result fetch on completion.
13. FR-13: CLI uses `chalk` with graceful no-color fallback.
14. FR-14: Logging level is forwarded to `setupDesiAgent`.
15. FR-15: CLI handles SDK errors with short descriptions and optional debug stack.

## Non-Goals (Out of Scope)

- No web UI or GUI.
- No DAG editing or manual DAG authoring.
- No telemetry collection by default.
- No automatic credential management; secrets are provided at runtime.
- No advanced scheduling management beyond create-time cron fields.

## Design Considerations

- Keep output readable with a limited color palette.
- Progress view should match the example in the functional spec and avoid excessive screen clearing.
- `--json` output should be stable and documented for scripting.

## Technical Considerations

- Use Bun for development and bundling while ensuring Node-compatible runtime outputs.
- Prefer `chalk` with detection of `NO_COLOR` and non-TTY output.
- Database initialization uses `initDB` from `desiagent`.
- Event schema strictly follows `desiAgent/docs/EXECUTION-EVENTS.md`.

## Success Metrics

- All commands in the functional spec run successfully against the desiAgent SDK.
- Users can complete create → execute → monitor → view results flow without manual DB setup errors.
- `exec monitor` progress UI is readable and provides task visibility at a glance.
- `--json` outputs are consumable by scripts without additional parsing.

## Open Questions

- What is the exact SDK method signature for `exec start` and `exec resume`?
- Should `artifacts get` default to current directory only, or preserve server path?
- Do we need a `--out` option for `artifacts get` in v1 (not specified but common)?
