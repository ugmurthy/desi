# desicli

CLI for planning and executing desiAgent DAGs with monitoring and inspection tools.

## Installation

```bash
npm install -g desicli
```

## Environment Variables

The following environment variables must be set depending on your chosen provider. **These secrets are never stored in the config file.**

| Variable | Description |
|---|---|
| `OPENAI_API_KEY` | API key for OpenAI provider |
| `OPENROUTER_API_KEY` | API key for OpenRouter provider |
| `OLLAMA_BASE_URL` | Base URL for Ollama (e.g. `http://localhost:11434`) |

Optional overrides (can also be set via `desicli config set`):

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
# Initialize config and database
desicli config init
desicli db init

# Create a plan from a goal
desicli plan create --goal "Research the top 5 AI frameworks"

# Execute a plan
desicli exec start <dagId>

# Monitor execution progress
desicli exec monitor <executionId>

# View results
desicli results view <executionId>
```

## Commands

```
desicli config init             Initialize default config
desicli config get [key]        Print resolved config (or single key)
desicli config set <key> <val>  Update config value

desicli db init [--force]       Initialize the local database

desicli plan create             Create a plan (DAG) from a goal
desicli plan clarify <dagId>    Resume a plan requiring clarification
desicli plan list               List DAGs
desicli plan show <dagId>       Inspect a DAG

desicli exec start <dagId>      Execute a DAG
desicli exec resume <execId>    Resume a suspended execution
desicli exec monitor <execId>   Stream execution events
desicli exec list               List executions
desicli exec show <execId>      Inspect execution with sub-steps
desicli exec steps <execId>     List sub-steps

desicli agents list             List agents
desicli artifacts list          List artifacts
desicli artifacts get <file>    Download an artifact

desicli results view <execId>   Display final result
```

## Common Flags

- `--provider <openai|openrouter|ollama>` — Override LLM provider
- `--model <model>` — Override model name
- `--agent <name>` — Override agent name
- `--temperature <0-2>` — Override temperature
- `--database <path>` — Override database path
- `--log-level <level>` — Override log level
- `--json` — Machine-readable JSON output

## Development

Built with Bun in development, published as a Node-compatible npm package.

```bash
# Install dependencies (use Bun for development)
bun install

# Typecheck
npm run typecheck

# Build (produces CommonJS and ESM outputs)
npm run build

# Run locally
node bin/desi <command>
```

## Config Precedence

1. CLI flags (highest)
2. Environment variables
3. Config file (`~/.desiAgent/cli.json`)
4. Hard-coded defaults (lowest)
