# Server operations

Run these commands on the server host from the directory containing `crafleet.yaml`, or pass `-C` with the project path.
If you don't have a project yet, [create a server](getting-started.md) or [import a stopped server](#import-a-stopped-server).
If an operation stopped halfway, [check recovery state](recovery.md) before preparing another change.

## Inspect a server before maintenance

```sh
crafleet status
crafleet deploy plan
crafleet doctor --json
crafleet plugins
crafleet server
```

Read the results together.

1. Check the project name and process state in `status`. If the state is `unknown`, investigate ownership before taking any action. A PID by itself cannot identify the managed server.
2. Inspect the pending installation in `deploy plan`. The plugins and managed paths can include unchanged entries. If a list ends with “more”, use `deploy plan --json` for the full list.
3. Check `doctor --json` for `deployment.recovery`. The plan checks the local deployment journal, so `Recovery required: no` can still leave an interrupted file capture or group transaction to [recover](recovery.md).
4. Compare the active, pending and locked versions before you [update a plugin](#check-and-update-a-plugin). Use `crafleet files diff` to check saved and runtime file changes.

The plan reports the active installation on disk. Status reports the runner's launch identity.
See [how deployments work](deployments.md) if those IDs differ or the latest locked plugin is still waiting to be deployed.

## Import a stopped server

Stop the original server and any other writers first.
The `--stopped` flag confirms that you have already done this. It cannot stop the source for you.
Choose a separate, empty destination outside the source tree.
The example assumes a Paper 26.2 server with `server.jar` at the top of `old-server/`.
Replace the name, type and version with the actual values.
For a different JAR name, add `--server-jar` with the path relative to the source.

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped --dry-run --json
```

Check `result.target`, the file count in `result.files` and the detected identities in `result.plugins`.
Resolve any queued JARs in `plugins/update/` on the source before importing.
If the source is already managed by Crafleet, use that project or a [verified restore](backups.md#restore-a-snapshot).

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped
crafleet -C ./my-server validate
crafleet -C ./my-server deploy plan
crafleet -C ./my-server plugins
cd ./my-server
```

Import copies server and plugin JARs into `imports/` as local sources, populates `runtime/` and prepares an installation offline.
Java stays stopped. Keep the original intact until the imported server has passed your checks.
If import fails partway through, retain the incomplete destination for inspection and retry into a fresh directory.

Before the first start, [configure backups](backups.md#register-a-repository) for existing worlds and databases.
[Register credentials](files.md#secrets-and-formats) before capturing selected runtime files into `files/`.
Keep the source copy stopped while the imported server uses its ports or databases.

Once you have [started and checked the new server](getting-started.md#start-and-check-the-server), schedule a [cold backup](backups.md#create-a-cold-backup) that includes the active installation.
A snapshot from before the first deployment can preserve the original files but lack the active installation required by `backup apply`.
Keep the original available until you have verified the new backup.

## Artifacts and deployment

### Check and update a plugin

Use the plugin identity printed by `crafleet plugins`. This example assumes the project already declares LuckPerms.

```sh
crafleet plugins check LuckPerms
crafleet plugins --latest
```

A check looks up eligible provider releases without changing declarations or runtime data.
Use `crafleet plugins check` without names to check all declared plugins.
If `plugins check` reports **up to date**, compare the active and locked versions in `plugins --latest` before concluding that the running server has the update.
For **local file**, use the [local JAR procedure](#use-a-local-jar).
When an update is available, preview the selection.

```sh
crafleet plugins update LuckPerms --dry-run
```

An unresolved version in this preview is expected. The real update resolves the artifact and checks the JAR.
If you need one particular provider version, pass `--to <version>` for a single named plugin.
Omitting all plugin names selects every declared plugin.

```sh
crafleet plugins update LuckPerms
crafleet plugins
crafleet deploy plan
```

Check that the intended version is pending and the active version is unchanged.
The update prepares the entire project, so review other pending changes before [choosing a deployment window](#choose-a-deployment-window).
For the server JAR, use `crafleet server --latest` to see the provider build alongside the local inventory.
Use `crafleet server check` for a focused update check and `crafleet server update` to prepare the new build.
For official Paper and Velocity sources, `--to` selects a build of the declared version.

### Plugin sources

To add a provider plugin to a project where it is absent, supply one or more sources.
For example, `crafleet plugins add modrinth:luckperms` prepares the latest eligible release.
To remove it later, `crafleet plugins remove LuckPerms` prepares the removal and leaves its data directory in place.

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

Inspection reads the JAR without executing it.
The identity comes from `name` in `plugin.yml` or `paper-plugin.yml`, or `id` in `velocity-plugin.json`.
Use this identity in later commands. A filename can differ from the identity.
Crafleet rejects platform mismatches, missing required dependencies and changes of identity during an update.

Source paths are relative to `crafleet.yaml`.
A quoted glob such as `'file:../build/MyPlugin-*.jar'` must match exactly one JAR.
The equivalent structured form for a single path is `{ provider: file, path: ../build/MyPlugin.jar }`.

When you rebuild the JAR at the same path, run `crafleet plugins update MyPlugin` to import the new bytes.
For an imported local server JAR, update the declared source file and run `crafleet server update`.
Local sources do not accept `--to`. Keep the previous JARs available for restores unless snapshots embed them.

### Prepare edits from Git

After changing declarations or saved files, check and prepare the installation.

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

Run `crafleet cache info` to see the shared JAR cache and its size.
Use `crafleet cache verify` to rehash complete entries. A failed check exits with code 3 and leaves the files intact.
If a cached JAR is corrupt, isolate the affected entry and obtain the exact locked bytes again.
Keep the lock unchanged while investigating.

Verification covers only entries already present.
While the host still has network access, use `crafleet install --frozen-lockfile` to obtain the artifacts for a reviewed lock and inspect the resulting deployment plan.
If the project uses restic, `crafleet tools prepare restic` installs the pinned executable in the current Crafleet home.
Run maintenance as the same user with the same `CRAFLEET_HOME`.
Check [backup access](backups.md#register-a-repository) before disconnecting.

### Choose a deployment window

For servers that share a database, [select the whole group](workspaces.md#shared-recovery-groups) before proceeding.
Check `crafleet doctor --json`. With a configured repository, also run `crafleet backup check --repository-only` to verify access and identity.

**Omitting `backup.repository` skips automatic backups.**
An ordinary deployment over existing data takes a cold backup when configured.
A configured backup failure blocks the update, even after Java has stopped.

| Current state and goal | Command |
| --- | --- |
| Running, apply pending during maintenance | `crafleet restart` |
| Stopped, apply pending and launch | `crafleet start` |
| Stopped, apply pending and leave Java stopped for inspection | `crafleet deploy apply` |
| Running, restart the deployed installation and leave pending untouched | `crafleet restart --active` |
| Stopped, launch the deployed installation and leave pending untouched | `crafleet start --active` |

On an already running server, `start` leaves pending untouched.
The `--active` paths need an existing active installation.
Paper launches may require [Minecraft EULA consent](automation.md#consent-and-previews).

If only configuration files changed, check whether you can [write the new settings to disk while Java is running](#running-settings-deployment).

After the operation, repeat `crafleet status`, `crafleet deploy plan` and the relevant inventory.
For a successful update, the reviewed pending ID should now be active and pending should be empty.
After a launch, check `crafleet logs --lines 100` and verify that the plugin actually works in the server.

If a restart fails, check the process state **before** retrying.
A failure before shutdown can leave the original server running.
After shutdown, a failed file check or backup leaves it stopped.
For `JAR_DRIFT` or `UNMANAGED_JAR`, identify the unexpected JAR and reconcile it with the declared sources.
For `DEPLOY_INTERRUPTED`, [inspect the journal and preview recovery](recovery.md) before another deployment.

### Running settings deployment

Use this procedure to write reviewed settings to disk while Java is running.
For JARs, changes to the server or Java declaration, or binary world data, use a [managed restart](#choose-a-deployment-window).

> [!WARNING]
> A live settings deployment skips the cold backup even with a configured repository.
> A text file can contain plugin save data. Java may keep using the old settings or write them back later.

1. Review `crafleet files diff`. If the saved edits are still unprepared, run `crafleet install`.
2. Use `crafleet deploy plan` to confirm the server is running and identify the active and pending installations.
3. Run `crafleet deploy apply --force --dry-run`. Review every path under **Live settings**, including deletions. The preview checks that JARs and launch settings match and the changed files are YAML, JSON, TOML or properties.
4. If every change is intended, run `crafleet deploy apply --force`. Record the reported settings backup path and check `crafleet deploy plan` again.

One unsupported change blocks the entire live deployment.
Crafleet checks selected runtime paths against the prepared observations, so an unrelated world save can continue.
Conflicting edits to the selected files, changed saved inputs, unsafe paths and recovery journals still block the operation.
The flag cannot override a starting, stopping or unknown process.
If every selected server has stopped before you apply, the command uses the ordinary stopped deployment path.

For a group with any running member, every member goes through the live checks before the first write.
Stopped members stay stopped. The operation preserves Java processes and recorded runtime intent.

Crafleet keeps private copies of the affected settings from before the write in `.crafleet/live-deploy/<operation-id>.json`, with secret references tokenized.
Keep these files private. They cannot restore worlds or databases.

A successful write advances the installation on disk. Activation in the current process remains `unconfirmed`.
Restart Paper to load the new settings, or use a component-specific reload only where the component explicitly supports it.
Crafleet never issues a generic reload command.
See the [Paper](https://docs.papermc.io/paper/reference/commands/) and [Velocity](https://docs.papermc.io/velocity/built-in-commands/) command references.

### Recover a live settings deployment

Check `crafleet recover --help` on the affected host.
Automatic rollback and `--keep-runtime` are [development features](../CHANGELOG.md) absent from 0.5.9.

If the error is `LIVE_DEPLOY_ROLLED_BACK`, the standalone operation restored its own writes.
Java and the recorded intent stayed unchanged. Review `crafleet files diff` and prepare the change again.

If you see `DEPLOY_INTERRUPTED`, leave the journal intact and choose the outcome before stopping Java.

- **Recover the deployment.** Stop the server and [preview recovery](recovery.md#preview-ordinary-recovery) before running `crafleet recover`. This reverses incomplete writes or finishes recording an already applied installation.
- **Keep reviewed runtime files.** On one standalone server, use the preview below to retain the current files, including any manual fixes. Java can remain running. Confirm only if you want to abandon any uncommitted pending installation from the interrupted operation.
- **Recover a group.** Stop all members and [preview recovery for the entire group](recovery.md#preview-ordinary-recovery). An incomplete live group rolls back together, including members that finished their writes. A committed group keeps the new state.

```sh
crafleet recover --keep-runtime --dry-run
```

To keep the files, run `crafleet recover --keep-runtime` and confirm.
The operation archives the settings-only journal, discards its uncommitted pending entry and preserves runtime files, saved files and previous file observations.
It cannot be combined with `--unlock` or used for a recovery group.
Review `crafleet files diff` and `crafleet deploy plan` before preparing the next change.

## Runtime

### Start and stop Java

To run a prepared installation in the background, use `crafleet start`.
The runner waits for both the startup message and a successful server status ping.
Once the server is ready, [attach to its console](#console-history-and-completion) to send commands.
If you see `START_TIMEOUT`, inspect `crafleet status` and the latest logs.
Check `server-ip` and `server-port` in Paper's `runtime/server.properties`, or `bind` in Velocity's `runtime/velocity.toml`.
For a foreground session, use `crafleet run` instead. **Ctrl-C in `run` requests a graceful shutdown.**

Status shows the observed state, desired runtime intent, Java and runner PIDs, last exit and short launch ID.
The display switches to a field list on narrow terminals.
Use `crafleet status --json` for the full ID.
A successful status query can still report `unknown`.

To shut down intentionally, use `crafleet stop` and verify that `status` reports `stopped`.
The runner sends `stop` to Paper or `end` to Velocity.
The operation records stopped intent and waits for Java to exit without applying pending changes.
If a declaration is broken, target the project directory directly. For example, to stop the lobby server from its workspace root, run the following commands.

```sh
crafleet -C servers/lobby status
crafleet -C servers/lobby stop
crafleet -C servers/lobby status
```

On a timeout, inspect status and logs before deciding what to do.
Crafleet never escalates a timeout to a forced kill automatically.
`stop --force` requires confirmation and targets only the authenticated runner's Java child.
Forced termination can lose data and cannot resolve an unknown process identity.

### Log display

```sh
crafleet logs --lines 50
crafleet logs --follow
```

The first command reads recent output. The second follows new output until you detach with Ctrl-C.
Neither command starts or stops the server.

Terminals display ANSI and Minecraft colors. Redirected output, `TERM=dumb` and a nonempty `NO_COLOR` use plain text.
The terminal view filters unsafe controls. JSON retains the original log text.
Paper and Velocity launches default to `-Dterminal.ansi=true` and `-Dterminal.jline=false`.
Explicit `java.args` override those defaults on the next launch using that configuration.

### Supervision

To restart one project after a crash or a server-initiated exit, first make a successful explicit start.
Check that `status` shows running intent, then run the supervisor in another terminal or as a foreground OS service.

```sh
crafleet -C servers/lobby supervise
```

The supervisor waits for maintenance to finish and restarts only the active installation, offline.
A project with no recorded intent stays idle.
Unknown process identity, unsafe locks and interrupted operations block automatic starts.
The supervisor never applies pending changes, accepts fresh EULA consent or force-kills Java.

By default, an automatic start waits 10 seconds and the limit is five starts in five minutes.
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

To send a single command to a running Paper server, use `crafleet command "list"`.
A successful response confirms the runner sent the command. Check server output for the effect.

For an interactive session, attach with `crafleet console`. **Ctrl-C detaches and leaves Java running.**
See [console editing and history](console.md#console-editing-and-history) for recalling commands and scrolling logs.
For scripts, use the [JSON console protocol](automation.md#json-console-sessions).

### Console completion addon

To complete server commands with Tab, [check support and prepare the addon](console.md#installation).
For completion of CLI commands at your shell prompt, use [shell setup](#diagnostics-and-completion).

## Workspaces

Use a workspace when several projects on one host should share a lockfile or be operated together.
[Set up a workspace and check the selection](workspaces.md) before using a filter or a recursive command.

### Shared recovery groups

When projects write to the same database, configure a recovery group and select every member for deployment.
[Plan a group restart](workspaces.md#shared-recovery-groups) even if you prepared a change for only one member.

## Diagnostics and completion

Use `crafleet validate` for declaration syntax, artifact sources, lock and installation metadata, and managed file conflicts.
A valid new project can still have a missing lock.
Use `crafleet doctor --json` for a read-only check of Java, active JAR hashes, runtime identity, backup configuration and shell completion.

A repository path check in `doctor` cannot establish decryption, database connectivity or snapshot integrity.
Check [backup access](backups.md#register-a-repository) separately.
Likewise, file syntax checks cannot establish that a plugin understands every setting.

For shell completion, choose Bash, Zsh, Fish or PowerShell.
This example previews Bash setup before making a persistent change.

```sh
crafleet completion install bash --dry-run
crafleet completion install bash
crafleet doctor --shell bash
```

Review the displayed paths and confirm the change. The installer preserves text outside managed blocks and refuses to overwrite edited or custom settings.
Open a new shell or use the displayed loading command. A passing diagnostic checks persistent setup and cannot prove the current shell has loaded it.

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
