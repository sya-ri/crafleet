# Manage several servers on one host

Projects in a workspace share `crafleet-lock.yaml`. Each keeps its own declaration, runtime, managed files and installation state.
You can check for updates across the workspace and deploy them to independent servers one at a time.
If several servers write to the same database, [group them for maintenance and recovery](#shared-recovery-groups).

## Create a workspace

The examples use two existing [Crafleet projects](getting-started.md), `alpha` and `beta`, with distinct listening addresses or ports.
Run the commands from the directory **containing** `servers/`.

```text
servers/
├── alpha/
│   └── crafleet.yaml
└── beta/
    └── crafleet.yaml
```

Create the workspace declaration once. If `crafleet-workspace.yaml` already exists, [review its patterns](#change-which-projects-are-discovered) instead.

```sh
crafleet workspace init 'servers/*'
crafleet workspace list
crafleet -r validate
```

`workspace list` should show `alpha` in `servers/alpha` and `beta` in `servers/beta`.
These relative paths become the project keys in the root `crafleet-lock.yaml`.

`workspace init` leaves project files alone, including any old lockfiles. **It does not import their entries.**
Before the first `crafleet -r install`, run `crafleet -r install --dry-run` and compare unresolved requests with the old locks.
A request for `latest` can pick a different build when Crafleet creates the shared lock.
For an existing shared lock, see [frozen and offline installs](operations.md#prepare-edits-from-git).

### Change which projects are discovered

Edit the `projects` list in `crafleet-workspace.yaml`.
A pattern matches directories containing `crafleet.yaml`.
The default `servers/*` selects immediate children.
For nested projects, include the subtree and exclude retired directories explicitly.

```yaml
schemaVersion: 1
projects:
    - "servers/**"
    - "!servers/retired/**"
```

Include at least one positive pattern. The trailing `/**` in `!servers/retired/**` excludes descendants too.
Discovery stays under the workspace root, refuses symlink traversal and skips hidden directories, `runtime/`, `files/`, `config/` and `node_modules/`.

To include a project at the workspace root, add `"."`.
After editing, check each member's `name`, `directory` and lock `key` in `crafleet workspace list --json`.

## Select projects

From the workspace root, try the filters on a read command first. Reuse them for a change once the project list is correct.

| Scope | Example |
| --- | --- |
| One project by directory | `crafleet -C servers/alpha status` |
| One project by declared name | `crafleet --filter alpha status` |
| Both named projects | `crafleet --filter alpha --filter beta deploy plan` |
| Matching workspace paths | `crafleet --filter 'servers/*' plugins` |
| Every discovered member | `crafleet -r status` |

Filters match names or workspace-relative paths. Quote patterns so the shell passes them to Crafleet.
Repeated `--filter` options select projects matching **any** filter. A typo in one name can go unnoticed if the other filter matches.
`EMPTY_SELECTION` means none of the filters matched.
Names must be unique throughout the workspace.

From inside a project, the nearest project is the default target.
At a workspace root with no project of its own, multi-project reads such as `status`, `plugins`, `server` and `validate` automatically include all members.
An interactive terminal can offer a picker for changes or operations that require a specific target.
In scripts, CI and commands with `--json` or `--yes`, supply the selection explicitly. The picker is unavailable.

Use a single project for `command`, `console`, `logs`, `run`, `supervise` and `files` commands.
If broken YAML prevents discovery, `crafleet -C servers/alpha status` and `crafleet -C servers/alpha stop` can still reach the runner directly.
See [runtime controls](operations.md#runtime) for safe shutdown.

## Review updates across projects

```sh
crafleet -r plugins check
crafleet -r plugins check --by-project
```

If alpha and beta need the same two artifacts, the summary counts two updates across two projects.
Different downloads count separately. With `--by-project`, you see four updates, along with current and local plugins.
Both forms return per-project checks with `--json`.

To update LuckPerms on alpha alone, check that it appears in alpha's inventory and preview the change.

```sh
crafleet --filter alpha plugins
crafleet --filter alpha plugins update LuckPerms --dry-run
```

Run `crafleet --filter alpha plugins update LuckPerms` to prepare the update.
Check `crafleet -r deploy plan` for a new pending installation on alpha. Beta's lock entry should be unchanged.
If you target both projects and one lacks the named plugin, preparation fails with `PLUGIN_UNKNOWN` before provider lookup.

Independent projects can have separate [deployment windows](operations.md#choose-a-deployment-window).
If an operation succeeds on one project and fails on another, [check the per-project results](automation.md#preserve-partial-results-and-warnings) and retry only the failed projects.

## Shared recovery groups

To group alpha and beta, add `group: network` to the `backup` block in each project's `crafleet.yaml`.
Both projects need the same workspace and Crafleet home, distinct directories and distinct project IDs.
For shared databases, use the same ID and connection settings on both projects. The retention and artifact policies must also match.

For automatic backups, [register the same repository on each project](backups.md#back-up-a-group).
If neither project has a repository, Crafleet skips automatic backups. Configuring only one gives `BACKUP_GROUP_REPOSITORY`.

You can prepare an artifact update for one member, but `start`, `restart`, `deploy apply`, `backup create`, `backup apply` and `recover` require **every member**.
A partial selection fails with `BACKUP_GROUP_PARTIAL`. Select members by name or path. `--filter network` cannot match the value of `backup.group`.

### Restart a group

**A group restart brings up every member, including previously stopped servers.**
For a group consisting of alpha and beta, check both processes and preview their pending changes.

```sh
crafleet --filter alpha --filter beta status
crafleet --filter alpha --filter beta deploy plan
crafleet --filter alpha --filter beta restart --dry-run
```

If both servers are running, `start` leaves pending updates untouched.
If only one is running and an update is pending, `start` fails with `GROUP_RESTART_REQUIRED`.
In either case, schedule downtime for a restart. Check [group backup coverage](backups.md#back-up-a-group) and stop any unmanaged writers first.

```sh
crafleet --filter alpha --filter beta restart
crafleet --filter alpha --filter beta status
crafleet --filter alpha --filter beta deploy plan
```

For a pending update, Crafleet stops the running members, takes the configured group backup and applies the changes before launching both servers.
Both should now report `running`, and each pending ID from the preview should be active.

If you intend to leave the group stopped, stop every member and use `deploy apply` with the same filters instead.
For [live settings](operations.md#running-settings-deployment), any running member puts the whole group on the settings-only path.

`run` requires both a single project and a complete group.
For multiple members, launch the group with `start` or `restart` and follow a single server with `crafleet -C servers/alpha logs --follow`.
If maintenance is interrupted, preserve all member journals and [preview group recovery](recovery.md#preview-ordinary-recovery).
