# Operations

## Target and inspect

Select projects with `-C <project>`, `--filter` or `-r`.
Workspace reads can list all members. Mutations in JSON, CI and noninteractive modes require an explicit selection.
For grouped lifecycle and backup operations, select the complete recovery group.
Even with a broken declaration, `crafleet -C <project> stop` can stop the server.

```sh
crafleet validate --json
crafleet status --json
crafleet doctor --json
crafleet deploy plan --json
```

Check both the JSON `ok` field and the exit code.
After a partial failure, keep the per-project results for successful operations.

Finite commands return one document.
Followed logs, `run`, `supervise` and the JSON console stream NDJSON with a final result event on normal completion.
Check `--help --json` for arguments, target counts and input alternatives.
Use structured results for inventories because display tables and completion suggestions can omit entries.

## Initialize or import

```sh
crafleet init survival --name survival --type paper --version 26.2
crafleet -C survival install
crafleet -C survival start
```

Resolve [EULA consent](safety-and-recovery.md#consent) before Paper initialization or launch. Omitting `backup.repository` permits startup and deployment without automatic backups, including existing runtime data. Recovery groups must either omit the repository on every member or configure the same alias on every member. Configured backup failures block deployment.

`import <source> <destination> --name <name> --type <type> --version <version> --stopped` copies a stopped server, preserving the source. Verify the source is stopped and retain it until the imported project is checked.

## Prepare artifacts

Before applying pending changes, read [deployment and downtime](safety-and-recovery.md#deployment-and-downtime).
Compare the launch ID from `status --json` with the active installation in `deploy plan`.
They can differ after settings changed on disk while Java was running.

| Command | Effect |
| --- | --- |
| `plugins`, `server` | Local declared/locked/pending/active inventory; `--latest` adds provider status. |
| `plugins inspect <jar>` | Read the plugin's descriptor identity. |
| `plugins add <sources...>`, `plugins remove <names...>` | Update declarations and pending; removal retains data. |
| `install` | Reproduce unchanged locks and resolve changed declarations; `--frozen-lockfile` rejects stale/missing entries. |
| `plugins check [names...]`, `server check` | Report provider updates without mutation. |
| `plugins update [names...]`, `server update` | Select new versions and stage pending. No names updates all plugins; plugin `--to` needs one name. |
| `deploy apply`, `deploy discard` | Apply while stopped, or drop pending while retaining desired YAML/lock. `apply --force` while running permits structured settings only with unchanged JARs/launch settings and setting preimages instead of a cold backup. |

Use explicit sources for automation. Source-free `plugins add` opens an online, single-project Modrinth picker only in an interactive terminal, without `--json`, `--yes`, or `--offline`. Picker dry runs may search but do not download or stage.

## Runtime and supervision

`start` launches the server. `restart` stops it gracefully first.
Both can apply pending changes. With `--active`, they use the deployed installation.

| Command | Effect |
| --- | --- |
| `run` | Follow logs. Ctrl-C requests a stop. |
| `console` | PageUp or the mouse wheel loads history. End returns to live output. Ctrl-C detaches and leaves the server running. |
| `logs --follow` | Ctrl-C stops following logs and leaves the server running. |
| `command <text>` | Send one command. |

For a recovery group with several projects, start all members together and follow one member's logs.
`run` requires both a single project and a complete group.

Use `supervise` for one project after a successful explicit start.
It restarts active artifacts offline. The default delay is ten seconds with at most five automatic starts in five minutes.
Readiness failures, exhausted restart limits, unknown processes, unsafe locks and interrupted operations block automatic starts.
A successful explicit start or restart enables them again. Without recorded intent, the supervisor stays idle.

`stop` and cancelling `run` record that the server should stay stopped.
SIGINT or SIGTERM to the supervisor stops Java while preserving intent.
Services should invoke `supervise` directly because an unconditional `start` overrides intentional stops.
Every operator needs at least 0.2.0. Upgrade supervisors before introducing newer declaration fields.

## Capture files

Read [project files](project-files.md#managed-files) first. After registering secrets other than the automatic Paper management-server credential and stopping the server, select exact paths or a bounded capture:

```sh
crafleet files list --candidates
crafleet files capture --initial --include 'plugins/MyPlugin/progress/**/*.yml' --keep-missing
crafleet files diff
crafleet install
```

A bare `files capture` saves every managed file.
For a request about one file, pass its exact runtime-relative path to capture and track it.
Inspect conflicts before `files resolve <path> --use base|runtime`.
Deployment rechecks runtime and refuses unreviewed changes.

For a new text file containing a registered secret, verify the intended location locally before the first capture.
An exact-path capture with no template can fail with `SECRET_LOCATION` (exit 3). Preview discovery for just that file and review the path before saving.

```sh
crafleet files capture --initial --include plugins/Chat/config.yml --dry-run
crafleet files capture --initial --include plugins/Chat/config.yml
```

Check for `${secret:DATABASE_PASSWORD}` in the saved copy without printing credential values.
If a secret moves in an already tracked file, stop and investigate the change. Do not treat it as a first capture.

While the server runs, tracking, capture, conflict resolution and migration require `--force`.
Explain that live reads can miss unsaved data or see inconsistent files before making a change.
Capture and resolution refuse detected concurrent edits and leave runtime untouched.
Untracking and previews need no force flag.
Starting, stopping, unknown ownership and recovery checks still block mutations.
These rules also cover legacy `config` tracking, capture and resolution.

After a live settings deployment report that activation is unconfirmed.
Crafleet sends no automatic reload.

## Back up and restore

Backup setup is optional for `start`, `run`, `restart`, and `deploy apply`. Without `backup.repository`, these operations skip automatic backups and restic preparation; `doctor` reports `skip`. Explicit snapshot operations and `backup apply` still require a repository; `backup plan` works without one.

Register an absolute repository outside runtime/staging with an existing parent. `backup setup <id> --path <path> --password-env <name> --init` creates a new repository; omit `--init` for an existing one. `--password-file` is an alternative.

For a group, run `backup setup` separately on each project with the same alias, path and password reference. Initialize new storage only once. Then select all members for checks and snapshot operations.
Recheck `backup plan` after setup. A missing `backup` block can become `files: []`, and plans before group registration can cover just one member.

Use `backup check --repository-only` for a lightweight access and repository ID check. Use `backup plan`, `create`, `list --latest <count>`, `show <id>`, and `check --read-data` as needed. Cold backup resumes only previously running servers with the same active installation; `--leave-stopped` prevents resume.

Choose one exact 8–64-character lowercase hexadecimal snapshot ID from `backup list --json` and inspect it. Resolve ambiguous dates or rollback criteria with the user or an explicit policy before applying.

```sh
crafleet backup restore SNAPSHOT_ID --to /restore/survival
crafleet backup apply /restore/survival --dry-run
crafleet backup apply /restore/survival
```

`restore` extracts to a separate empty directory.
Before applying it, select additional data roots containing files with `--map root-id=absolute-path` and databases with `--database id`.
Crafleet maps each member's `runtimeRootId` automatically, even for an external root. Leave those IDs out of `--map`.

`apply` verifies the targets, stops the group and takes a pre-restore snapshot.
It restores the data and active installation, clears pending changes and leaves Java stopped.
The desired YAML and lock stay unchanged.

After inspecting restored state, `start --active` starts the restored installation. A later `install` can prepare the current desired declaration again. Check status, artifacts, relevant logs/files, and the application's actual health signal. See [recovery constraints](safety-and-recovery.md).

## Maintenance

For `RECOVERY_REQUIRED` or `BUSY`, identify the [interrupted operation](safety-and-recovery.md#interrupted-operations) before choosing a recovery command.

`backup prune` and `cache prune` preview; `--apply` deletes. `recover --dry-run` previews journal recovery; run `recover` within the authorized scope. `--unlock` cleans up stale locks before continuing with recovery. It never stops Java. File migration has its own resume/rollback command.

`completion <shell>` generates a script. `completion install [shell]` previews persistent setup and asks for confirmation; explicit noninteractive installation requires `--yes`. It preserves custom settings. `doctor --json`, `--dry-run`, `--yes`, CI, and non-TTY runs do not install completion. A passing check describes persistent setup, not the current shell's loaded state.

## JSON console

`console --json` accepts bounded UTF-8 NDJSON requests for one running project.
For example, `{"id":"1","command":"list"}` sends `list`.
Check the `connected` event for input limits.
The runner echoes IDs and can process the same ID more than once.

A command result of `ok` confirms a write to stdin.
Execution remains `"unconfirmed"`, and log lines carry no request ID.
If an acknowledgement is lost, Java may still have received the command.

At EOF the CLI processes accepted input, then detaches.
Ctrl-C, pipe failure or the original runner ending also detach the session.
The CLI never stops the server, reconnects or retries on detachment.
Check server status separately because `serverStopped: false` describes the detach operation.
See the [JSON console protocol](https://github.com/sya-ri/crafleet/blob/master/docs/automation.md#json-console-sessions).

## Official console addon

`crafleet addons` and `addons info console` inspect the local catalog and state. `addons add console`, `addons update console`, and `addons remove console` prepare changes for the next start/restart without restarting automatically. Unsupported servers are skipped. `console --ask-addon` overrides this server's saved invitation dismissal once; it cannot be combined with `--yes`. See [the addon guide](https://github.com/sya-ri/crafleet/blob/master/docs/console.md).
