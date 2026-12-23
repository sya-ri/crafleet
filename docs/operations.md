# Server operations

For installation, see the [README](../README.md). Commands below run from a project directory; use `-C <directory>` to select another project.

## Artifacts and deployment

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

Use `crafleet deploy apply --force --dry-run` to inspect a settings-only deployment, then `crafleet deploy apply --force` to write it while running. An active installation must exist, JARs and launch settings must be unchanged, and every file write or deletion must be YAML, JSON, TOML, or properties. A pending installation containing unsupported changes is rejected in full; use `restart` for JAR, launch, or binary world/data changes. Starting, stopping, and unknown process states cannot be overridden.

The command writes files on disk; it does not confirm that Java has loaded them. Restart is the default advice for Paper; use a component's reload only when that component explicitly supports it. Crafleet never sends a common reload command. See [Paper commands](https://docs.papermc.io/paper/reference/commands/) and [Velocity commands](https://docs.papermc.io/velocity/built-in-commands/).

The server may overwrite these files later. Text formats can contain plugin save data as well as settings, so review the pending changes before forcing them. Only files being changed are checked against runtime; unrelated world updates do not block the operation. Conflicts in selected files, changed saved inputs, unsafe paths, and interrupted operations still block deployment.

Live deployment skips the full cold backup even when a repository is configured. It retains tokenized preimages of changed settings at `.crafleet/live-deploy/<operation-id>.json`. Keep these private files with the project. They contain settings only. A standalone live deployment that fails before committing tries to roll back its own writes. `LIVE_DEPLOY_ROLLED_BACK` means rollback succeeded and a new deployment can be prepared. Java and persisted runtime intent stay the same.

If a standalone live deployment is still interrupted, stop the server and run `recover` to roll back. If you have reviewed the runtime files and want to keep them, including any settings applied manually, use:

```sh
crafleet recover --keep-runtime --dry-run
crafleet recover --keep-runtime --yes
```

This can run with Java up. It archives the settings-only journal, discards its uncommitted pending installation, and leaves runtime files, saved files, and configuration observations as they are. Review `files diff` before preparing the next deployment. Apply any plugin-specific reload separately to activate manual edits.

`deploy plan` distinguishes the deployed installation from the runner's launch identity and reports activation as unconfirmed after a live deployment. A manual reload cannot be verified by Crafleet. Complete recovery groups use the same settings-only path for every member when any member is running; all members are checked before writing. An interrupted live group is rolled back after shutdown unless the complete group had committed.

A workspace-wide `plugins check` reports each available download once and lists the projects that need it. Releases that resolve to different artifacts stay separate. Use `plugins check --by-project` to see each project's locked and latest versions, or `--filter <project>` to check one project. JSON results include each project's checks.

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

Each project retains its own declaration and installation; the workspace shares a lock. `workspace list` shows members. Workspace-root read commands show all members, while mutations and single-project commands offer an interactive selection. In scripts, explicitly use `-r`, `--filter <name-or-path-pattern>`, or `-C <project>`. `--yes` does not select targets; zero matches is an error. `console`, `logs`, and `supervise` require one project.

Discovery stays within the workspace patterns and excludes hidden and runtime/config/node_modules directories. Use `!servers/retired/**` to exclude a subtree.

Servers sharing a database need the same `backup.group` and compatible database, repository, artifact, and retention settings. Select every group member for `start`, `restart`, `deploy apply`, `backup create`, and `backup apply`. For startup and deployment, omit `backup.repository` on every member to skip automatic backups, or configure the same alias on every member. Mixed configured/unconfigured members and differing aliases are rejected. Artifact preparation may target a subset. See [backups](backups.md) for recovery.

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

The documented limits are defaults. Configure supported limits with `settings` in project/workspace YAML, `CRAFLEET_SETTINGS_*`, or repeatable `--set key=integer`. Use `settings list` for defaults and `settings show` for effective values and sources. Supported limits accept integer `-1`; polling intervals and buffer/page sizes remain positive. See the [settings reference](settings.md) for all keys, precedence, deprecated inputs and restart requirements.

## Command progress

Human-readable commands show fast results directly. Longer commands display live progress in terminals and periodic updates on redirected stderr. Interrupted inspections may show partial results before their error.
Use `--json` for structured results without progress output. See the [automation contract](automation.md) for the output format.
