# Backups and recovery

Crafleet stops the managed servers so it can save the world, databases and active installation together in an encrypted restic repository.
You can [register the repository](#register-a-repository) and [check coverage](#select-data-and-artifacts) while Java is running.
For shared data, [register each member and select the complete group](#back-up-a-group).

| Command | Effect on the server |
| --- | --- |
| [`backup create`](#create-a-cold-backup) | Stops the selected servers for a snapshot, then normally resumes only those that were running. |
| [`backup restore`](#restore-a-snapshot) | Extracts a snapshot to a separate directory. The live world stays untouched. |
| [`backup apply`](#preview-and-apply) | Stops the selected servers, replaces live data and leaves Java stopped. |

If a restore was [interrupted](#interrupted-operations), keep writers stopped.

## Decide when backups are required

Set `backup.repository` to require a cold backup before `start`, `run`, `restart` or a stopped `deploy apply` replaces an existing installation or runtime data.
If a prerequisite check or the snapshot fails, the update stops.

**Without a repository, automatic backups are skipped.** This applies even if you have declared files or databases.
`doctor` reports `skip` for `backup.repository`, and Crafleet proceeds without prompting or preparing restic.
You can still run `backup plan` for a standalone project. Explicit snapshots and `backup apply` require a repository.

Even with a repository, [live settings deployment](operations.md#running-settings-deployment) saves only the affected settings and skips the cold backup.

## Register a repository

Crafleet prepares restic on Linux and macOS (x64 or arm64) and Windows (x64).
Other architectures support `backup plan` only.

1. Verify the local disk or NAS is mounted. Choose an absolute path outside selected data and staging, with an existing parent. On Windows, for example, use `C:\Backups\survival`.
2. Set the repository password in an environment variable or use `--password-file` with a private file. Keep the reference available across sessions.
3. Use `--init` only for a new encrypted repository in an empty or absent directory. Omit it to register existing storage.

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

**Check the plan after setup, even if you ran it earlier.**
If the project had no `backup` block, the earlier plan used default patterns. Setup writes `files: []` in that case.
Add [file patterns](#select-data-and-artifacts) and confirm that a known world file appears before taking a snapshot.

## Select data and artifacts

In `crafleet backup plan`, look for shared data under **Roots**, a known world file under **Selected files after exclusions** and each database ID under **Databases**.
If the terminal cuts off the list, use `crafleet backup plan --json`.
Allow space beyond the **Staging estimate** for database dumps and embedded JARs.

New projects select `runtime/**` and `shared-data/**` with the exclusions shown below.
This example for `crafleet.yaml` omits shared data and adds the active JARs separately.

```yaml
backup:
    repository: main
    artifacts: all
    files:
        - runtime/**
        - "!**/*.[jJ][aA][rR]"
        - "!runtime/logs/**"
        - "!runtime/crash-reports/**"
        - "!runtime/libraries/**"
        - "!runtime/cache/**"
        - "!runtime/versions/**"
```

Relative rules start at the project directory. A pattern includes paths, `!` excludes them and the last match wins.
Crafleet ignores `.gitignore` and rejects `!!`. Name external sources explicitly, for example `/srv/scores/**`.
A missing external source, symlink or junction can block the plan. Rerun the plan after editing the patterns.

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

Use the [same full selection](workspaces.md#shared-recovery-groups) for creation, application, recovery and startup. A partial selection can return `BACKUP_GROUP_PARTIAL`.
Inspect or apply one project or one complete group at a time.

## Create a cold backup

1. Check `crafleet status` and `crafleet backup plan`. Stop unmanaged writers yourself.
2. Run `crafleet backup create`. Add `--leave-stopped` to prevent automatic resume.
3. Record the snapshot ID. Check `crafleet status` for expected processes and active installations.

Crafleet checks repository identity, staging capacity and database prerequisites before shutdown. If those checks fail, running servers stay up.
Unless you passed `--leave-stopped`, Crafleet resumes previously running servers after a successful snapshot.
It starts the same active installations and leaves pending updates untouched.

If snapshot creation fails after shutdown, the servers stay stopped.
If you see `BACKUP_SAVED_RESTART_FAILED`, the snapshot succeeded but a server failed to resume.
Look up the snapshot in `crafleet backup list` and check each server's status and logs before restarting it.

### Inspect snapshots

```sh
crafleet backup list --latest 10
crafleet backup list --latest 10 --json
```

Omit `--latest` for the full history. JSON includes IDs, timestamps, tags and available hostnames.
`--include-paths` adds recorded source paths up to the output limit. For new snapshots these are staging directories.
To inspect individual files, run `crafleet backup show SNAPSHOT_ID --json`.

Use `backup diff BEFORE_ID AFTER_ID` to compare two snapshots.
Run `backup check` for repository integrity or `backup check --read-data` to read all encrypted packs.
Allow time and memory for a full data check. On sensitive hosts, consider an OS resource group for restic maintenance.

## Restore a snapshot

Replace `SNAPSHOT_ID` with an ID from `backup list` (8–64 lowercase hexadecimal characters).
Choose a private, empty directory outside the project, Crafleet home and repositories.
Restored files can contain plaintext credentials.

```sh
crafleet backup show SNAPSHOT_ID --json
crafleet backup restore SNAPSHOT_ID --to /restore/survival --dry-run
crafleet backup restore SNAPSHOT_ID --to /restore/survival
```

The preview estimates required space. Extraction verifies the data without touching the live world.
For inspection, stop here. If the snapshot lacks an active installation for any member, you can inspect the files but cannot apply the snapshot automatically.

### Preview and apply

**`backup apply` can delete or overwrite data and clears pending installations.** Keep the extraction intact until recovery is complete.
For a standalone project with only runtime files, preview the replacement with this command.

```sh
crafleet backup apply /restore/survival --dry-run
```

If the snapshot includes other targets, pass these options to `backup apply` **with and without `--dry-run`**.

| Snapshot contains | Required selection |
| --- | --- |
| Files under an additional data root | Use `--map ROOT_ID=ABSOLUTE_PATH` for each additional root with files. Get its ID and kind from `backup show SNAPSHOT_ID --json`. Stored source paths are never automatic destinations. |
| Database dumps | Repeat `--database ID` once for each dump. Each ID and engine must match a current declaration. A partial database restore is refused. |

**Leave runtime roots out of `--map`.** In a group snapshot they also have `external: true`.
Crafleet matches each `result.active.group.members[].runtimeRootId` to the member's own `runtime/` directory.
Mapping one of these IDs explicitly fails with `RESTORE_MAPPING`.

For a `directory` root such as `shared-data/**`, map to a directory like `/srv/survival/shared-data`.
For a `file` root, map to the full filename, such as `/srv/survival/shared-data/scores.dat`.

Review every `replace` and `remove` entry. Add `--json` if the preview is truncated.
Under restored roots, Crafleet can remove a file that the current backup plan selects if the snapshot lacks it.
If `RESTORE_UNPROTECTED_TARGET` blocks the operation, include the affected data file in the pre-restore backup before replacing it.
The final command checks exact JAR availability and live database clients before shutdown.

Stop unmanaged writers to the target files and databases. Repeat the reviewed command without `--dry-run` and confirm.
Crafleet stops the selected writers, takes a pre-restore snapshot, restores data and the recorded active artifacts, and leaves Java stopped.
Missing or corrupt embedded JARs block restoration. Pending or newer JARs cannot replace them.

Record the **pre-restore snapshot** ID. Check `crafleet status`, `crafleet deploy plan` and the restored world and databases.
Run `crafleet start --active` to launch the restored installation. Check the logs and confirm that plugins can read player data before allowing players back.
The YAML and shared lock stay unchanged, so `install` can prepare the declared versions again.

## Interrupted operations

Keep partial files, the extraction and journals intact while you [check process state](recovery.md#inspect-without-changing-files).
The project's restore journal is `.crafleet/restore.json`. Group restores also use `.crafleet/group-restore.json` at the workspace root.
For [stale locks](recovery.md#when-a-lock-remains), preview cleanup and recovery together.

| Interruption | What to do |
| --- | --- |
| Failed extraction | Leave any `.crafleet-restore-incomplete.json` marker in place. Investigate the error and extract again into a fresh empty directory. |
| File replacement or SQLite restore | Keep writers stopped. Check `recover --dry-run` for the whole group before [ordinary recovery](recovery.md#preview-ordinary-recovery). Investigate changed targets or SQLite sidecars first. |
| MySQL or MariaDB import may have begun (`RESTORE_DATABASE_RECOVERY`) | Keep writers stopped. Use the journal's pre-restore `backupId` for manual database recovery. Crafleet will not replay a possibly partial import. |
| PostgreSQL replacement | [Resume the verified stage](postgresql-backup.md#interrupted-recovery). Leave the retained database disabled. |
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
