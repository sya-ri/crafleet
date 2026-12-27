# Server operations

For installation, see the [README](../README.md). Commands below run from a project directory; use `-C <directory>` to select another project.

[Import](#import-a-stopped-server) · [Update](#artifacts-and-deployment) · [Live settings](#running-settings-deployment) · [Start and stop](#runtime) · [Workspaces](#workspaces) · [Console](#console-history-and-completion) · [Recovery](recovery.md)

## Import a stopped server

Stop the original server and verify that no other process is writing to it.
Use an unused destination and replace the example name, type and version with the values for your server.
`--stopped` confirms the source is stopped. It does not stop it for you.

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped
crafleet -C ./my-server validate
crafleet -C ./my-server deploy plan
```

If the source JAR has a different name, supply `--server-jar` with its path relative to the source directory.
Import copies the source and leaves the original intact.
Keep it until you have checked the imported project.
[Register secrets](files.md#secrets-and-formats) before capturing any additional configuration.

## Artifacts and deployment

Use `crafleet deploy plan` to review what would change.
See [how changes reach a server](deployments.md) if the locked version differs from the active one.
The table omits the leading `crafleet` from each command.

| Command | Effect |
| --- | --- |
| `plugins`, `server` | Show declared, locked, pending, and active versions locally. |
| `plugins --latest`, `server --latest` | Add the provider's latest eligible version. |
| `plugins check [names...]`, `server check` | Report updates without changing files. |
| `plugins add <sources...>`, `plugins remove <names...>` | Change declarations and prepare pending; removal retains plugin data. |
| `plugins update [names...]`, `server update` | Select versions and prepare pending. No plugin names selects all; plugin `--to` requires one name. |
| `install` | Reproduce unchanged lock entries and resolve changed declarations. `--frozen-lockfile` rejects missing or stale entries. |
| `deploy plan`, `deploy discard` | Inspect or discard pending; discard retains declarations and lock. |
| `deploy apply` | Apply pending to a stopped server after a backup when configured; leave it stopped. |

`start`, `run`, and `restart` can apply pending after shutdown, file checks, and a backup when configured. Omitting `backup.repository` skips automatic backups; configured backup failures block deployment. `--active` uses the deployed installation. Routine server updates retain the declared Minecraft version; plugin versions are opaque provider labels, not SemVer ranges.

### Running settings deployment

**This path skips the cold backup even with a configured repository.**
Use it only when the server is running and you have reviewed the files that will change.

1. Run `crafleet deploy plan`. Check that Java is running and identify the active and pending installations.
2. Preview with `crafleet deploy apply --force --dry-run`. This checks that JARs and launch settings are unchanged. Review the paths under `Live settings`. Every write or deletion must be YAML, JSON, TOML or properties.
3. If the whole change is eligible, run `crafleet deploy apply --force` to write it to disk.
4. Run `crafleet deploy plan` again. It distinguishes the installation on disk from the runner's launch identity. Activation remains unconfirmed.

An unsupported change blocks the entire deployment.
Use a managed restart for JARs, launch settings or binary world data.
Starting, stopping and unknown states cannot be overridden.

Restart Paper to load the changes. Use a component-specific reload only when that component explicitly supports it. Crafleet never sends a common reload command. See [Paper commands](https://docs.papermc.io/paper/reference/commands/) and [Velocity commands](https://docs.papermc.io/velocity/built-in-commands/).

The server may overwrite these files later. Text formats can contain plugin save data as well as settings, so review the pending changes before forcing them. Only files being changed are checked against runtime; unrelated world updates do not block the operation. Conflicts in selected files, changed saved inputs, unsafe paths, and interrupted operations still block deployment.

Private copies of changed settings from before the write are retained with secret tokens in `.crafleet/live-deploy/<operation-id>.json`.
Keep them with the project. They contain settings only.
For a [recovery group](#shared-recovery-groups), if any member is running, every member must qualify for live deployment before any write.

### Recover a live settings deployment

Check `crafleet recover --help` on the affected host before proceeding.
The [development changelog](../CHANGELOG.md) describes automatic rollback and `--keep-runtime`. Neither is available in 0.5.9.

A standalone live deployment that fails before committing tries to undo its own writes.
`LIVE_DEPLOY_ROLLED_BACK` means rollback succeeded and a new deployment can be prepared.
Java and persisted runtime intent stay the same.

If the interruption remains, choose between two outcomes.

- **Roll back.** Stop the server, review `crafleet recover --dry-run` and run `crafleet recover`.
- **Keep the current files.** Review the runtime files, including any manual settings, and preview the following operation. Confirm only if you intend to discard the uncommitted pending installation.

```sh
crafleet recover --keep-runtime --dry-run
crafleet recover --keep-runtime --yes
```

The keep-runtime operation can run with Java up. It archives the settings-only journal, discards its uncommitted pending installation, and leaves runtime files, saved files, and configuration observations as they are. Review `files diff` before preparing the next deployment. Apply any plugin-specific reload separately to activate manual edits.

The keep-runtime option applies only to standalone deployments.
An interrupted live group is rolled back after shutdown unless the complete group had committed.
For other interruptions, use the [recovery guide](recovery.md).

### Plugin sources

```text
modrinth:<project>@<version>
spigotmc:<resource-id>@<version>
hangar:<project>@<version>
github:<owner>/<repo>@<tag>#<asset-name>
file:../build/MyPlugin.jar
file:../build/MyPlugin-*.jar
```

Omit a provider version for its latest eligible release. The lock records exact bytes and SHA-256. Local paths are relative to `crafleet.yaml`; a glob must match exactly one file. Structured YAML such as `{ provider: file, path: ../build/MyPlugin.jar }` is also accepted. Restricted providers may require a separately downloaded `file:` source.

`plugins inspect <jar>` reads the identity without executing the JAR: `name` from `plugin.yml` or `paper-plugin.yml`, or `id` from `velocity-plugin.json`. Use that identity in subsequent commands. Identity changes, incompatible plugins, and missing required dependencies are rejected.

Run `plugins add` without sources for the interactive Modrinth browser. Space selects a release, Right Arrow opens versions, `a` includes prereleases, and Enter reviews then confirms. It requires one project and an online terminal outside CI; scripts use explicit sources. `--dry-run` can search but does not download or stage JARs.

## Runtime

| Command | Effect |
| --- | --- |
| `status` | Show state counts and one row per server in a table, including for a single project. Narrow terminals use one field table per project. JSON includes full installation IDs. |
| `start`, `restart`, `stop` | Start, gracefully restart, or stop and verify Java's exit. |
| `run` | Start and follow logs; Ctrl-C requests shutdown. |
| `console` | Show recent logs and accept commands; Ctrl-C detaches. |
| `logs --follow` | Follow logs; detaching leaves Java running. |
| `command <text>` | Send one command to the managed runner. |
| `supervise` | Restart one project's active installation while respecting intentional stops. |

Stop timeouts do not force termination. An unidentifiable process is reported as `unknown` and needs inspection.

### Log display

Console and log commands preserve ANSI and Minecraft colors in terminals; redirected output, `TERM=dumb`, and nonempty `NO_COLOR` use plain text.
JSON preserves the original log text. Unsafe terminal controls remain disabled.
Paper and Velocity launches default to `-Dterminal.ansi=true` and `-Dterminal.jline=false`; explicit `java.args` override them on the next start.

### Supervision

After a successful explicit start, run `crafleet -C <project> supervise` in a separate terminal or foreground OS service. It restarts server-initiated exits and crashes after 10 seconds, using active artifacts offline. The limit is five automatic starts in five minutes. Failed readiness or an exhausted budget requires an explicit successful start/restart to re-arm.

`stop` and cancelling `run` persist stopped intent. The supervisor respects that intent and waits during maintenance. Unknown processes, interrupted operations, and unsafe locks block automatic starts. It never applies pending, accepts fresh EULA consent, or force-kills Java.

SIGINT/SIGTERM to the supervisor gracefully stops Java but preserves intent for the next supervisor or host start. A project without recorded intent is not started implicitly. Every runtime operator must use Crafleet 0.2.0 or later; upgrade supervisors before adopting newer declaration fields.

For systemd, invoke `supervise` directly with fixed executable paths, `Restart=on-failure`, `RestartPreventExitStatus=2 3 4`, and no automatic SIGKILL fallback. An unconditional `start` in the service would override intentional stops. Crafleet does not install services.

## Workspaces

Create `crafleet-workspace.yaml` above independent projects:

```yaml
schemaVersion: 1
projects:
    - servers/*
```

Each project retains its own declaration and installation; the workspace shares a lock. `workspace list` shows members. Workspace-root read commands show all members, while mutations and single-project commands offer an interactive selection. In scripts, explicitly use `-r`, `--filter <name-or-path-pattern>`, or `-C <project>`. `--yes` does not select targets; zero matches is an error. `run`, `console`, `logs` and `supervise` require one project.

Discovery stays within the workspace patterns and excludes hidden and runtime/config/node_modules directories. Use `!servers/retired/**` to exclude a subtree.

A workspace-wide `plugins check` reports each available download once and lists the projects that need it. Releases that resolve to different artifacts stay separate. Use `plugins check --by-project` to see each project's locked and latest versions, or `--filter <project>` to check one project. JSON results include each project's checks.

### Shared recovery groups

Servers sharing a database need the same `backup.group` and compatible database, repository, artifact and retention settings.
Select the entire group for `start`, `restart`, `deploy apply`, `backup create`, `backup apply` and [`recover`](recovery.md#preview-ordinary-recovery).
Artifact preparation may target a subset.

`run` requires both a single project and a complete group.
For a group with multiple members, use `start` for the whole group, then `logs --follow` for one member at a time.

For startup and deployment, omit `backup.repository` on every member to skip automatic backups, or configure the same alias on every member.
Crafleet rejects mixed configured and unconfigured members or differing aliases.
See [backups](backups.md) for snapshot procedures.

## Diagnostics and completion

`validate` checks declarations and metadata; `doctor` checks Java, managed files, runtime, backups, and persistent completion. `doctor --json` or `--dry-run` is read-only. Interactive diagnosis may offer completion setup after a preview and confirmation.

```sh
crafleet completion install
crafleet completion install bash --dry-run
crafleet doctor --shell bash
```

Supported shells are Bash, Zsh, Fish, and PowerShell. The installer detects the calling shell or asks for one, shows changed paths, and preserves text outside its managed blocks. Edited or custom settings are not overwritten. For explicit noninteractive setup, use `completion install <shell> --yes`. Open a new shell or use the displayed loading command afterward; diagnosis cannot prove completion is loaded in the current terminal.

For manual setup, generate and load a script with `completion <shell>`. Completion uses local state without querying providers or executing commands. Use [JSON results](automation.md) for scripts.

## Console history and completion

Up/Down recalls saved commands for the current server and restores the draft when you return to the newest position. History keeps the latest 1,000 nonempty submissions, and consecutive duplicates are collapsed.

### Console completion addon

`console` can offer installation of the optional completion addon before entering the screen. Command history works without it. Read the [addon guide](../addons/console/README.md) for the three choices, per-server dismissal, `--ask-addon`, manual `addons` commands and compatibility. JSON console sessions remain non-interactive and never offer installation.

## Runtime limits

Use `crafleet settings show` to check the effective value and its source before changing a timeout.
See the [settings reference](settings.md) for precedence, unlimited values and changes that require a runner restart.

## Command progress

Human-readable commands show fast results directly. Longer commands display live progress in terminals and periodic updates on redirected stderr. Interrupted inspections may show partial results before their error.
Use `--json` for structured results without progress output. See the [automation contract](automation.md) for the output format.
