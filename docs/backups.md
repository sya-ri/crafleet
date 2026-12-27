# Backups and recovery

Crafleet saves the selected world files, database dumps and active installation metadata together in an encrypted restic repository.
For your first backup, [register the repository](#register-a-repository) and [check coverage](#select-data-and-artifacts) while Java is running.
If servers share data, [register each member and select the complete group](#back-up-a-group).

| Command | Effect on the server |
| --- | --- |
| [`backup create`](#create-a-cold-backup) | Stops the selected servers for a snapshot, then normally resumes only those that were running. |
| [`backup restore`](#restore-a-snapshot) | Extracts a snapshot to a separate directory. The live world stays untouched. |
| [`backup apply`](#preview-and-apply) | Stops the selected servers, replaces live data and leaves Java stopped. |

If `backup apply` was [interrupted](#interrupted-operations), keep writers stopped.

## Decide when backups are required

Set `backup.repository` to require a cold backup before `start`, `run`, `restart` or a stopped `deploy apply` replaces an existing installation or runtime data.
If a prerequisite check or the snapshot fails, the update stops.

On a standalone project's first launch, Crafleet skips that backup if there is no active installation and `runtime/` contains no files other than `eula.txt`.
If the new server will use an existing database or shared directory, [back it up explicitly](#create-a-cold-backup) first. A snapshot without an active installation supports [extraction only](#restore-a-snapshot).

**Without a repository, automatic backups are skipped.** This applies even if you have declared files or databases.
`doctor` reports `skip` for `backup.repository`, and Crafleet proceeds without prompting or preparing restic.
You can still run `backup plan` for a standalone project. Explicit snapshots and `backup apply` require a repository.

Even with a repository, [live settings deployment](operations.md#running-settings-deployment) saves only the affected settings and skips the cold backup.

## Register a repository

Crafleet prepares restic on Linux and macOS (x64 or arm64) and Windows (x64).
Other architectures support `backup plan` only.

1. Verify the local disk or NAS is mounted. Choose an absolute path outside selected data and staging, with an existing parent. On Windows, for example, use `C:\Backups\survival`.
2. Set the repository password in an environment variable or use `--password-file` with a private file. Keep the reference available across sessions.
3. Run the following commands from the server project. Use `--init` only for a new encrypted repository in an empty or absent directory. Omit it to register existing storage.

```sh
crafleet backup setup main --path /mnt/backups/survival --password-env CRAFLEET_BACKUP_PASSWORD --init
crafleet backup check --repository-only
crafleet backup plan
```

After setup, `crafleet.yaml` should contain `repository: main` under `backup`.
The host registry (`~/.crafleet/repositories.json`) stores the path, password reference and repository ID. `CRAFLEET_HOME` relocates the registry and cache.
Use a different alias for each path or password reference.

`Backup repository access and identity verified.` means Crafleet decrypted the repository configuration and matched its ID.
Checking [snapshot integrity](#inspect-snapshots) requires a separate command.
A missing mount or changed ID blocks creation. Verify the mounted path before retrying.

**Check the plan again after setup.** If the project had no `backup` block, the earlier plan used default patterns, but setup writes `files: []`.
Add the [file patterns](#select-data-and-artifacts) you need before taking a snapshot.

## Select data and artifacts

Run `crafleet backup plan` after editing `crafleet.yaml`. Use `crafleet backup plan --json` if the terminal cuts off the list.

| Plan output | What to check |
| --- | --- |
| **Roots** | Look for the runtime directory and each shared data location. |
| **Selected files after exclusions** | Find a known world file such as `runtime/world/level.dat`. A listed root alone does not guarantee that its files were selected. |
| **Databases** | Match each ID to a database that must agree with the world. |
| **Staging estimate** | Allow extra space for database dumps and embedded JARs. |

New projects select `runtime/**` and `shared-data/**` with the exclusions shown below.
This example keeps both and adds the active JARs separately. Omit `shared-data/**` only if you do not need that data.

```yaml
backup:
    repository: main
    artifacts: all
    files:
        - runtime/**
        - shared-data/**
        - "!**/*.[jJ][aA][rR]"
        - "!runtime/logs/**"
        - "!runtime/crash-reports/**"
        - "!runtime/libraries/**"
        - "!runtime/cache/**"
        - "!runtime/versions/**"
```

Relative rules start at the project directory. A pattern includes paths, `!` excludes them and the last match wins.
Crafleet ignores `.gitignore` and rejects `!!`. Name external sources explicitly, for example `/srv/scores/**`.
A missing external source, symlink or junction can block the plan.

### Choose how to recover JARs

| `backup.artifacts` | Embedded in the snapshot | What you need later |
| --- | --- | --- |
| `none` (default) | No JARs | Exact JAR bytes in the cache or available from their sources |
| `local` | Active `file:` artifacts | The other active JARs from their cache or providers |
| `all` | All active server and plugin JARs | The snapshot supplies the JARs even without the original files, local cache or provider access |

The `!**/*.[jJ][aA][rR]` rule excludes JARs from ordinary file copying. Crafleet embeds active JARs separately according to `backup.artifacts`, once per SHA-256 hash.
Pending and unmanaged JARs are never embedded. Keep a copy of any custom JAR you have left out.
Recovery also requires repository access, restic, secrets and a compatible JVM.

This CLI reads formats 1–3. Format 2 added embedded JARs. Format 3 also carries active managed file objects and comparison baselines regardless of `backup.artifacts`.
Restore verifies hashes and sizes before populating either store. Older CLIs may reject newer formats.

### Databases

Give each entry under `backup.databases` a stable ID to use when you [apply a snapshot](#preview-and-apply).

| Engine | Configure | Check before maintenance |
| --- | --- | --- |
| SQLite | `kind: sqlite` and a project-relative `path` | Crafleet dumps the database, including committed WAL data, and omits the raw file and sidecars from ordinary copying. Close it cleanly before restore. |
| MySQL or MariaDB | `kind: mysql` or `mariadb`, `host`, optional `port`, `database`, `user` and a `password` reference | All base tables must use InnoDB. Install the matching dump and query clients. Use `sslCa` outside loopback. |
| PostgreSQL | [Credentials, clients and privileges](postgresql-backup.md#configuration) | [Check staging and replacement requirements](postgresql-backup.md#database-privileges). |

For example, add this SQLite entry under the existing `backup` key.

```yaml
databases:
    - id: players
      kind: sqlite
      path: runtime/plugins/Stats/players.sqlite3
```

For MySQL use `mysqldump` and `mysql`. For MariaDB use `mariadb-dump` and `mariadb`.
The optional `command` and `restoreCommand` keys select the dump and query executables. Supply the password as an `env` or `file` reference.

### Back up a group

Set the same `backup.group`, artifact policy and retention on every managed writer.
Match IDs and connection settings for shared databases. Each shared file and database is captured once.

Register the repository **one project at a time**. Selecting both for `backup setup` returns `SINGLE_PROJECT`.
For a new repository shared by `alpha` and `beta`, [prepare the path and password](#register-a-repository), then run these commands at the workspace root.
Only the first registration needs `--init`. For existing storage, omit it entirely.

```sh
crafleet --filter alpha backup setup main --path /mnt/backups/network --password-env CRAFLEET_BACKUP_PASSWORD --init
crafleet --filter beta backup setup main --path /mnt/backups/network --password-env CRAFLEET_BACKUP_PASSWORD
```

Use the same alias, path and password reference for every member.
Until setup is complete, a group operation can fail with `BACKUP_GROUP_REPOSITORY`.
Before any member has a repository, `backup plan` can show only the first project.

With both members registered, **select the entire group**. The plan should include both runtime directories and all shared data.

```sh
crafleet --filter alpha --filter beta backup check --repository-only
crafleet --filter alpha --filter beta backup plan
```

The remaining examples show a standalone project. For a group, keep `--filter alpha --filter beta` after `crafleet` for [the full selection](workspaces.md#shared-recovery-groups).
Creation, application, recovery and startup can fail with `BACKUP_GROUP_PARTIAL` if a member is missing.
Inspect or apply one project or one complete group at a time.

## Create a cold backup

Check which servers are running and record their active installation IDs. Verify the repository and selection before scheduling downtime.

```sh
crafleet status
crafleet backup check --repository-only
crafleet backup plan
```

Stop unmanaged writers yourself. To keep Java stopped for further maintenance, add `--leave-stopped` to `backup create`.

```sh
crafleet backup create
crafleet status
```

Record the snapshot ID from `Created cold backup`. Unless you used `--leave-stopped`, previously running servers should be back on the same active installations. Pending updates stay pending.

| Where creation stopped | What to do |
| --- | --- |
| Repository, staging space or database checks failed before shutdown | Running servers stay up. Correct the reported prerequisite and retry. |
| Snapshot failed after shutdown | Leave writers stopped. Check the error and the status of every member before retrying. |
| `BACKUP_SAVED_RESTART_FAILED` | The snapshot succeeded. Find it in `crafleet backup list`, then check each server's status and logs. Once the cause is resolved, `crafleet start --active` starts the selected servers without applying pending updates. In a group this can also start members that were stopped before the backup. |

### Inspect snapshots

```sh
crafleet backup list --latest 10
crafleet backup list --latest 10 --json
```

Omit `--latest` for the full history. JSON includes IDs, timestamps, tags and available hostnames.
`--include-paths` adds recorded source paths up to the output limit. For new snapshots these are staging directories.
To inspect individual files, run `crafleet backup show SNAPSHOT_ID --json`.

Use `crafleet backup diff BEFORE_ID AFTER_ID` to compare two snapshots.
Run `crafleet backup check` for repository integrity or `crafleet backup check --read-data` to read all encrypted packs.
Allow time and memory for a full data check. On sensitive hosts, consider an OS resource group for restic maintenance.

## Restore a snapshot

Use `crafleet backup list` to choose a snapshot from this project or group.
Replace `SNAPSHOT_ID` with its ID (8–64 lowercase hexadecimal characters).
Choose a private, empty directory outside the project, Crafleet home and repositories. Restored files can contain plaintext credentials.

```sh
crafleet backup show SNAPSHOT_ID --json
crafleet backup restore SNAPSHOT_ID --to /restore/survival --dry-run
```

Check the creation time, files and databases in the snapshot. The preview checks the snapshot tree and estimates space for both the temporary archive and the extracted data.
If the selection and destination are correct, extract the snapshot.

```sh
crafleet backup restore SNAPSHOT_ID --to /restore/survival
```

**For inspection, stop here.** Extraction verifies the data without touching the live world.
If any member lacks a recorded active installation, you can inspect the files but cannot apply the snapshot automatically.

### Preview and apply

**`backup apply` can delete or overwrite data and clears pending installations.** Keep the extraction intact until recovery is complete.
Use the JSON from `backup show` to build the command. Supply the same options in both the preview and the final command.

| Snapshot contains | Required selection |
| --- | --- |
| Runtime files only | No mapping is needed. Crafleet restores each member's own `runtime/`. |
| Files under an additional data root | Look up its ID and kind in `result.roots`. Supply `--map ROOT_ID=ABSOLUTE_PATH` for each additional root with files. Stored source paths are never automatic destinations. |
| Database dumps | Repeat `--database ID` for every entry in `result.databases`. Verify the current target for each matching ID and engine in `crafleet.yaml`. A partial database restore is refused. |

**Leave runtime roots out of `--map`.** In a group snapshot they also have `external: true`.
Identify them by `result.active.group.members[].runtimeRootId`.
Mapping one of these IDs explicitly fails with `RESTORE_MAPPING`.

For a standalone project with only runtime files, preview the replacement with this command.

```sh
crafleet backup apply /restore/survival --dry-run
```

For a snapshot with a `shared-data/**` directory and the SQLite database `players`, replace `ROOT_ID` with the shared directory's ID.
For a `file` root, map to the full filename instead, such as `/srv/survival/shared-data/scores.dat`.

```sh
crafleet backup apply /restore/survival --map ROOT_ID=/srv/survival/shared-data --database players --dry-run
```

If you see `DATABASE_SQLITE_BUSY`, close SQLite cleanly before repeating the preview. Do not delete `-wal`, `-shm` or `-journal` files to bypass the check.

Review every `replace` and `remove` entry. Add `--json` if the preview is truncated.
Under restored roots, Crafleet can remove a file that the current backup plan selects if the snapshot lacks it.
If `RESTORE_UNPROTECTED_TARGET` blocks the operation, include the affected data file in the pre-restore backup before replacing it.
The preview verifies embedded JARs. Pending or newer JARs cannot replace missing or corrupt ones.
The final command also checks access to other required JARs and tests database connectivity before shutdown.

Stop unmanaged writers to the target files and databases. Repeat the reviewed command without `--dry-run` and confirm.
Crafleet stops the selected writers, takes a pre-restore snapshot, restores data and the recorded active artifacts, and leaves Java stopped.

Record the **pre-restore snapshot** ID separately from the snapshot you applied. It identifies the data saved immediately before replacement.
Check `crafleet status` and `crafleet deploy plan`. Expect a stopped server with an active installation and no pending installation.

Verify the restored world and databases before running `crafleet start --active`.
Check the logs and confirm that plugins can read player data before allowing players back.
The YAML and shared lock stay unchanged, so `install` can prepare the declared versions again.

## Interrupted operations

Keep partial files, the extraction and journals intact while you [check process state](recovery.md#inspect-without-changing-files).
The project's restore journal is `.crafleet/restore.json`. Group restores also use `.crafleet/group-restore.json` at the workspace root.
For [stale locks](recovery.md#when-a-lock-remains), preview cleanup and recovery together.

| Interruption | What to do |
| --- | --- |
| Failed extraction | Leave any `.crafleet-restore-incomplete.json` marker in place. Investigate the error and extract again into a fresh empty directory. |
| `backup apply` failed before writing a restore journal | Check `crafleet status` and `crafleet doctor --json`. Java may already be stopped. If no operation needs recovery, correct the reported error and repeat the [apply preview](#preview-and-apply). |
| File replacement or SQLite restore | Keep writers stopped. Investigate changed targets or SQLite sidecars first. [Preview recovery](recovery.md#preview-ordinary-recovery) with `crafleet recover --dry-run --json` for the project or complete group. A `restore: true` row means recovery will resume the recorded replacement. |
| MySQL or MariaDB import may have begun (`RESTORE_DATABASE_RECOVERY`) | Keep writers stopped. Use the journal's pre-restore `backupId` for manual database recovery. Crafleet will not replay a possibly partial import. |
| PostgreSQL replacement | [Resume the verified stage](postgresql-backup.md#interrupted-recovery). Leave the retained database disabled. |
| `RESTORE_CLEANUP` after group recovery | The group was restored and remains stopped. Inspect the private working directory named in the error before cleaning it up. Do not apply the snapshot again. |
| Capture or migration of saved files | Follow [file recovery](files.md#recovery). |

If Java has run against the replacement, a rollback must recover the world, databases and active JARs together from a consistent snapshot.

## Pruning

Set at least one positive integer in `backup.retention`. Supported keys are `keepLast`, `keepDaily`, `keepWeekly` and `keepMonthly`.
Run `crafleet backup prune` and inspect the proposed removals for the selected project or group.
Only after reviewing the list, use `crafleet backup prune --apply` and confirm to remove snapshots and prune unused data.

`crafleet cache prune` previews a separate cleanup of the local artifact cache at `~/.crafleet/cache/artifacts/sha256/` by default.
It protects registered locks, active and pending installations and operations in progress.
Check that older unembedded artifacts remain retrievable before adding `--apply`.

## Runtime limits

Run `crafleet settings show` to see effective limits.
The [settings catalog](settings.md#catalog) lists file, byte and timeout controls and which accept `-1`.
If a limit blocks journal recovery, leave the journal intact and raise the indicated setting before retrying.
