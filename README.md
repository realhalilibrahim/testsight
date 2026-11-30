# testsight

Live, local test results for developers and coding agents. The Vitest 4 pilot includes a browser panel and a read-only MCP server for Codex and Claude Code.

## Try the example

Use Node 24 LTS and pnpm 11. From the repository root:

```sh
pnpm install --frozen-lockfile
cd examples/pilot
pnpm exec testsight open
```

In another terminal, run `npm test` from the same example directory. The example deliberately exits with code 1. The panel shows 30 failures with the message “Fixture database unavailable”, one pass and one skip. Click the group, then a test, to see its project stack frames. Stop the panel with Ctrl+C. The reporter continues to record when the panel is closed.

Open Claude Code in that directory, approve the project MCP server when prompted, and ask “What failed in the last run? Show me the shared error and one affected test.”

For Codex, open a **new local chat in this repository** after running the example. The root project configuration points to the example's test history. Ask “Use testsight to summarize the last run and show one affected test.” The same configuration works with the Codex CLI from the repository root. A fresh checkout has no test history until you run the example.

## Install in another Vitest 4 project

Run `npm pack` in the testsight repository. In the target project, install the resulting archive and preview configuration changes:

```sh
npm install --save-dev /path/to/testsight-0.1.0-alpha.2.tgz
npx testsight init
npx testsight open
```

Run your existing test command in a second terminal. Use `open --no-browser` to print a single-use local link. To open a fresh browser session, restart the panel.

By default, init configures both agents. Use `npx testsight init --agent codex` to configure only Codex or `--agent claude` for Claude Code. When upgrading from alpha.1, install the new archive and rerun init. Existing SQLite history remains available. Codex reads the project's `.codex/config.toml`, Claude Code reads `.mcp.json`. Open the configured project root in a trusted local Codex session. From that directory, `codex mcp get testsight` shows the registered server. If it is present but the summary is empty, run the project's usual Vitest command once.

Init detects Vitest, previews changes, and asks before applying them. It can create a config or update a simple static config. For custom configurations it prints the reporter entry to add to your existing list. Keep the default or any existing reporters. If your CLI explicitly passes `--reporter`, include testsight there as well. Run the panel and MCP server from the Vitest project root. CI recording is opt-in with `TESTSIGHT_ENABLE=1`.

Use `npx testsight remove` to undo managed configuration. Remove a manually added reporter yourself. Local history remains in the project's ignored `.testsight/` folder. Delete that folder to erase the history after closing readers and stopping test runs.

## Data and access

The reporter writes to SQLite locally. Each run has an independent ID. A new run expires records older than 30 days. The browser polls an authenticated HTTP server bound to 127.0.0.1. The MCP server reads the same database over stdio and exposes three tools:

| Tool | Result |
| --- | --- |
| get_test_summary | Latest or specified run, counts, and a page of failure groups |
| get_failed_tests | A page of test names and paths for a group |
| get_failure_details | Selected test, short masked message and project stack frames |

Grouping compares error type, normalized first message line, and first project frame when available. A group suggests a shared symptom. Patterns mask common credentials before storage. Test names and error messages can still contain sensitive data. Testsight does not collect raw stdout, prompts or source files. An agent may send the MCP results it requests to its model provider.

## Acceptance checks

Run `pnpm test` from the repository root. The browser test uses an installed Windows Edge or Playwright Chromium. Install Chromium once with `pnpm exec playwright-core install chromium` if needed. The checks exercise real Vitest runs, configuration removal, failure to write the database, live browser updates and all three MCP tools.

Apache-2.0 licensed. A VS Code extension and support for additional test frameworks are planned.
