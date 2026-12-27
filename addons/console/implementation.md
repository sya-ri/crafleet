# How server command completion works

When you press Tab, the CLI sends the current line and cursor position to the runner.
The Java addon asks the running server for suggestions and tells the CLI which part of the line to replace.
The runner sends a command to the server only when you submit it.
For installation and key bindings, see the [operator guide](../../docs/console.md).

## Development and protocol

The [CLI controller](../../packages/adapters/src/runtime/controller.ts) exposes `capabilities()` and `completeCommand({ line, cursor }, signal)` separately from command execution.
The [runner bridge](../../packages/adapters/src/runtime/console-bridge.ts) authenticates the [Java bridge](common/dev/s7a/crafleet/console/Bridge.java) and routes replies to concurrent clients.

### Connection and settings

The runner opens an ephemeral TCP listener on `127.0.0.1` and passes the port and a separate token to the server child as `CRAFLEET_CONSOLE_PORT` and `CRAFLEET_CONSOLE_TOKEN`.
The addon connects to that port. If either variable is missing, the bridge stays inactive.
The token authorizes completion requests only. It grants no access to command submission or shutdown.

The runner also passes `CRAFLEET_CONSOLE_SETTINGS_VERSION=1` and effective values for `addon.*` and `console.maxCommandChars` via `CRAFLEET_SETTINGS_*`.
With settings version 1, Java advertises `settings-v1` in its greeting.
The runner accepts a legacy five-field greeting, but disables completion and reports `requiresAddonUpdate: true` if any of those limits differ from their defaults.
Only one authenticated addon can be active.

### Protocol v1

Each frame is a UTF-8 line terminated by LF. Separate fields with tabs.
Encode the full input line and each candidate's UTF-8 text in Base64.
Brackets below mark optional or repeated fields. The platform field is either `paper` or `velocity`.

| Sender | Fields in order                                        | Purpose                                                            |
| ------ | ------------------------------------------------------ | ------------------------------------------------------------------ |
| Addon  | `HELLO 1 token addon-version platform [settings-v1]`   | Authenticate, identify the platform and announce settings support. |
| Runner | `READY 1`                                              | Accept the connection.                                             |
| Runner | `COMPLETE request-uuid cursor base64-line`             | Request suggestions at the cursor.                                 |
| Addon  | `RESULT request-uuid [start:end:base64-candidate ...]` | Return zero or more suggestions, one field per candidate.          |
| Addon  | `ERROR request-uuid`                                   | Fail that request.                                                 |
| Runner | `CANCEL request-uuid`                                  | Abandon a pending request.                                         |

Cursor and replacement offsets count UTF-16 code units.
[Each replacement range](../../packages/core/src/ports/console.ts) must satisfy `0 <= start <= end <= cursor <= line.length`.
For example, with the cursor just after `ver` in `ver suffix`, replacing the half-open range `[0, 3)` with `version` yields `version suffix`.
The text after the cursor never enters the platform lookup.

- [Paper](paper/dev/s7a/crafleet/console/PaperConsole.java) runs `Server.getCommandMap().tabComplete` on the main thread as the console sender. It replaces the last space-delimited word up to the cursor. Suggestions supplied solely by console events fall outside this API.
- [Velocity](velocity/dev/s7a/crafleet/console/VelocityConsole.java) uses `CommandManager.offerBrigadierSuggestions` with the console source and keeps each Brigadier range.
- Both strip an initial slash for lookup and adjust the replacement range to preserve it. If the required public API is unavailable, the addon leaves completion disabled.

### Failure handling

The runner associates replies with UUIDs, so responses can arrive out of order.
An abort or timeout sends `CANCEL` while connected. Replies for unknown or expired IDs are ignored.
A malformed candidate fails its request. Disconnecting rejects outstanding requests and leaves ordinary commands available.
The Java bridge retries after a delay.

Defaults allow 32 pending requests, 256 candidates per response and 65,536 bytes per frame.
Java stops appending candidates at the 60,000-byte response limit.
The runner allows three seconds for authentication and 1.5 seconds for each completion.
Use the [settings catalog](../../docs/settings.md#catalog) for the configurable bounds and [integration tests](../../tests/integration/console-addon.test.ts) for cancellation, old peers and malformed replies.

## Build and package

Follow the [shared addon commands](../README.md#commands) from the repository root.
[addon.json](addon.json) targets Java 8 for Paper and Java 17 for Velocity.
[dependencies.lock.json](dependencies.lock.json) pins compile-time APIs. Keep the [platform descriptors](resources/) in sync with the Java entry points.

The builder writes `crafleet-console-paper.jar`, `crafleet-console-velocity.jar`, `SHA256SUMS` and `manifest.json` under `artifacts/console/`.
Rebuild the CLI after changing those JARs. It embeds the artifact hashes and sizes.
The [release workflow](../../docs/releasing.md) checks the signed release and verifies the exact GitHub assets before publishing npm.

## Runtime verification

After building, choose the relevant entries in [servers.lock.json](servers.lock.json).
Set the Java homes for those entries using `CRAFLEET_JAVA8`, `CRAFLEET_JAVA17`, `CRAFLEET_JAVA21` or `CRAFLEET_JAVA25`.
Only after accepting the [Minecraft EULA](https://www.minecraft.net/eula) may you set `CRAFLEET_E2E_EULA=true` for Paper tests.

The [test harness](test-servers.mjs) matches `CRAFLEET_ADDON_TARGET` as a substring of `kind-version-build`.
For example, this checks the pinned Velocity JAR sizes and hashes, then runs the Velocity cases.

```sh
CRAFLEET_ADDON_TARGET=velocity node addons/test-servers.mjs --prepare
CRAFLEET_ADDON_TARGET=velocity pnpm test:addons
```

Use `paper-1.8.8` for the legacy Paper builds, or omit the filter to run the [full matrix](../README.md#runtime-verification-and-ci).
Preparation downloads missing server JARs without launching Java.
For Paper 1.8.8 the runtime harness also supplies the original Mojang JAR from the official URL and checks the SHA-256 pinned by Paperclip. Build 443's original S3 URL is unavailable.

The tests start disposable servers with isolated ports and a loopback listener.
Supported cases must authenticate, return nonempty candidates within the prefix range, stay running during completion, reconnect and accept normal command input.
Velocity 3.4.0-SNAPSHOT build 506 is a negative control. It must stay disconnected.

Each passing case updates `artifacts/console/runtime-verification.json`.
Filtered runs retain earlier results for other targets, so check the recorded build and addon version before using the evidence.
For failures, read `addon-test.log` and `addon-responses.log` under `.test-tmp/addon-console-<kind>-<build>-*/`.
Mark a build as verified in the [CLI catalog](../../packages/core/src/domain/addons.ts) only after its runtime checks pass on the listed platform and Java version.
