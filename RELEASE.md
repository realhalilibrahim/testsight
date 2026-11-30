# Pilot releases

1. Push the reviewed Apache-2.0 source to the public `realhalilibrahim/testsight` repository. Keep the local telemetry configuration, credentials, dependencies and SQLite history out of Git. Check the staged file list before the first push.
2. Wait for the Pilot acceptance workflow to pass on Linux, macOS and Windows for the same commit. From its clean checkout run `pnpm install --frozen-lockfile`, then `npm pack --dry-run` and `npm pack`. Check the archive contents against the package allowlist.
3. Tag that commit `v0.1.0-alpha.2`. Create a GitHub **pre-release** for the tag, attach the generated `testsight-0.1.0-alpha.2.tgz` and link to the installation instructions. Pilot users can install the downloaded archive directly as a dev dependency.
4. Offer the pilot to three independent Vitest projects. Record setup problems, incorrect counts and actual usage with permission.
5. Add npm distribution under the `alpha` dist-tag once package ownership and publication are configured. Check name availability immediately before publishing. Link the npm trusted publisher to the exact GitHub repository and release workflow. If the initial package requires account setup or a first owner-authenticated publish, complete that with the maintainer's npm account and 2FA. For subsequent releases use a GitHub-hosted runner with OIDC, `id-token: write` and `npm publish --access public --tag alpha`.

References: [GitHub releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases), [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
