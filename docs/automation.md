# Automation contract

Use `--json` for machine-readable stdout. Keep stderr separate so that a deprecation warning cannot corrupt the input to your parser.
Human tables, progress text and completion suggestions can change with terminal width, settings and CLI version.

| Invocation with `--json` | Stdout | When to evaluate the outcome |
| --- | --- | --- |
| A finite command, including `logs` without `--follow` | One JSON document | After the process exits |
| A dry run, including `run --dry-run` | One JSON document | After the preview exits |
| `logs --follow`, `run`, `supervise` | Newline-delimited JSON (NDJSON) | After the final result or an error and process exit |
| [`console`](#json-console-sessions) | NDJSON in both directions | Per request, then for the entire session |

## Inspect the installed CLI

```sh
crafleet --version --json
crafleet deploy apply --help --json
crafleet recover --help --json
```

The first command returns the installed CLI version in `result.version`.
Help returns human-readable `help` and a structured `result` containing the command, usage, description, arguments, options, subcommands (`commands`) and policy.
For example, check for an option named `keepRuntime` in `result.options` before offering `recover --keep-runtime`.
The option's `flags` field gives the actual spelling.

An executable command's `result.policy` describes how to invoke it.
For example, `deploy apply` reports the following policy.

```json
{
    "effect": "change",
    "target": "multiple",
    "completeGroup": true,
    "json": "document",
    "inputs": []
}
```

| Field | Interpretation |
| --- | --- |
| `effect` | `read` or `change`. An interactive setup offer, such as the one in `doctor`, is listed separately under `interactiveSetup`. |
| `target` | `none`, `single`, `multiple` or `recovery-unit`. A recovery unit is one standalone project or one group. |
| `completeGroup` | Select every member of each affected recovery group when true. |
| `json` | `document` for a finite response, `stream` for NDJSON, `follow` when streaming depends on `--follow`. Dry runs are finite. |
| `inputs` | Explicit alternatives to prompts. For example, backup setup accepts either `--password-env` or `--password-file` in addition to its path. |

A command group can have a null policy. Inspect the subcommand you intend to run.
Common flags work before or after subcommands. Place them before the `--` end-of-options marker.

## Select the target

Use `-C` for a project directory, repeated `--filter` options for matching project names or workspace-relative paths, or `-r` for all members.
At a workspace root, multi-project read commands such as `status` can default to all projects.
JSON, CI, non-terminal and `--yes` invocations never open the project picker.
Missing required selections fail instead. See [workspace selection](workspaces.md#select-projects).

The shape of a status result depends on how you selected the target.
For example, `crafleet -C servers/lobby status --json` can report a project that has never started.

```json
{"ok":true,"result":{"status":"stopped","intent":null}}
```

At the workspace root, `crafleet --filter lobby status --json` returns an array even for one match.

```json
{"ok":true,"result":[{"project":"lobby","status":"stopped","intent":null}]}
```

An inspection can succeed while the server is stopped or its state is `unknown`.
Check `status` for the observed process state and `intent` for the supervisor's desired state.
For a running server, `activeId` identifies the installation used at launch.
Compare it with `active` in the matching [deployment plan](deployments.md) when checking a rollout.

## Results and exit codes

A successful document contains `ok: true` and a command-specific `result`, which can be null.
A failure contains `ok: false` and an `error` with `code`, `message` and optional `hint`.
Usage, missing-input and confirmation errors can include the command description in `error.input`.
Branch on codes and accept additional fields.

**Require both exit code 0 and `ok: true`.** Then inspect the result for the condition your job needs.
This Node.js example runs on Linux or macOS with `crafleet` on `PATH`.
It succeeds only when a single, explicitly selected server reports `running`.

```js
import { spawnSync } from "node:child_process"

const cli = spawnSync("crafleet", ["-C", "servers/lobby", "status", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"]
})
if (cli.error) throw cli.error

const reply = JSON.parse(cli.stdout)
if (cli.status !== 0 || reply.ok !== true) {
    console.error(reply.error?.code ?? "Status check failed")
    process.exitCode = cli.status || 1
} else if (reply.result.status !== "running") {
    console.error("Server state", reply.result.status)
    process.exitCode = 1
}
```

| Exit code | Meaning | Response |
| --- | --- | --- |
| 0 | Command succeeded | Check the requested state, including any skipped targets. |
| 1 | Execution failure | Inspect the error and actual server state before retrying. |
| 2 | Invalid arguments, missing input or rejected requests | Check `error.input`, command help or individual console replies. |
| 3 | A prerequisite, safety check or operation failed | Inspect diagnostics and resolve the specific failure. |
| 4 | Partial failure or recovery required | Identify affected projects and [check recovery state](recovery.md) before retrying. |
| 130 | Operation cancelled | Check what completed before cancellation. |

### Preserve partial results and warnings

A failed check can return both `error` and `result`.
For example, `doctor --json` can exit 3 with `CHECK_FAILED` and retain the diagnostic lists.
A diagnostic with status `fail`, or `unknown` with `required: true`, fails the check.
A skipped backup repository means automatic backups are disabled.

A multi-project operation can continue after one independent project or group fails.
For `PARTIAL_FAILURE`, inspect the per-target results. A failed entry identifies a `project` or `group` alongside `ok: false`, `code` and `message`.
Do not replay a successful restart just because a second project failed.
Cancellation can end a batch before later projects run.

Success and failure envelopes can both carry `warnings`, an array of objects with `code`, `message` and optional `target`.
Preserve live capture, migration and deployment warnings with the affected operation.
A missing or truncated response leaves the outcome uncertain. Query state before resubmitting a change.

## Consent and previews

- `--json` suppresses prompts. Supply required inputs explicitly, including plugin sources for `plugins add`.
- `--yes` confirms the requested operation. It cannot select targets, supply missing values or bypass safety checks.
- **Paper `init`, `start`, `run` and `restart` can record fresh [Minecraft EULA](https://www.minecraft.net/eula) consent with `--yes`.** Use the flag only after explicit agreement. CI, JSON and noninteractive runs cannot prompt for fresh consent. Dry runs never record it. `install` and `deploy apply` do not accept it.
- `--force` has command-specific consequences. On live file operations it acknowledges the consistency risks. On a running `deploy apply` it skips the cold backup for eligible settings. On `stop` it requests forced termination. It does not supply `--yes`.
- `doctor --json`, `doctor --dry-run` and `doctor --yes` leave shell settings alone. Use `completion install <shell> --yes` for an explicitly authorized noninteractive installation.

A dry run previews the requested operation. For example, `install --dry-run` can list unresolved artifacts without downloading them, and `restart --dry-run` shows a deployment plan without exercising shutdown, backup or readiness.
An online catalog search can still contact a provider during a preview.
`--offline` prevents artifact-provider requests. Required [artifacts and backup tools](operations.md#check-the-cache-before-offline-maintenance) and repository access must still be available.

## Read a stream

Parse one complete JSON object per line, even when a read returns several records or splits a UTF-8 character.
A log record has `event: "log"` and `text`. One record may contain multiple log lines.
Log text can contain terminal formatting. Treat it as data when displaying it elsewhere.

A completed stream emits `event: "result"` with the usual result envelope.
An error can instead arrive as a failure envelope with no `event`, including before the first log.
A quiet `supervise` process may produce no records until it exits.

Interrupts have different consequences.
Detaching from `logs --follow` or `console` leaves Java alone.
Interrupting `run` requests shutdown. Stopping [supervision](operations.md#supervision) gracefully stops Java while preserving the recorded intent.

## JSON console sessions

Connect to one running server with `crafleet -C servers/lobby console --json`.
Send one UTF-8 JSON object per stdin line.
For a single player list request to Paper, this POSIX shell example sends the request and closes stdin.

```sh
printf '%s\n' '{"id":"players-1","command":"list"}' | crafleet -C servers/lobby console --json
```

The acknowledgement for a successful write looks like this.

```json
{"event":"command","id":"players-1","ok":true,"result":{"sent":true,"execution":"unconfirmed"}}
```

This confirms delivery to Java's stdin. It cannot confirm game-level execution.
The pipe can close before the game logs its response.
For a persistent session, keep stdin open and drain stdout while sending commands.
Logs arrive independently and carry no request ID.

| Event | Fields and meaning |
| --- | --- |
| `connected` | `result` includes the runner `pid`, `javaPid`, launch `activeId`, `maxInputBytes` and `maxCommandBytes`. |
| `log` | `text` from recent or live output. |
| `log-reset` | The log changed underneath the reader. Recent output can follow again. |
| `command` | Request `id` when known, `ok` and either `result` or `error`. |
| `disconnected` | `result.reason` and `serverStopped: false`. Detaching sends no stop command. A previously submitted `stop` can still shut down Java. |
| `result` | Final envelope with `sent`, `failed`, `reason`, `detached`, `serverStopped` and `exitCode` under `result`. |

### Request limits and failures

Only `id` and `command` are accepted.
Requests run in input order. IDs are echoed without deduplication, so use a distinct ID per request.
The following limits are defaults.

| Input | Validation | Setting |
| --- | --- | --- |
| `id` | Nonempty string, up to 128 UTF-16 code units | `console.maxRequestIdChars` |
| Entire input line | Up to 16,384 UTF-8 bytes, excluding the line feed | `console.maxJsonInputLineBytes` |
| `command` | Nonblank, single line, no NUL, up to 8,192 UTF-8 bytes as a JSON string including quotes and escapes | `console.maxJsonCommandBytes` |

The runner also enforces the command length and IPC frame limits it loaded at startup.
If you see `RUNNER_SETTINGS`, check `console.maxCommandChars` and `runtime.maxIpcFrameBytes` before restarting.

Invalid UTF-8, malformed JSON or an invalid ID yields `CONSOLE_INPUT`.
An oversized line yields `CONSOLE_INPUT_SIZE`. Invalid commands and extra fields with a valid ID yield `CONSOLE_COMMAND`.
The next line can still run. Any rejected request makes the final session result unsuccessful.

EOF processes a final unterminated line and detaches after processing the accepted input.
Slow stdout pauses both input and log reading.
A signal, input error, broken output pipe or the original runner ending also detaches the session.
A send failure ends the session without reconnecting or resending.
A command with no acknowledgement may already have reached Java. Verify its effect before retrying.

For an established session, failed requests give exit code 2.
Otherwise `eof` and `signal` give 0, while `server-ended`, `input-error` and `output-closed` give 3.
The default output flush deadline on detachment is one second (`console.jsonOutputFlushTimeoutMs`).
If the pipe cannot drain, the final records may be missing.

## Runtime limits

Use `crafleet -C servers/lobby settings show --json` for effective limits and their sources.
See the [settings catalog](settings.md#catalog) and [restart requirements](settings.md#when-changes-apply) before changing a client or runner limit.
