# desi

CLI for planning and executing desiAgent DAGs with monitoring and inspection tools.

## Installation

```bash
bun add -g desi
```

## Environment Variables

The following environment variables must be set depending on your chosen provider. **These secrets are never stored in the config file.**

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | API key for OpenAI provider |
| `OPENROUTER_API_KEY` | API key for OpenRouter provider |
| `OLLAMA_BASE_URL` | Base URL for Ollama (e.g. `http://localhost:11434`) |

Email integrations (enable `sendEmail` / `readEmail` tools):

| Variable | Description |
|---|---|
| `SMPT_HOST` | SMTP host for email tools |
| `SMTP_PORT` | SMTP port |
| `SMTP_USER` | SMTP username |
| `SMTP_PASS` | SMTP password |
| `SMTP_FROM` | Default from address |

Optional overrides (can also be set via `desi config set`):

| Variable | Description | Default |
|---|---|---|
| `DESI_DATABASE_PATH` | Path to SQLite database | `~/.desiAgent/data/agent.db` |
| `DESI_DEFAULT_PROVIDER` | LLM provider | `openrouter` |
| `DESI_DEFAULT_MODEL` | Model name | `google/gemini-2.5-flash-lite-preview-09-2025` |
| `DESI_DEFAULT_AGENT` | Decomposer agent name | `DecomposerV8` |
| `DESI_DEFAULT_TEMPERATURE` | Sampling temperature | `0.7` |
| `DESI_LOG_LEVEL` | Log level (`debug\|info\|warn\|error\|silent`) | `info` |

## Quick Start

```bash
# Run from the repo (Bun replacement for `npx .`)
bun x . db init

# Initialize config and database
desi config init
desi db init

# Create a plan from a goal
desi plan create --goal "Research the top 5 AI frameworks"

# Create and execute a plan from a goal
desi plan exec --goal "Summarize today's tech news"

# Execute a plan
desi exec start <dagId>

# Monitor execution progress
desi exec monitor <executionId>

# View results
desi results view <executionId>
```

Aliases: top-level aliases (for example, `desi create`, `desi exec`, `desi start`) are enabled by default. Disable with `--aliases false`.

## Commands

```
desi config init             Initialize default config
desi config get [key]        Print resolved config (or single key)
desi config set <key> <val>  Update config value

desi db init [--force]       Initialize the local database

desi create                  Alias for plan create
desi exec                    Alias for plan exec
desi run                     Alias for plan run
desi clarify <dagId>         Alias for plan clarify

desi plan create             Create a plan (DAG) from a goal
desi plan exec               Create and execute a plan from a goal
desi plan run                Alias for plan exec
desi plan clarify <dagId>    Resume a plan requiring clarification
desi plan list               List DAGs
desi plan show <dagId>       Inspect a DAG

desi start <dagId>           Alias for exec start
desi resume <execId>         Alias for exec resume
desi monitor <execId>        Alias for exec monitor
desi steps <execId>          Alias for exec steps

desi exec start <dagId>      Execute a DAG
desi exec resume <execId>    Resume a suspended execution
desi exec monitor <execId>   Stream execution events
desi exec list               List executions
desi exec show <execId>      Inspect execution with sub-steps
desi exec steps <execId>     List sub-steps

desi agents list             List agents
desi artifacts list          List artifacts
desi artifacts get <file>    Download an artifact

desi results view <execId>   Display final result
```

## Common Flags

- `--provider <openai|openrouter|ollama>` — Override LLM provider
- `--model <model>` — Override model name
- `--agent <name>` — Override agent name
- `--temperature <0-2>` — Override temperature
- `--database <path>` — Override database path
- `--log-level <level>` — Override log level
- `--aliases <true|false>` — Enable or disable top-level aliases
- `--json` — Machine-readable JSON output

## Development

Built and executed with Bun (requires Bun 1.3.5).

```bash
# Install dependencies (use Bun for development)
bun install

# Typecheck
bun run typecheck

# Build
bun run build

# Run locally
bun run bin/desi <command>
```

## Config Precedence

1. CLI flags (highest)
2. Environment variables
3. Config file (`~/.desiAgent/cli.json`)
4. Hard-coded defaults (lowest)
