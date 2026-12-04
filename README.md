# testsight

Group Vitest failures locally. Ask Codex or Claude Code about the same run without pasting terminal logs.

## Demo

![A Vitest run with 30 failures in one group, one selected failure, and a summary of the same run from Testsight MCP in Codex](https://raw.githubusercontent.com/realhalilibrahim/testsight/main/docs/test-review.gif)

The bundled example intentionally fails 30 checkout tests at the same assertion. In Codex, ask “Use Testsight to summarize the last run and show one failure.” The recorded run had **30 failed in one group, 1 passed, 1 skipped**. For `checkout 1`, Testsight returned expected `200`, received `503`, at `sample.test.js:4:47`.

## Install in a Vitest project

From a Vitest 4 project using Node.js 24 LTS, install the GitHub release in one command:

```sh
npm install -D https://github.com/realhalilibrahim/testsight/releases/download/v0.1.0-alpha.7/testsight-0.1.0-alpha.7.tgz
```

The panel opens in dark mode by default. Passed tests are green and failed tests red, and each status also has its own shape (hollow circle, diamond, dash), so results stay readable without color. Use the Theme menu to switch to Light or System.

Set up the reporter and open the panel:

```sh
npx testsight init
npx testsight open
```

1. Review the changes printed by init. For one agent, use `init --agent codex` or `init --agent claude`. If init reports a custom config, add `testsight/reporter` to your existing Vitest reporters. Keep `default` if you use the default reporter.
2. Run your normal test command in a second terminal. If it passes reporters on the command line, include `--reporter=testsight/reporter` there. The panel shows run counts and groups similar errors. Select a group, then a test, to see the error location.
3. Start a new local Codex or Claude Code session in the project. Review the project trust or MCP prompt, then ask “Use testsight to summarize the last run and show one failed test.” Empty history means you need to record a run. In CI, recording requires `TESTSIGHT_ENABLE=1`.

Stop the panel with Ctrl+C. To uninstall, run `npx testsight remove`, remove any manually added reporter, then run `npm uninstall testsight`. To erase history, close active runs and remove the project's `.testsight/` directory.

## Try the source example

```sh
pnpm install --frozen-lockfile
pnpm build
cd examples/pilot
pnpm exec testsight open
```

Run `npm test` in another terminal in `examples/pilot`. Expect one pass, one skip and 30 intentional failures in one group. Open Codex at the repository root or Claude Code in the example directory.

## Privacy and development

The reporter stores results in local SQLite. Error messages may contain sensitive information even after masking. An agent may send requested results to its model provider. See [security details](SECURITY.md).

Panel links expire after 10 minutes and authenticated sessions after one hour. Restart the panel for a new link. SQLite history has a 64 MiB main database cap for new or below-quota databases. Its temporary journal is monitored separately. When storage fills, tests continue and the reporter stops recording the affected run.

Use pnpm 11. For the acceptance suite, install Chromium with `pnpm exec playwright-core install chromium`, then run `pnpm test`. This builds the TypeScript source and tests the resulting JavaScript. To create a local installation archive, run `npm pack` after installing dependencies.

[Apache License 2.0](LICENSE).
