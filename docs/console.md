# Use the server console

Run `crafleet status` in the project directory. If the server is `running`, attach to its console.

```sh
crafleet status
crafleet console
```

From a workspace root, [select one project](workspaces.md#select-projects), for example `crafleet -C servers/lobby console`.
Scripts can use the [JSON console protocol](automation.md#json-console-sessions).

If **Enable tab completion?** appears, choose **Not now** to start typing immediately.
Only Tab completion needs the [addon](#installation). You can already send commands, recall them and scroll through logs.

## Console editing and history

Type `list` on Paper or `velocity version` on Velocity and press Enter.
“Command sent” confirms delivery to the runner. Look in the log for the player list or proxy version.

| Action | Keys |
| --- | --- |
| Recall a command without sending it | Up and Down. Moving past the newest entry restores your draft. |
| Read older logs | PageUp, PageDown or the mouse wheel. Home goes to the start of the scrollback. End returns to live output. |
| Request completion with the addon connected | Tab. A single match replaces the text immediately. Text after the cursor stays in place. |
| Choose among several matches | Tab or Down moves forward. Shift-Tab or Up moves back. The selection is highlighted or bracketed. |
| Accept the selected match | Enter inserts it. Check the resulting line before pressing Enter again to send it. |
| Cancel completion | Esc dismisses suggestions or cancels an outstanding request. |
| Detach and leave the server running | Ctrl-C, or Ctrl-D on an empty line. |

Detaching leaves other clients connected. To keep a supervised server down, run [`crafleet stop`](operations.md#supervision) in your shell.
Sending `stop` through the console can trigger an automatic restart.

Avoid entering secrets. Even commands that fail to reach the server can end up in `.crafleet/console-history.json`.
Keep this file private. By default, it stores the last 1,000 nonempty entries per project and collapses consecutive duplicates.
If history cannot be loaded or saved, you can still recall and send commands in the current session.

## Installation

### Check the next server

```sh
crafleet addons info console
crafleet addons add console --dry-run
```

Check the build under **Next server**. This is the build the addon must support, even if a different build is running.
The preview uses a matching lock entry when available. It neither contacts providers nor changes the project or cache.

| Preview outcome | What it means |
| --- | --- |
| `would-prepare` | The next server is [supported](#support). Installing will prepare a pending change. |
| `needs-resolution` | The CLI needs more build information. Installation resolves the build and checks support before preparing changes. |
| `skipped` | The reason identifies the unsupported server or build. |
| `unchanged` | The addon may already be active or pending. Compare both versions with `crafleet addons`. |

### Prepare and activate the addon

```sh
crafleet addons add console
crafleet deploy plan
```

`addons add console` declares the official plugin, verifies its platform JAR and prepares the installation without restarting Java.
Explicit addon commands do not prompt for confirmation.
**Review the entire plan.** The next deployment can include other pending changes.

[Choose a deployment window](operations.md#choose-a-deployment-window) and follow the backup and group checks there.
Use `crafleet restart` for a running server or `crafleet start` for a stopped server.
If you use `crafleet deploy apply` while stopped, start the server later to test completion.

```sh
crafleet addons
crafleet console
```

After startup, `crafleet addons` should show an active version and `connected`.
In `crafleet addons --json`, the project's entry in `result.projects[]` should include `completion: true` and `addonVersion`.
Type `ver` on Paper or `vel` on Velocity and press Tab.
The console should insert a match or show suggestions. Press Ctrl-C to detach without sending the line.

### Accept the prompt on attachment

Choosing **Install addon** when you attach prepares the same pending change.
Detach, review the plan and [activate the addon](#prepare-and-activate-the-addon) during maintenance.

- **Not now** is the default and saves nothing.
- **Don't ask again for this server** saves your choice in your Crafleet home. It applies only to this project's canonical path, ignoring case on Windows, and leaves the project YAML alone.
- Esc or Ctrl-C at the question cancels attachment.

To see the prompt once after dismissing it, run `crafleet console --ask-addon` without `--yes`.
Installing or removing the addon explicitly leaves your preference intact.

## Support

`crafleet addons info console` lists the exact versions in the installed CLI's catalog, even outside a project.
New upstream versions need an explicit catalog entry.

| Server | First eligible versions | Addon bytecode |
| --- | --- | --- |
| Paper | 1.8.8, including verified public builds 443, 444 and 445 | Java 8 |
| Velocity | 3.4.0-SNAPSHOT build 507 or later in that snapshot, and stable 3.4.0 | Java 17 |

Choose Java for the server itself. The bytecode column describes only the addon.
`supported` means the catalog permits installation. A supported build can still be `untested`.
`verified` means that exact version and build passed a runtime check on the stated platform and Java version.
For Velocity 3.4.0-SNAPSHOT, build 506 is unsupported, build 507 is verified and an unresolved build is `unknown`.
Paper uses the public command map. A plugin that only contributes suggestions through console-specific events may produce no matches.

## Update or remove the addon

`crafleet addons` and `crafleet addons list` show the declared, active and pending versions, any available update and the connection status.
Both read local information without querying providers.

| Goal | Command | Result |
| --- | --- | --- |
| Finish an incomplete installation | `crafleet addons add console` | Preserves the declared official version, even if an upgrade is available. |
| Upgrade an installed addon | `crafleet addons update console` | Prepares the version listed by the installed CLI. A newer official version stays in place. |
| Update all installed official addons | `crafleet addons update` | Succeeds without changes if none are installed. |
| Remove completion | `crafleet addons remove console` | Removes the declaration and stages removal. Plugin data and command history remain. |

After a change, [review the plan and activate it](#prepare-and-activate-the-addon).
If the project already matches the request, the command leaves it unchanged.
For `--offline`, make sure the necessary resolution data and JARs are [cached](operations.md#check-the-cache-before-offline-maintenance).

### Review multiple projects

From a workspace root, preview changes for [selected projects](workspaces.md#select-projects) with `--filter` or all projects with `--recursive`.

```sh
crafleet --recursive addons add console --dry-run --json
```

In a preview, `result.summary.prepared` counts `would-prepare` items.
To see which servers would change, read each project's `outcome`, `reason`, `before`, `after` and optional `pendingId` in `result.items[]`.

During installation, eligible changes commit together. A failed download, checksum mismatch or plugin conflict aborts the transaction.
Crafleet skips unsupported installations and named updates of absent addons, even with `--yes`.
An unchanged project or some skipped targets can still give exit code 0. If **all** targets are skipped, the command exits 2 with `CHECK_FAILED` and `result.noEligibleTargets` set to `true`.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No installation prompt | `crafleet addons info console` should show a supported build and no declared, active or pending addon. The prompt needs a terminal for input, output and errors. CI, `--json`, `--yes` and `--dry-run` suppress it. |
| The preference cannot be read or saved | A read failure suppresses the prompt. A save or installation failure reports a warning and still allows console input. Use the [explicit installation commands](#prepare-and-activate-the-addon). |
| Declared or pending, but no active version | Look for a pending installation in `crafleet deploy plan`. Starting an already running server or using `--active` leaves it untouched. |
| Active, but Tab is silent | Confirm the server is running with `crafleet status` and the addon is connected with `crafleet addons`. Look for startup or plugin errors in `crafleet logs --lines 100`. Try a known prefix such as `ver` on Paper. |
| `requiresAddonUpdate` in `addons --json` | The connected addon cannot accept changed limits. Update it and restart before relying on those settings. |
| `ADDON_CONFLICT` | Inspect the declared and deployed sources for `CrafleetConsole` on Paper or `crafleetconsole` on Velocity. Another plugin owns that ID. Resolve it explicitly with [plugin management](operations.md#check-and-update-a-plugin). |
| `ADDON_CHECKSUM` | Stop the installation. Verify the CLI release and cached artifact before retrying. |

For slow or intermittent completion, inspect `crafleet settings show`.
The CLI waits up to 2 seconds by default (`console.completionTimeoutMs`), and the runner waits up to 1.5 seconds for Java (`addon.completionTimeoutMs`).
Editing, cancelling or detaching discards stale replies.
See the [settings catalog](settings.md#catalog) for history, visible suggestions and timeout limits, and [when changes apply](settings.md#when-changes-apply) before tuning a running server.
