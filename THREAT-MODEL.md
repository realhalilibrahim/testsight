# Pilot security boundaries

- **Reporter** treats test names, paths and errors as input. It truncates stored fields and masks common credential patterns. Raw console output is outside the recording schema.
- **Panel** binds to IPv4 loopback, checks Host and Origin, and exchanges a single-use fragment for a random session token. The browser keeps the token in per-origin session storage and sends it in a request header. It renders test output as text.
- **MCP** opens SQLite read-only. Its three tools return bounded pages of test data. An agent should treat messages and stack frames as untrusted input.
- **Setup** previews changes, checks project configuration paths and tracks edits for removal. Review custom configurations and trust only projects you control.
- **Limits** include same-user access to project files, secrets in unfamiliar formats, interrupted runs and the agent's own permissions. An interrupted reporter can leave a run marked running. Masking and error grouping are heuristic.

The acceptance suite covers selected failure modes. Use [private reporting](SECURITY.md) for a suspected vulnerability.

## Review before extending the pilot

| Surface | Additional checks when the feature ships |
| --- | --- |
| Importers and coverage | Size and record limits, safe XML parsing, malformed files and migrations |
| Editor integration | Restricted webview resources, validated messages, workspace-only file navigation |
| Agent hooks | Explicit opt-in, bounded execution time and structured arguments |
| Distribution | Verify the tested commit and archive digest, review dependency changes and limit publishing permissions |

The [original design checklist](https://github.com/realhalilibrahim/testsight/blob/v0.1.0-alpha.2/THREAT-MODEL.md) records proposed controls for the broader roadmap.
