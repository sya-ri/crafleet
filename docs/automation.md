# Automation contract

Use explicit targets (`-C <project>`, `--filter`, or `-r`) and `--json`. Human tables, progress messages, and completion suggestions are not stable interfaces. JSON, CI, non-terminal, and `--yes` invocations never open a project picker; `--yes` does not choose a target.

| Command | Stdout | Completion |
| --- | --- | --- |
| Finite commands, including ordinary `logs` and dry runs | One [JSON document](#results-and-exit-codes) | Check `ok` and the exit code. |
| `logs --follow`, `run` and `supervise` with `--json` | One JSON record per line | Read through the terminal result or error. |
| [`console --json`](#json-console-sessions) | Request acknowledgements and log records as NDJSON | A write acknowledgement cannot confirm game-level execution. |

## Results and exit codes

Finite commands write one JSON document to stdout:

```json
{"ok":true,"result":{}}
```

```json
{"ok":false,"error":{"code":"…","message":"…","hint":"…"}}
```

`hint` is optional. Failed checks and partial workspace operations can retain `result` beside `error`. Check both `ok` and the exit code; the presence of results does not mean success.

Success and error envelopes can also contain `warnings: [{code, message, target?}]`. Live capture, migration and settings deployment use these warnings to describe consistency, activation and backup limitations. JSON warnings remain in the single stdout document; human warnings appear on stderr before changes. `--force` acknowledges the supported live-operation risks without an additional prompt, but does not imply `--yes` for existing confirmations or bypass other checks.

| Exit code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected failure |
| 2 | Invalid input |
| 3 | Safety or check failure |
| 4 | Partial operation or recovery required |
| 130 | Cancellation |

`logs --follow`, `run`, `supervise`, and `console --json` use NDJSON. Log records have `event: "log"` and `text`; normal completion has `event: "result"` with the result envelope. Errors use the error envelope. Non-followed `logs` and dry runs are finite.

`--json` works before or after subcommands and suppresses terminal decoration and prompts. Missing input or confirmation returns an error with safe `input` command metadata. `--help --json` includes human help plus structured arguments, options, subcommands, and policies for target cardinality, effects, grouping, and framing. Tolerate additional fields and preserve error codes.

## Consent and previews

`--yes` confirms an authorized operation; it does not bypass preflight checks. On Paper `init`, `start`, `run`, and `restart`, it can also record fresh Minecraft EULA acceptance. Supply it only after explicit consent. CI, JSON, and noninteractive runs cannot obtain fresh consent through a prompt. `--dry-run` never records consent, and neither `install` nor `deploy apply` accepts the EULA.

`doctor --json`, `doctor --dry-run` and `doctor --yes` remain read-only. Persistent completion setup is a separate explicit `completion install <shell> --yes` operation. `--offline` prevents network artifact retrieval; it does not supply missing cached artifacts or backup prerequisites.

## JSON console sessions

Select one running project with `crafleet -C servers/lobby console --json`. Write one UTF-8 request per stdin line:

```json
{"id":"1","command":"list"}
```

| Event | Payload |
| --- | --- |
| `connected` | Runner PID, Java PID, active installation ID, and input limits. |
| `log` | `text`. |
| `log-reset` | Log rotation notification. |
| `command` | Request `id`, `ok`, and `result` or `error`. |
| `disconnected` | Reason and `serverStopped: false`. |
| `result` | Final result envelope with sent/failed counts and exit code. |

A successful command acknowledgement is `{"sent":true,"execution":"unconfirmed"}`. It confirms the Java stdin write, not game-level execution. Asynchronous logs cannot be attributed to a request.

Requests run in input order. Only `id` and `command` are accepted. IDs are 1–128-character strings and are echoed without deduplication. Choose unique IDs for correlation. Lines are limited to 16,384 bytes; commands must be nonempty, single-line, NUL-free, and at most 8,192 bytes as a JSON-encoded string. Invalid UTF-8, JSON, or oversized lines produce request errors, then processing resumes at the next line. EOF processes a final unterminated line. Any rejected request makes the session exit nonzero.

Slow stdout pauses input and log reads. EOF drains accepted input then detaches; Ctrl-C, a broken pipe, or the original runner ending also detaches. Sessions never stop the server, reconnect, or resend automatically. A command interrupted before acknowledgement may already have reached Java; inspect state before resending.

`serverStopped: false` describes detachment, not current server state: a submitted `stop` command can still stop Java. An output pipe that cannot drain within one second of detachment is closed, so final events may be unavailable.

## Runtime limits

Use `crafleet settings show --json` to inspect effective values and their sources.
See [settings precedence](settings.md#precedence) and the [catalog](settings.md#catalog) for supported overrides.
