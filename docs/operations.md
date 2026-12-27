# Server operations

On the server host, run commands in the directory containing `crafleet.yaml` or pass `-C` with the project path.
For a first installation, [create a server](getting-started.md) or [import a stopped server](#import-a-stopped-server).
After an interruption, [check recovery state](recovery.md) before preparing another change.

## Inspect a server before maintenance

```sh
crafleet status
crafleet deploy plan
crafleet doctor --json
crafleet plugins
crafleet server
```

First confirm the project name and process state in `status`. If the state is `unknown`, establish which process owns the server before making changes. A PID alone cannot identify it.

Compare the launch ID in `status` with the active installation on disk in `deploy plan`.
[These IDs can differ](deployments.md) after a live settings change.
The plan lists all pending plugins and managed paths, including unchanged entries.
If a list ends with “more”, use `deploy plan --json` for the full list.

Even when the plan says `Recovery required: no`, look for `deployment.recovery` in `doctor --json`.
The plan checks the local deployment journal. An interrupted file capture or group operation can still [require recovery](recovery.md).

Before [updating a plugin](#check-and-update-a-plugin), compare **ACTIVE**, **PENDING** and **LOCKED** in the plugin and server listings.
`crafleet files diff` shows changes in saved files and in `runtime/`.

## Import a stopped server

If Crafleet already manages the source, use that project or a [verified restore](backups.md#restore-a-snapshot).
For an unmanaged server, resolve any queued JARs in `plugins/update/` and stop the server and all other writers.
**`--stopped` confirms that the source is already stopped.** The command cannot shut it down for you.

Choose an empty destination outside the source tree. The example imports a Paper 26.2 server from `old-server/` into `my-server/`.
Supply the actual project name, type and version. If the JAR has a different name or location from `old-server/server.jar`, add `--server-jar` with its source-relative path.

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped --dry-run --json
```

Before copying, verify the destination in `result.target`, the file count in `result.files` and the plugin IDs in `result.plugins`.

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped
crafleet -C ./my-server validate
crafleet -C ./my-server deploy plan
crafleet -C ./my-server plugins
cd ./my-server
```

Import copies the server and plugin JARs into `imports/` as local sources, populates `runtime/` and prepares an installation without contacting providers.
Java stays stopped. If the copy fails partway through, Crafleet blocks startup in the incomplete destination.
Keep that directory for inspection and retry in a fresh one.

Before the first start, [configure backups](backups.md#register-a-repository) for existing worlds and databases.
[Register credentials](files.md#secrets-and-formats) before capturing selected runtime files into `files/`.
Keep the source copy stopped while the imported server uses its ports or databases.

After [starting and checking the new server](getting-started.md#start-and-check-the-server), take a [cold backup](backups.md#create-a-cold-backup) and verify it before retiring the original.
A snapshot taken before the first deployment can preserve the files but lack the active installation that `backup apply` requires.

## Artifacts and deployment

### Check and update a plugin

Use the name from `crafleet plugins`. For a project that already declares LuckPerms, check its release and compare it with the installed versions.

```sh
crafleet plugins check LuckPerms
crafleet plugins --latest
```

`plugins check` queries providers without changing declarations or runtime data. Omit the name to check all declared plugins.

- **Up to date** means the lock matches the provider. Compare **ACTIVE** and **LOCKED** in `plugins --latest` to see whether the update has reached disk.
- **Local file** means you need to [reimport the JAR](#use-a-local-jar) after rebuilding it.
- For **update available**, preview the new selection before preparing the update.

```sh
crafleet plugins update LuckPerms --dry-run
```

The preview can leave versions unresolved. The next command selects the release and checks the JAR.
For a specific provider version, add `--to <version>` with exactly one plugin name.
**Omitting all names selects every declared plugin for update.**

```sh
crafleet plugins update LuckPerms
crafleet plugins
crafleet deploy plan
```

The new version should be pending and the active version unchanged.
The update prepares the entire project, so review other pending changes before [choosing a deployment window](#choose-a-deployment-window).

For the server JAR, `crafleet server check` reports available builds and `crafleet server --latest` also shows local versions.
Run `crafleet server update` to prepare the new build. For official Paper and Velocity sources, `--to` selects a build of the declared version.

### Plugin sources

`crafleet plugins add modrinth:luckperms` prepares the latest eligible release of LuckPerms.
To remove it later, `crafleet plugins remove LuckPerms` stages removal and leaves its data directory in place.

`plugins add` accepts one or more sources in these formats.

```text
modrinth:<project>@<version>
spigotmc:<resource-id>@<version>
hangar:<project>@<version>
github:<owner>/<repo>@<tag>#<asset-name>.jar
```

Omit the `@version` or `@tag` segment to request the latest eligible release.
Keep the asset name for GitHub releases. Version labels belong to the provider and are treated as exact strings.
Some providers require you to obtain the JAR separately and use a local source.

To browse Modrinth, run `crafleet plugins add` without sources in an online terminal with one project selected.
Press Right Arrow to browse versions, Space to select, `a` to include prereleases and Enter to review and confirm.
The picker is unavailable in CI and with `--offline`, `--json` or `--yes`.
With `--dry-run`, it can search online without downloading or staging the selected JARs.

### Use a local JAR

Keep your build output outside `runtime/`. Inspect the descriptor before adding the JAR.

```sh
crafleet plugins inspect ../build/MyPlugin.jar
crafleet plugins add file:../build/MyPlugin.jar
crafleet plugins
```

`plugins inspect` reads the descriptor without executing the JAR.
For later commands, use the reported plugin ID. It comes from `name` in `plugin.yml` or `paper-plugin.yml`, or `id` in `velocity-plugin.json`, and can differ from the filename.
Crafleet rejects platform mismatches, missing required dependencies and changes of identity during an update.

Source paths are relative to `crafleet.yaml`.
A quoted glob such as `'file:../build/MyPlugin-*.jar'` must match exactly one JAR.
The equivalent structured form for a single path is `{ provider: file, path: ../build/MyPlugin.jar }`.

When you rebuild the JAR at the same path, run `crafleet plugins update MyPlugin` to import the new bytes.
For an imported local server JAR, update the declared source file and run `crafleet server update`.
Local sources do not accept `--to`. Keep the previous JARs available for restores unless snapshots embed them.

### Prepare edits from Git

After pulling changes to declarations or saved files, preview the installation in the project directory.

```sh
crafleet validate
crafleet files diff
crafleet install --dry-run
```

Resolve [file conflicts](files.md#review-differences) before continuing.
Run `crafleet install` to reuse matching lock entries and resolve changed declarations.
When deploying a reviewed lock from Git, use `crafleet install --frozen-lockfile` instead to reject missing or stale entries.
A frozen install can still fetch missing bytes. Add `--offline` when all required artifacts are already available locally.

Check `crafleet deploy plan` after installation.
If the prepared content matches the active installation, there may be no pending entry.
To drop a prepared change, preview `crafleet deploy discard --dry-run`, then confirm `crafleet deploy discard`.
The declaration and lock survive the discard, so [another install can prepare the same change](deployments.md#why-another-install-can-bring-an-update-back).

### Check the cache before offline maintenance

`crafleet cache info` shows the shared JAR cache and its size.
`crafleet cache verify` rehashes complete entries already present. It can pass even when a required JAR is missing.
If a check fails, the command exits 3 and leaves the files intact. Isolate the corrupt entry and obtain the exact locked bytes again without changing the lock.

While the host still has network access, use the account and `CRAFLEET_HOME` that will run maintenance.

1. Run `crafleet install --frozen-lockfile` to fetch missing artifacts for the reviewed lock, then inspect `crafleet deploy plan`.
2. If the project uses restic, run `crafleet tools prepare restic` to install the pinned executable.
3. For projects with backups enabled, verify [repository access](backups.md#register-a-repository) before disconnecting. The repository must remain reachable during maintenance.

### Choose a deployment window

If servers share a database, [select the whole group](workspaces.md#shared-recovery-groups).
Run `crafleet doctor --json`. If `backup.repository` reports `skip`, **the update will proceed without an automatic backup**.
With a repository configured, verify access and identity with `crafleet backup check --repository-only`.
An ordinary deployment over existing data then requires a successful cold backup, even if Java has already stopped.

| Current state and goal | Command |
| --- | --- |
| Running, apply pending during maintenance | `crafleet restart` |
| Stopped, apply pending and launch | `crafleet start` |
| Stopped, apply pending and leave Java stopped for inspection | `crafleet deploy apply` |
| Running, restart the deployed installation and leave pending untouched | `crafleet restart --active` |
| Stopped, launch the deployed installation and leave pending untouched | `crafleet start --active` |

On an already running server, `start` leaves pending changes untouched.
`--active` requires a previously deployed installation.
Paper launches may require [Minecraft EULA consent](automation.md#consent-and-previews).

If only configuration files changed, check whether you can [write the new settings to disk while Java is running](#running-settings-deployment).

After an update, run `crafleet status`, `crafleet deploy plan` and `crafleet plugins` or `crafleet server` again.
The reviewed pending ID should now be active, with no pending installation.
After startup, check `crafleet logs --lines 100` for errors and test the updated plugin in the game.

If a restart fails, check the process state **before** retrying. The old server can still be running if a prerequisite failed.
After shutdown, a failed file check or backup leaves it stopped.
For `JAR_DRIFT` or `UNMANAGED_JAR`, compare the unexpected JAR with the declared sources.
For `DEPLOY_INTERRUPTED`, [inspect the journal and preview recovery](recovery.md) before another deployment.

### Running settings deployment

While Java runs, Crafleet can write changes to YAML, JSON, TOML and properties files.
A single unsupported change blocks the entire deployment with `LIVE_DEPLOY_UNSUPPORTED`.
For JARs, changes to the server or Java declaration, or binary world data, plan a [managed restart](#choose-a-deployment-window).

> [!WARNING]
> A live settings deployment skips the cold backup even with a configured repository.
> A text file can contain plugin save data. Java may keep using the old settings or write them back later.

1. Review `crafleet files diff`. If the edits are still only in `files/`, run `crafleet install`.
2. In `crafleet deploy plan`, confirm the server is running and note the active and pending IDs.
3. Run `crafleet deploy apply --force --dry-run`. This checks file formats and verifies that JARs and launch settings match. Review every path under **Live settings**, including deletions.
4. To apply the reviewed changes, run `crafleet deploy apply --force`. Record the path under **Settings preimages** and check `crafleet deploy plan` again.

Crafleet rechecks the selected paths, so an unrelated world save can continue.
Conflicting edits to these files, changed saved inputs, unsafe paths and recovery journals block the operation.
`--force` cannot override a starting, stopping or unknown process.

If any group member is running, Crafleet checks every member before writing the first file.
Stopped members stay stopped. Running Java processes and recorded runtime intent stay unchanged.
If all selected servers have stopped since the preview, `deploy apply` follows the ordinary stopped deployment procedure.

`.crafleet/live-deploy/<operation-id>.json` contains the previous settings with secret references in place of their values.
Keep this file private. It cannot restore worlds or databases.

A successful write advances the installation on disk. Activation in the current process remains `unconfirmed`.
Restart Paper to load the new settings, or use a component-specific reload only where the component explicitly supports it.
Crafleet never issues a generic reload command.
See the [Paper](https://docs.papermc.io/paper/reference/commands/) and [Velocity](https://docs.papermc.io/velocity/built-in-commands/) command references.

### Recover a live settings deployment

Check `crafleet recover --help` on the affected host.
Automatic rollback and `--keep-runtime` are [under development](../CHANGELOG.md) and unavailable in 0.5.9.

If the error is `LIVE_DEPLOY_ROLLED_BACK`, the standalone operation restored its own writes.
Java and the recorded intent stayed unchanged. Review `crafleet files diff` and prepare the change again.

For `DEPLOY_INTERRUPTED`, leave the journal intact.

**Recovery group.** Stop all members and [preview recovery for the entire group](recovery.md#preview-ordinary-recovery).
An incomplete deployment rolls back on every member, including those that finished writing. A committed group keeps the new state.

**Standalone server.** Decide whether to keep the current files before stopping Java.
For ordinary recovery, stop the server and [preview recovery](recovery.md#preview-ordinary-recovery) before running `crafleet recover`.
This reverses incomplete writes or finishes recording an already applied installation.

To retain the current files, including manual fixes, you can leave Java running and preview `--keep-runtime`.

```sh
crafleet recover --keep-runtime --dry-run
```

Confirm `crafleet recover --keep-runtime` only if you want to discard any uncommitted pending entry from this deployment.
It archives the settings-only journal and preserves runtime files, saved files and previous file observations.
`--keep-runtime` cannot be combined with `--unlock` or used for a recovery group.
Review `crafleet files diff` and `crafleet deploy plan` before preparing the next change.

## Runtime

### Start and stop Java

`crafleet start` launches a prepared installation in the background. Once the server is ready, [attach to its console](#console-history-and-completion) to send commands.
For a foreground session, use `crafleet run`. **Ctrl-C in `run` requests a graceful shutdown.**

The runner waits for both a startup message and a successful server status ping.
After `START_TIMEOUT`, Java may still be running. Check `crafleet status` and the latest logs before trying again.
If the ping fails, verify `server-ip` and `server-port` in Paper's `runtime/server.properties` or `bind` in Velocity's `runtime/velocity.toml`.

`status` shows the observed state, recorded intent, Java and runner PIDs, last exit and short launch ID.
Narrow terminals show these as a field list. For the full ID, run `crafleet status --json`.
A successful query can still report `unknown`.

`crafleet stop` records stopped intent, sends `stop` to Paper or `end` to Velocity and waits for Java to exit without applying pending changes.
Verify that `status` reports `stopped`. Even with broken YAML, you can reach a server directly by directory from the workspace root.

```sh
crafleet -C servers/lobby status
crafleet -C servers/lobby stop
crafleet -C servers/lobby status
```

If shutdown times out, check status and logs. Crafleet never escalates a timeout to a forced kill automatically.
`stop --force` requires confirmation and targets only the authenticated runner's Java child.
Forced termination can lose data and cannot resolve an unknown process identity.

### Log display

```sh
crafleet logs --lines 50
crafleet logs --follow
```

`--lines 50` prints the last 50 lines. `--follow` prints recent output and follows new lines until you detach with Ctrl-C.
Neither command starts or stops the server.

Terminals display ANSI and Minecraft colors. Redirected output, `TERM=dumb` and a nonempty `NO_COLOR` use plain text.
The terminal view filters unsafe controls. JSON retains the original log text.
Paper and Velocity launches default to `-Dterminal.ansi=true` and `-Dterminal.jline=false`.
Explicit `java.args` override those defaults on the next launch using that configuration.

### Supervision

To restart a server automatically after a crash or server-initiated exit, start it once with `crafleet start`.
Once `status` shows running intent, launch the supervisor in another terminal or as a foreground OS service.

```sh
crafleet -C servers/lobby supervise
```

The supervisor waits for maintenance to finish and restarts only the active installation, using local artifacts.
A project with no recorded intent stays idle. Unknown process identity, unsafe locks and interrupted operations block automatic starts.
The supervisor never applies pending changes, accepts fresh EULA consent or force-kills Java.

By default, the supervisor waits 10 seconds before an automatic start and allows five starts in five minutes.
If startup fails or you see `SUPERVISION_LIMIT`, check the logs and fix the cause.
A successful explicit `start` or `restart` re-enables automatic starts.
See [supervision limits](settings.md#catalog) to check overrides.

Use `crafleet stop` when the server should stay down. Sending `stop` through the game console can look like a server-initiated exit and trigger another start.
SIGINT or SIGTERM to the supervisor stops Java gracefully while preserving intent for the next supervisor or host start.

For systemd, invoke `supervise` directly with fixed executable and project paths.
Use `Restart=on-failure` and `RestartPreventExitStatus=2 3 4`, and disable automatic SIGKILL fallback.
An unconditional `start` would override intentional stops.
Crafleet leaves service installation to the operator.
Use Crafleet 0.2.0 or later for all runtime operations and upgrade supervisors before introducing newer declaration fields.

## Console history and completion

On a running Paper server, `crafleet command "list"` asks for the connected players.
The reply confirms that the runner sent the command. Look for the player list in `crafleet logs`.

For an interactive session, attach with `crafleet console`. **Ctrl-C detaches and leaves Java running.**
See [console editing and history](console.md#console-editing-and-history) for recalling commands and scrolling logs.
For scripts, use the [JSON console protocol](automation.md#json-console-sessions).

### Console completion addon

To complete server commands with Tab, [check support and prepare the addon](console.md#installation).
For completion of CLI commands at your shell prompt, use [shell setup](#diagnostics-and-completion).

## Workspaces

From the [workspace root](workspaces.md), run `crafleet -r status` to see every member.
Try [project filters](workspaces.md#select-projects) with `status` before using them for changes.

### Shared recovery groups

When projects write to the same database, configure a recovery group and select every member for deployment.
[Plan a group restart](workspaces.md#shared-recovery-groups) even if you prepared a change for only one member.

## Diagnostics and completion

`crafleet validate` checks declaration syntax, artifact sources, lock and installation metadata, and managed file conflicts.
A new project can pass before the first install creates its lock. File syntax can also pass even if a plugin rejects an option.

`crafleet doctor --json` checks Java, active JAR hashes, runtime identity, backup configuration and shell completion without making changes.
For a repository, `doctor` checks the path. Verify [decryption and access](backups.md#register-a-repository), database connectivity and [snapshot integrity](backups.md#inspect-snapshots) separately.

Shell completion supports Bash, Zsh, Fish and PowerShell. To preview and install it for Bash, run these commands.

```sh
crafleet completion install bash --dry-run
crafleet completion install bash
crafleet doctor --shell bash
```

Review the displayed paths before confirming installation. The installer preserves text outside managed blocks and refuses to overwrite edited or custom settings.
`doctor --shell bash` checks the saved setup. To load it now, open a new shell or run the displayed loading command.

Omit the shell in `completion install` to detect it or choose interactively.
Interactive `doctor` may also offer setup after a preview.
For approved unattended setup, use `completion install <shell> --yes`.
For manual loading, generate the script with `completion <shell>`.
Suggestions use local state without running the suggested commands or querying artifact providers.

## Runtime limits

Inspect `crafleet settings show` to see the effective value and source of a timeout or size limit.
If a limit blocks recovery, preserve the journal and review the [settings catalog](settings.md#catalog) and [restart requirements](settings.md#when-changes-apply) before changing it.

## Command progress

Short commands print results directly. Longer commands show progress in a terminal or periodically on redirected stderr.
An interrupted inspection can display partial results before an error.
Use [JSON output](automation.md) when a script needs to distinguish partial results, checks and completed changes.
