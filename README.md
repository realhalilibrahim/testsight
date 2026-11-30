# testsight

See Vitest 4 results in a local browser panel and ask Codex or Claude Code about failures. Use Node.js 24 LTS.

## Install in a Vitest project

Download the npm archive from [GitHub Releases](https://github.com/realhalilibrahim/testsight/releases). From the Vitest project root, install that file (replace the path with your download):

```sh
npm install --save-dev /path/to/testsight-VERSION.tgz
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
