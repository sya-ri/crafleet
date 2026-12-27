# Automation contract

Run scripts with `--json` and parse stdout separately from stderr, where Crafleet writes deprecation warnings.
Tables, progress messages and completion suggestions vary with terminal width, settings and CLI version.

| Invocation with `--json` | How to read the response |
| --- | --- |
| Finite commands such as `logs` without `--follow`, plus all dry runs (even `run --dry-run`) | Read one JSON document and check the exit code. |
| `logs --follow`, `run`, `supervise` | Read [newline-delimited JSON (NDJSON)](#read-a-stream) until the final result or error, then check the exit code. |
| [`console`](#json-console-sessions) | Send and receive NDJSON. Check each command reply as well as the session result and exit code. |

## Inspect the installed CLI

```sh
crafleet --version --json
crafleet deploy apply --help --json
crafleet recover --help --json
```

`--version` returns the installed version in `result.version`.
To check for a particular feature, inspect that command's `--help --json` result.
For example, a client offering `recover --keep-runtime` can look for `name: "keepRuntime"` in `result.options` and read the flag spelling from `flags`.

Help includes a display string (`help`) and a structured `result` with the command, usage, description, arguments, options, subcommands (`commands`) and policy.
The `result.policy` for `deploy apply` tells a client that the command can change several projects and needs complete groups.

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

Select a project directory with `-C`, match names or workspace paths with repeated `--filter` options, or select all members with `-r`.
At a workspace root without its own project, multi-project reads such as `status` default to all projects.
When a [selection](workspaces.md#select-projects) is required, JSON, CI, non-terminal and `--yes` invocations fail with `INPUT_REQUIRED` instead of opening the picker.

The selection changes the shape of `result`. For a project that has never started, `crafleet -C servers/lobby status --json` returns one object.

```json
{"ok":true,"result":{"status":"stopped","intent":null}}
```

At the workspace root, `crafleet --filter lobby status --json` returns an array even for one match.

```json
{"ok":true,"result":[{"project":"lobby","status":"stopped","intent":null}]}
```

Both replies are successful even though the server is stopped. The same is possible for `unknown`.
`status` reports the observed process state and `intent` the state the supervisor should maintain.
To verify a rollout, compare the running server's launch ID (`activeId`) with `active` in its [deployment plan](deployments.md).

## Results and exit codes

**Require both exit code 0 and `ok: true`.** Then check the command-specific `result`, which can be null.
On failure, `ok` is false and `error` contains `code`, `message` and an optional `hint`.
Usage, missing-input and confirmation errors can include the command description in `error.input`.
Branch on `error.code` and allow extra fields.

This Node.js check succeeds only when the lobby reports `running`. It assumes Linux or macOS with `crafleet` on `PATH`.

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

| Exit code | Meaning for a script |
| --- | --- |
| 0 | The command succeeded. Some targets may still have been skipped. |
| 1 | Execution failed. Check the error and server state before retrying. |
| 2 | Invalid arguments, missing input or a rejected request. Look at `error.input`, command help or individual console replies. |
| 3 | A prerequisite, safety check or operation failed. The error code or diagnostics identify the cause. |
| 4 | Some targets failed or an operation needs [recovery](recovery.md). Check each affected project before retrying. |
| 130 | The command was cancelled. Earlier changes can still have taken effect. |

### Preserve partial results and warnings

`doctor --json` can exit 3 with `CHECK_FAILED` and still return diagnostic lists in `result`.
A diagnostic with status `fail`, or `unknown` with `required: true`, fails the check.
A skipped backup repository means automatic backups are disabled.

A multi-project operation can continue after an independent project or group fails, while cancellation can leave later projects untouched.
For `PARTIAL_FAILURE`, find the entries with `ok: false`. Each gives a `project` or `group`, a `code` and a `message`.
For example, if only one of two independent restarts failed, retry just that project after checking its state.

Successes and failures can both include `warnings`, an array of objects with `code`, `message` and optional `target`.
Save live capture, migration and deployment warnings with the affected operation.
If the response is missing or truncated, query state before resubmitting a change.

## Consent and previews

- `--json` suppresses prompts. Supply required inputs explicitly, including plugin sources for `plugins add`.
- `--yes` confirms the requested operation. It cannot select targets, supply missing values or bypass safety checks.
- **Paper `init`, `start`, `run` and `restart` can record fresh [Minecraft EULA](https://www.minecraft.net/eula) consent with `--yes`.** Use the flag only after explicit agreement. CI, JSON and noninteractive runs cannot prompt for fresh consent. Dry runs never record it. `install` and `deploy apply` do not accept it.
- `--force` acknowledges consistency risks for live file operations. With `deploy apply` on a running server, it permits a settings-only deployment without a cold backup. With `stop`, it requests forced termination. Confirmation with `--yes` is separate.
- `doctor --json`, `doctor --dry-run` and `doctor --yes` leave shell settings alone. Use `completion install <shell> --yes` for an explicitly authorized noninteractive installation.

`install --dry-run` can list unresolved artifacts without downloading them. `restart --dry-run` shows a deployment plan without testing shutdown, backup or readiness.
An online catalog search can still contact a provider during a preview.
`--offline` prevents artifact-provider requests. Required [artifacts and backup tools](operations.md#check-the-cache-before-offline-maintenance) and repository access must still be available.

## Read a stream

Decode UTF-8 across reads and buffer incomplete lines. Each complete line contains one JSON object.
For `event: "log"`, the `text` field can contain several log lines and terminal formatting. Escape it for the destination before displaying it.

A completed stream emits `event: "result"` with the usual result envelope.
An error can instead arrive as a failure envelope with no `event`, including before the first log.
A quiet `supervise` process may produce no records until it exits.

Ctrl-C detaches from `logs --follow` or `console` and leaves Java running. In `run`, it requests shutdown.
Stopping [supervision](operations.md#supervision) gracefully stops Java while preserving the recorded intent.

## JSON console sessions

Send one UTF-8 JSON object per stdin line to a single running server.
This POSIX shell command asks Paper for the player list and closes stdin.

```sh
printf '%s\n' '{"id":"players-1","command":"list"}' | crafleet -C servers/lobby console --json
```

On a successful write to Java's stdin, the console replies with a `command` event.

```json
{"event":"command","id":"players-1","ok":true,"result":{"sent":true,"execution":"unconfirmed"}}
```

`execution: "unconfirmed"` means Crafleet cannot tell whether the game ran the command. The pipe can close before Paper logs the player list.
To wait for the response, keep stdin open and drain stdout while sending commands. Logs arrive independently and carry no request ID.

| Event | Fields and meaning |
| --- | --- |
| `connected` | `result` includes the runner `pid`, `javaPid`, launch `activeId`, `maxInputBytes` and `maxCommandBytes`. |
| `log` | `text` from recent or live output. |
| `log-reset` | The log changed underneath the reader. Recent output can follow again. |
| `command` | Request `id` when known, `ok` and either `result` or `error`. |
| `disconnected` | `result.reason` and `serverStopped: false`. Detaching sends no stop command. A previously submitted `stop` can still shut down Java. |
| `result` | Final envelope with `sent`, `failed`, `reason`, `detached`, `serverStopped` and `exitCode` under `result`. |

### Request limits and failures

Only `id` and `command` are accepted. Crafleet sends commands in input order and echoes each ID.
Use a distinct ID per request. Sending the same ID twice can send the command twice.

| Input | Default limits | Setting |
| --- | --- | --- |
| `id` | Nonempty string, up to 128 UTF-16 code units | `console.maxRequestIdChars` |
| Entire input line | Up to 16,384 UTF-8 bytes, excluding the line feed | `console.maxJsonInputLineBytes` |
| `command` | Nonblank, single line, no NUL, up to 8,192 UTF-8 bytes as a JSON string including quotes and escapes | `console.maxJsonCommandBytes` |

The runner also enforces the command length and IPC frame limits it loaded at startup.
If you see `RUNNER_SETTINGS`, check `console.maxCommandChars` and `runtime.maxIpcFrameBytes` before restarting.

Invalid UTF-8, malformed JSON or an invalid ID yields `CONSOLE_INPUT`.
An oversized line yields `CONSOLE_INPUT_SIZE`. Invalid commands and extra fields with a valid ID yield `CONSOLE_COMMAND`.
The next line can still run. Any rejected request makes the final session result unsuccessful.

At EOF, Crafleet processes the last line even without a trailing newline, then detaches.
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
