# Use the server console

Attach to a running server to read logs, recall commands and optionally ask Paper or Velocity for suggestions.
From the project directory, check that the server is running and open an interactive session.

```sh
crafleet status
crafleet console
```

In a workspace, [select one project](workspaces.md#select-projects), for example `crafleet -C servers/lobby console`.
If asked to enable Tab completion, choose **Not now** to try the console without changing the project.
For scripts, use the [JSON console protocol](automation.md#json-console-sessions).

## Console editing and history

On Paper, type `list` and press Enter. Look for the player list in the logs.
On Velocity, try `velocity version`.
A “Command sent” message confirms delivery to the runner. Check the log for the server's response.

| Action | Keys |
| --- | --- |
| Recall a command without sending it | Up and Down. Moving past the newest entry restores your draft. |
| Read older logs | PageUp, PageDown or the mouse wheel. End returns to live output. |
| Request completion with the addon connected | Tab. A single match replaces the text immediately. Text after the cursor stays in place. |
| Choose among several matches | Tab or Down moves forward. Shift-Tab or Up moves back. The selection is highlighted or bracketed. |
| Accept the selected match | Enter inserts it. Check the resulting line before pressing Enter again to send it. |
| Cancel completion | Esc dismisses suggestions or cancels an outstanding request. |
| Detach and leave the server running | Ctrl-C, or Ctrl-D on an empty line. |

Detached consoles leave other clients connected.
Use [`crafleet stop`](operations.md#supervision) if you intend to stop a supervised server.

Keep `.crafleet/console-history.json` private and avoid entering secrets.
History records submissions even if delivery later fails.
By default the CLI retains the last 1,000 nonempty entries per project and collapses consecutive duplicates.
The CLI serializes writes with a dedicated lock and replaces the history file atomically.
If loading or saving fails, the current session still supports recall and sending.

## Installation

### Check the next server

```sh
crafleet addons info console
crafleet addons add console --dry-run
```

Check **Next server** against the version and build you intend to launch.
It can differ from the active server.
The CLI uses a matching lock when available. Previewing makes no provider requests, downloads or changes to manifests, locks, caches or pending installations.

| Preview outcome | Decision |
| --- | --- |
| `would-prepare` | Check [support](#support) and proceed if the planned change is correct. |
| `needs-resolution` | The local version or build is insufficient to decide. An actual installation resolves it and checks eligibility before preparing changes. |
| `skipped` | Read the reason. An unsupported server cannot use this addon. |
| `unchanged` | Check the active and pending versions before trying an update. |

### Prepare and activate the addon

```sh
crafleet addons add console
crafleet deploy plan
```

The first command declares the official plugin, verifies its platform JAR and stages the installation without restarting Java.
Explicit addon commands need no further confirmation.
**Review the entire plan** before applying it. Other pending changes can go live at the same time.

[Choose a deployment window](operations.md#choose-a-deployment-window) and follow the backup and group checks there.
Use `crafleet restart` for a running server or `crafleet start` for a stopped server.
If you use `crafleet deploy apply` while stopped, start the server later to test completion.

```sh
crafleet addons
crafleet console
```

After startup, look for an active version and a connection.
In `crafleet addons --json`, check the matching entry in `result.projects[]` for `completion: true` and the connected `addonVersion`.
Try `ver` on Paper or `vel` on Velocity and press Tab.
You should see an insertion or a list of suggestions. You can detach with Ctrl-C without submitting the line.

### Accept the prompt on attachment

You can also choose **Install addon** when attaching to a supported server.
This prepares the same pending change. Detach, review the plan and [activate it](#prepare-and-activate-the-addon) during maintenance.

- **Not now** is the default and saves nothing.
- **Don't ask again for this server** saves a preference in the current user's Crafleet home. It uses the canonical project path, ignoring case on Windows. Project YAML and other servers are unaffected.
- Esc or Ctrl-C at the question cancels attachment.

Use `crafleet console --ask-addon` to ignore a saved dismissal once.
This option cannot be combined with `--yes`.
Explicit addon changes leave invitation preferences intact.

## Support

`crafleet addons info console` lists the exact versions in the installed CLI's catalog, even outside a project.
New upstream versions need an explicit catalog entry.

| Server | First eligible versions | Addon bytecode |
| --- | --- | --- |
| Paper | 1.8.8, including verified public builds 443, 444 and 445 | Java 8 |
| Velocity | 3.4.0-SNAPSHOT build 507 or later in that snapshot, and stable 3.4.0 | Java 17 |

The server has its own Java requirements.
A `supported` build can be `untested`. The `verified` label records a runtime check of that exact version and build on the stated platform and Java version.
For example, Velocity 3.4.0-SNAPSHOT build 506 is unsupported, build 507 is verified, and a missing build is `unknown`.
Paper uses the public command map. A plugin that only contributes suggestions through console-specific events may produce no matches.

## Update or remove the addon

Use `crafleet addons` or `crafleet addons list` to compare the declaration, active and pending versions, available update and connection.
Both read local information without querying providers.

| Goal | Command | Result |
| --- | --- | --- |
| Finish an incomplete installation | `crafleet addons add console` | Preserves the declared official version, even if an upgrade is available. |
| Upgrade an installed addon | `crafleet addons update console` | Prepares the version bundled with the CLI. A newer official version stays in place. |
| Update all installed official addons | `crafleet addons update` | Succeeds without changes if none are installed. |
| Remove completion | `crafleet addons remove console` | Removes the declaration and stages removal. Plugin data and command history remain. |

Repeat the [plan and activation checks](#prepare-and-activate-the-addon) after changes.
Repeating an already satisfied operation leaves the project unchanged.
For `--offline`, make sure the necessary resolution data and JARs are [cached](operations.md#check-the-cache-before-offline-maintenance).

### Review multiple projects

From a workspace root, preview changes for [selected projects](workspaces.md#select-projects) with `--filter` or all projects with `--recursive`.

```sh
crafleet --recursive addons add console --dry-run --json
```

Read `result.items[]` for each project's `outcome`, `reason`, `before`, `after` and optional `pendingId`.
In a preview, `result.summary.prepared` counts `would-prepare` items.
During installation, eligible changes commit together. Download, checksum or plugin conflicts abort the transaction.
Unsupported installs and named updates of absent addons are skipped.
Partial skips and no-ops can exit 0. If **all** targets are skipped, the command exits 2 with `CHECK_FAILED` and `result.noEligibleTargets` set to `true`.
`--yes` cannot override eligibility.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No installation question | Check `crafleet addons info console`. The prompt requires a supported local target, no declared, active or pending addon, and an interactive terminal for input, output and errors. CI, `--json`, `--yes` and `--dry-run` suppress it. |
| The preference cannot be read or saved | A read failure suppresses the automatic question. A save or installation failure reports a warning and still allows console input. Use the explicit installation commands. |
| Declared or pending, but no active version | Check `crafleet deploy plan`. Starting an already running server or using `--active` leaves pending changes untouched. |
| Active, but Tab is silent | Check `crafleet status`, `crafleet addons` and `crafleet logs --lines 100` for startup or plugin errors. Try a known prefix such as `ver` on Paper. |
| `requiresAddonUpdate` in `addons --json` | The connected addon cannot accept changed limits. Update it and restart before relying on those settings. |
| `ADDON_CONFLICT` | Inspect the declared and deployed sources for `CrafleetConsole` on Paper or `crafleetconsole` on Velocity. Another plugin owns that ID. Resolve it explicitly with [plugin management](operations.md#check-and-update-a-plugin). |
| `ADDON_CHECKSUM` | Stop the installation. Verify the CLI release and cached artifact before retrying. |

For slow or intermittent completion, inspect `crafleet settings show`.
The CLI waits up to 2 seconds by default (`console.completionTimeoutMs`), and the runner waits up to 1.5 seconds for Java (`addon.completionTimeoutMs`).
Editing, cancelling or detaching discards stale replies.
See the [settings catalog](settings.md#catalog) for history, visible suggestions and timeout limits, and [when changes apply](settings.md#when-changes-apply) before tuning a running server.
