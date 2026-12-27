# Automation contract

Use `--json` and parse stdout separately from stderr, where Crafleet writes deprecation warnings.
Keep stdin closed unless the command accepts a request stream.
Human output varies with terminal width, settings and CLI version.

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
For example, before offering `recover --keep-runtime`, find `name: "keepRuntime"` in `result.options` and read the flag spelling from `flags`.
If it is missing, leave that action unavailable.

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

Use `-C` for one project directory, `--filter` for names or workspace paths, or `-r` for every workspace member.
At a workspace root without its own project, multi-project reads such as `status` default to all projects.
When a selection is required, JSON, CI, non-terminal and `--yes` invocations fail with `INPUT_REQUIRED` instead of opening the picker.

Repeated filters select the union of their matches.
Before changing several servers, issue `status --json` with the same [filters](workspaces.md#select-projects) and compare the returned project names with the intended set.
One misspelled filter can leave a smaller selection that still succeeds.

The selection changes the shape of `result`. For a project that has never started, `crafleet -C servers/lobby status --json` returns one object.

```json
{"ok":true,"result":{"status":"stopped","intent":null}}
```

At the workspace root, `crafleet --filter lobby status --json` returns an array even for one match.

```json
{"ok":true,"result":[{"project":"lobby","status":"stopped","intent":null}]}
```

Both requests succeed even though the server is stopped.
The same is possible for `unknown`. Read `status` for the observed state and `intent` for what the supervisor should maintain.

## Results and exit codes

**Require both exit code 0 and `ok: true`.** Then check the command-specific `result`, which can be null.
On failure, `ok` is false and `error` contains `code`, `message` and an optional `hint`.
Usage, missing-input and confirmation errors can include the command description in `error.input`.
Branch on `error.code` and allow extra fields.

To check that a server actually launched the installation you approved, record its `pending` ID from `crafleet -C servers/lobby deploy plan --json` before restarting.
The plan always returns an array. Each project row contains its own `status` object and the `active` and `pending` IDs.

After the restart, save this as `check-rollout.mjs` and run `node check-rollout.mjs EXPECTED_ID` with the recorded ID.
The example assumes Linux or macOS with `crafleet` on `PATH` and one project in `servers/lobby`.

```js
import { spawnSync } from "node:child_process"

const expected = process.argv[2]
if (!expected) throw new Error("Pass the reviewed installation ID")

const args = ["-C", "servers/lobby", "deploy", "plan", "--json"]
const cli = spawnSync("crafleet", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"]
})
if (cli.error) throw cli.error

const reply = JSON.parse(cli.stdout)
if (cli.status !== 0 || reply.ok !== true) {
    console.error(reply.error?.code ?? "Plan check failed")
    process.exitCode = cli.status || 1
} else {
    const [plan] = reply.result
    const running = plan?.status.status === "running"
    if (!running || plan.active !== expected || plan.status.activeId !== expected) {
        console.error("Expected installation is not running", expected)
        process.exitCode = 1
    }
}
```

The check fails if the process stopped, an older installation is still running or the plan could not be read.
An ID mismatch can occur after a [live settings change](deployments.md). Check the logs and application health separately.
If the response is missing or truncated, query state before resubmitting any change.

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

A multi-project operation can continue after an independent project or group fails.
If `error.code` is `PARTIAL_FAILURE`, retain `result` even though the process exited 4.
These are example entries from a restart of two independent projects.

```json
[
    {"project":"alpha","result":{"status":"running"}},
    {"project":"beta","ok":false,"code":"STOP_TIMEOUT","message":"Stop was not confirmed."}
]
```

Find entries with `ok: false` and save their `project` or `group`, `code` and `message`.
Here alpha restarted, while beta may still be running.
Check `crafleet --filter beta status --json` before deciding whether to retry beta.
For a failed group, inspect every member. After cancellation, also check which targets never ran.

Successes and failures can both include `warnings`, an array of objects with `code`, `message` and optional `target`.
Save live capture, migration and deployment warnings with the affected operation.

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

To follow one server's logs, start a long-lived process with stdout and stderr on separate pipes.

```sh
crafleet -C servers/lobby logs --lines 30 --follow --json
```

1. Decode UTF-8 across reads and buffer incomplete lines. Parse each complete line as a separate JSON object.
2. For `event: "log"`, display or store `text`. It can contain several log lines and terminal formatting, so escape it for the destination.
3. Check for a failure envelope without `event` even before the first log. A quiet `supervise` process may produce no records until it exits.
4. On `event: "result"`, check the usual envelope and wait for the process exit code. Treat a broken stream with no final response as incomplete.

Ctrl-C detaches from `logs --follow` or `console` and leaves Java running. In `run`, it requests shutdown.
Stopping [supervision](operations.md#supervision) gracefully stops Java while preserving the recorded intent.

## JSON console sessions

Send one UTF-8 JSON object per stdin line to a single running server.
This POSIX shell example asks Paper for the player list and closes stdin.

```sh
printf '%s\n' '{"id":"players-1","command":"list"}' | crafleet -C servers/lobby console --json
```

On a successful write to Java's stdin, the console replies with a `command` event.

```json
{"event":"command","id":"players-1","ok":true,"result":{"sent":true,"execution":"unconfirmed"}}
```

`execution: "unconfirmed"` means Crafleet cannot tell whether the game ran the command. The pipe can close before Paper logs the player list.
To keep the session open, drain stdout as you write to stdin.
Wait for `connected`, check the runner identity and its limits, then match each `command` event to a request by ID.
Logs arrive independently and carry no request ID. Close stdin when you are ready to detach and keep reading until the process exits.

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
