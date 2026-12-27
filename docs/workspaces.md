# Manage several servers on one host

Projects in one workspace share `crafleet-lock.yaml` but keep separate declarations, runtimes, managed files and installations.
You can update one project at a time. If several servers write to the same database, [restart them together](#shared-recovery-groups).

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

If `crafleet-workspace.yaml` already exists, skip `workspace init` and [check its patterns](#change-which-projects-are-discovered).

```sh
crafleet workspace init 'servers/*'
crafleet workspace list
crafleet -r validate
```

`workspace list` should show `alpha` in `servers/alpha` and `beta` in `servers/beta`.
These relative paths become the project keys in the root `crafleet-lock.yaml`.

**Project lock entries are not imported.** The original lockfiles stay in place.
Before preparing either server, check what will resolve against the shared lock.

```sh
crafleet -r install --dry-run
```

Compare unresolved requests with the old lockfiles. A request for `latest` can pick a different build.
If you need a particular build, adjust its declaration and preview again.
Run `crafleet -r install` when ready, then review `crafleet -r deploy plan`. Both projects should remain in their previous process state.

On a host with a reviewed shared lock, use `crafleet -r install --frozen-lockfile` to reject stale or missing entries.
A frozen install can still download artifacts. [Prepare the cache](operations.md#check-the-cache-before-offline-maintenance) before adding `--offline`.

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
Names must be unique throughout the workspace.

Repeated `--filter` options select projects matching **any** filter.
For example, `crafleet --filter alpha --filter betta status` can succeed with just alpha.
Check the returned names against the complete list you intended. `EMPTY_SELECTION` means none of the filters matched.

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

If a selected project lacks the plugin, preparation fails with `PLUGIN_UNKNOWN` before provider lookup.
Correct the selection or plugin ID and preview again.

When the preview matches your intent, prepare the update and inspect both projects.

```sh
crafleet --filter alpha plugins update LuckPerms
crafleet -r deploy plan
```

Look for a new pending installation on alpha and record its ID. Beta's lock entry should be unchanged.
If alpha shares data with beta, [restart the entire group](#restart-a-group) even though only alpha has an update.

For an independent, running alpha, review `crafleet --filter alpha restart --dry-run`.
Check `crafleet --filter alpha doctor --json` before scheduling downtime.
A skipped `backup.repository` check means the deployment will proceed without an automatic backup.

```sh
crafleet --filter alpha restart
crafleet --filter alpha status
crafleet -r deploy plan
```

After the restart, alpha should be running with the recorded ID active. Beta should have the same installation as before.
For an already stopped server, [choose whether to launch it](operations.md#choose-a-deployment-window).
If a multi-project operation partly succeeds, [inspect each failure](automation.md#preserve-partial-results-and-warnings) and check the affected processes before retrying.

## Shared recovery groups

To group alpha and beta, add `group: network` to the `backup` block in each project's `crafleet.yaml`.
Both projects need the same workspace and Crafleet home, distinct directories and distinct project IDs.
For shared databases, use the same ID and connection settings on both projects. The retention and artifact policies must also match.

For automatic backups, [register the same repository alias](backups.md#register-a-repository) on both projects.
Use `--init` only once for a new repository. When registering existing storage, omit it.
If neither project has a repository, Crafleet skips automatic backups. Configuring only one gives `BACKUP_GROUP_REPOSITORY`.

With the common alias configured, check the repository and [backup coverage](backups.md#back-up-a-group) for the entire group.

```sh
crafleet --filter alpha --filter beta backup check --repository-only
crafleet --filter alpha --filter beta backup plan
```

Confirm the expected paths from each project and a single entry for each shared database.
Without an alias, `backup plan` can show only the first member.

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
In either case, schedule downtime and stop unmanaged writers before restarting.
The preview cannot test shutdown, backup or readiness.

```sh
crafleet --filter alpha --filter beta restart
crafleet --filter alpha --filter beta status
crafleet --filter alpha --filter beta deploy plan
```

For a pending update, Crafleet stops the running members, takes the configured group backup and applies the changes before launching both servers.
Both should now report `running`, and each pending ID from the preview should be active.

To leave the group stopped, stop every member and run `crafleet --filter alpha --filter beta deploy apply`.
If any member is running, `deploy apply` requires `--force` and the whole group must qualify for [live settings deployment](operations.md#running-settings-deployment). That path skips the cold backup.

`run` requires both a single project and a complete group.
For multiple members, launch the group with `start` or `restart` and follow a single server with `crafleet -C servers/alpha logs --follow`.
If maintenance stops unexpectedly, preserve all member journals and check both processes before trying again.
For [ordinary recovery](recovery.md#preview-ordinary-recovery), verify both are stopped and run `crafleet --filter alpha --filter beta recover --dry-run --json`.
Inspect the group row as well as both project rows. Repeat with the same selection and omit `--dry-run` only if the proposed actions are safe.
