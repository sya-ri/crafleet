# Manage several servers on one host

A workspace lets you inspect several projects together and record their artifact choices in one lockfile.
Each project keeps its own declarations, runtime, managed files and installation state.
If projects share a database, also [configure a recovery group](#shared-recovery-groups) so that maintenance covers every writer.

## Create a workspace

Run these commands from the common parent of the projects.
The examples use two existing [Crafleet projects](getting-started.md), named `alpha` and `beta`.
Assign distinct listening addresses or ports before running both servers on one host.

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

Check that the list contains the two expected names and directories.
`workspace init` creates the workspace declaration and leaves project files alone.
Each project now uses its workspace-relative path as a key in the root `crafleet-lock.yaml`.
In the example, the keys are `servers/alpha` and `servers/beta`.

If the projects previously had separate lockfiles, those entries are not automatically imported.
Check `crafleet -r install --dry-run` for unresolved artifacts.
Review the desired versions, especially declarations that request `latest`, before preparing a new shared lock.
See [preparing reviewed inputs](operations.md#prepare-edits-from-git) for frozen and offline installs.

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

Use at least one inclusion. A negative match on a directory alone can leave its descendants eligible.
Use `/**` to exclude the entire subtree.
Discovery stays under the workspace root, refuses symlink traversal and skips hidden directories, `runtime/`, `files/`, `config/` and `node_modules/`.

Run `crafleet workspace list --json` after editing.
Check each member's `name`, `directory` and lock `key`. Include the root project explicitly with `"."` if needed.

## Select projects

From the workspace root, check your selection with a read command before reusing the same flags for a change.

| Scope | Example |
| --- | --- |
| One project by directory | `crafleet -C servers/alpha status` |
| One project by declared name | `crafleet --filter alpha status` |
| Both named projects | `crafleet --filter alpha --filter beta deploy plan` |
| Matching workspace paths | `crafleet --filter 'servers/*' plugins` |
| Every discovered member | `crafleet -r status` |

Filters match names or workspace-relative paths. Repeating `--filter` selects the union of the matches.
Quote patterns so the shell passes them to Crafleet.
If the combined selection matches no projects, the command fails with `EMPTY_SELECTION`.
Names must be unique throughout the workspace, even when the filter selects a subset.

From inside a project, the nearest project is the default target.
At a workspace root with no project of its own, multi-project reads such as `status`, `plugins`, `server` and `validate` automatically include all members.
An interactive terminal can offer a picker for changes or operations that require a specific target.
Scripts, CI, JSON and `--yes` invocations should supply an explicit selection. `--yes` cannot select a project.

Use a single project for `command`, `console`, `logs`, `run`, `supervise` and `files` commands.
If broken YAML prevents discovery, `crafleet -C servers/alpha status` and `crafleet -C servers/alpha stop` can still reach the runner directly.
See [runtime controls](operations.md#runtime) for safe shutdown.

## Review updates across projects

```sh
crafleet -r plugins check
crafleet -r plugins check --by-project
```

The first view groups each available download with the projects that need it.
If both projects need the same two artifacts, the summary counts two updates across two projects.
The second view lists four project-specific updates in that case.
It includes current and local plugins as well.
Releases resolving to different artifacts stay separate.
JSON preserves the per-project checks with either form.

To prepare a plugin update for alpha alone, first confirm it declares the plugin.
The example uses LuckPerms.

```sh
crafleet --filter alpha plugins
crafleet --filter alpha plugins update LuckPerms --dry-run
```

When the selection is correct, run `crafleet --filter alpha plugins update LuckPerms`.
Review `crafleet -r deploy plan` and check that only the intended installation changed.
The update leaves beta's shared lock entry untouched.
If you target both projects and one lacks the named plugin, preparation fails with `PLUGIN_UNKNOWN` before provider lookup.

For independent projects, choose a [deployment window](operations.md#choose-a-deployment-window) for each.
A multi-project operation can succeed on one project and fail on another.
[Inspect partial results](automation.md#preserve-partial-results-and-warnings) before retrying.

## Shared recovery groups

Keep group members in the same workspace and Crafleet home. Each needs its own directory and project ID.
In each member's existing `backup` block, set `group` to the same value, for example `group: network`.
Use the same database ID and connection settings for that database on all members.
Match the retention and artifact policies.
For automatic backups, [register the same repository on each project](backups.md#back-up-a-group) before checking the full group.
Omitting it on every member skips automatic backups. A mixture of configured and unconfigured members is rejected.

You can prepare an artifact update for one member.
Select **every member** for `start`, `restart`, `deploy apply`, `backup create`, `backup apply` and `recover`.
A partial selection fails with `BACKUP_GROUP_PARTIAL`.
Filters match the member names or paths. Passing `--filter network` will not select projects by their `backup.group` value.

### Restart a group

Suppose alpha and beta form the entire group and both should be running after maintenance.
First check their processes and pending installations.

```sh
crafleet --filter alpha --filter beta status
crafleet --filter alpha --filter beta deploy plan
crafleet --filter alpha --filter beta restart --dry-run
```

The preview shows the plans without stopping Java.
Check [group backup coverage](backups.md#back-up-a-group), arrange downtime and stop any unmanaged writers before continuing.
If a member is already running, use `restart` to apply pending changes across the group.

```sh
crafleet --filter alpha --filter beta restart
crafleet --filter alpha --filter beta status
crafleet --filter alpha --filter beta deploy plan
```

The restart stops the running members, takes a configured backup for a pending update and applies pending changes.
It starts the entire group, **including previously stopped members**.
Check that both members are running and each reviewed pending ID has become active.

If you intend to leave the group stopped, stop every member and use `deploy apply` with the same filters instead.
For [live settings](operations.md#running-settings-deployment), any running member puts the whole group on the settings-only path.

`run` requires both a single project and a complete group.
For multiple members, launch the group with `start` or `restart` and follow a single server with `crafleet -C servers/alpha logs --follow`.
If maintenance is interrupted, preserve all member journals and [preview group recovery](recovery.md#preview-ordinary-recovery).
