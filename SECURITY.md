# Reporting a security issue

Use [GitHub private vulnerability reporting](https://github.com/realhalilibrahim/testsight/security/advisories/new) to contact the maintainer. Include the affected version and operating system. Use synthetic test data and redact credentials, file paths and private project details.

## What the pilot verifies

The acceptance suite checks that anonymous panel requests and foreign origins are rejected, a sample bearer credential is masked, and the MCP interface exposes three read-only tools. It also checks that a storage failure preserves Vitest's exit status. The suite also covers expired and damaged history, hard-linked storage, invalid setup records, session reuse and requests with unexpected bodies. CI runs these checks on Windows, Linux and macOS.

The browser panel listens on loopback. The local account running the project can access its SQLite data. Pattern matching can miss secrets in custom formats. When you ask a remote coding agent to read test results, it can send the returned text to its model provider.

## Verifying a release

Match the release tag to the commit in the linked passing CI run. Compare the downloaded archive's SHA-256 with the release digest before installing it. On Windows, use `Get-FileHash -Algorithm SHA256 <archive>`. On macOS or Linux, use `shasum -a 256 <archive>`.
