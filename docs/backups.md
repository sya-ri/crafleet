# Backups and recovery

Backups use encrypted restic repositories on a local disk or mounted NAS. Automatic restic setup supports Linux x64/arm64, macOS x64/arm64, and Windows x64. Other architectures can preview `backup plan`, but cannot perform restic-backed operations.

[Set up storage](#register-a-repository) · [Choose what to save](#select-data-and-artifacts) · [Create a snapshot](#create-a-cold-backup) · [Restore](#restore-a-snapshot) · [Recover](#interrupted-operations) · [Prune](#pruning)

## Decide when backups are required

Backup setup is optional for `start`, `run`, `restart`, and `deploy apply`. If `backup.repository` is omitted, these operations skip automatic backups and do not prepare or download restic, even when `backup.files` or `backup.databases` is declared. `doctor` reports the repository check as `skip`. No extra flag or confirmation is needed.

A configured repository or backup failure still blocks the update: a failure before shutdown leaves the server running, and a failure after shutdown leaves it stopped without applying pending. Explicit snapshot operations and `backup apply` require a repository; `backup plan` works without one. Recovery groups must either omit the repository on every member or configure the same alias on every member.

The explicit [running settings deployment](operations.md#running-settings-deployment) path (`deploy apply --force` while running) skips the cold backup and keeps changed-setting preimages only. It does not create a world/database snapshot or stop Java. All ordinary stopped deployment and backup commands retain their existing backup checks.

## Register a repository

Choose an absolute path outside runtime and staging, with an existing parent. Set the password securely in the environment or use `--password-file` with a private file. The reference must remain available in later sessions.

```sh
crafleet backup setup main --path /mnt/backups/survival --password-env CRAFLEET_BACKUP_PASSWORD --init
crafleet backup check --repository-only
```

Replace the path for your host, for example `C:\Backups\survival`. `--init` creates a repository in an empty or absent destination; omit it for an existing repository. Crafleet verifies the registered path, repository ID, and restic before shutdown. A missing mount does not trigger a replacement repository.

The repository-only check verifies access, decryption and the registered repository ID before maintenance.
It reads the repository configuration without loading history or checking snapshot integrity.

## Select data and artifacts

`backup.files` uses project-relative ordered globs: normal rules include, `!` excludes, and the last match wins. Re-include with a later normal rule; `.gitignore` and `!!` do not apply. Defaults include runtime/shared data and exclude JARs, logs, crash reports, libraries, and caches. Symlink targets are not followed; include external roots explicitly.

| `backup.artifacts` | JARs embedded in the snapshot |
| --- | --- |
| `none` (default) | None; restore requires the exact source or cache. |
| `local` | Active `file:` artifacts. |
| `all` | Active server and plugin artifacts. |

```yaml
backup:
    repository: main
    artifacts: all
    files:
        - runtime/**
        - "!**/*.[jJ][aA][rR]"
```

Embedding is independent of file exclusions, deduplicates SHA-256-identical JARs, and excludes pending and unmanaged JARs. Group members must use the same policy. `all` permits exact-artifact restore without original JARs, artifact cache entries, or provider access; repository, restic, Java, and secret requirements still apply. Keep old custom JARs retrievable when they are not embedded.

Snapshot format 2 adds embedded JARs. Format 3 also embeds the binary objects required by active managed files, independently of `backup.artifacts`. This CLI reads formats 1–3; older CLIs may reject newer formats. Restore verifies hashes and sizes before populating the relevant stores.

### Databases

Declare SQLite with `id`, `kind: sqlite`, and a project-relative `path` under `backup.databases`. MySQL/MariaDB require connection settings, a secret password reference, and matching dump/client commands; only InnoDB is supported. Non-loopback connections require `sslCa`. PostgreSQL 17/18 has a separate [configuration and recovery guide](postgresql-backup.md).

All managed writers to shared data must belong to the selected [backup group](operations.md#workspaces), and unmanaged writers must already be stopped.

## Create a cold backup

Run `crafleet backup plan` and review the selected paths, databases and staging estimate.
Make sure all writers are accounted for before the maintenance window.

```sh
crafleet backup create
crafleet backup list --latest 10
```

Creation stops managed writers and resumes only previously running servers with the same active installation.
Use `--leave-stopped` to prevent resume.
A failure before shutdown leaves the server running. A failure after shutdown leaves it stopped.

### Inspect snapshots

Use `backup list` for the complete history or `backup list --latest <count>` for the newest snapshots.
Both commands read history in small batches and keep only listing fields in memory.
JSON listings include the ID, timestamp, tags and hostname when available.
Add `--include-paths` to retrieve recorded source paths for the selected snapshots, subject to the command output limit.
New snapshots record the verified staging directories as sources instead of one path per file.
This reduces listing metadata without changing the snapshot contents or rewriting older metadata.

Use `crafleet backup check --read-data` for a data check.
On a latency-sensitive host, consider an OS resource group with dedicated memory limits for restic maintenance.

## Restore a snapshot

Choose an exact ID from `backup list` and inspect it with `backup show <id>`.
IDs contain 8–64 lowercase hexadecimal characters.
Extract into a separate empty directory, then preview the replacement.

```sh
crafleet backup restore <snapshot-id> --to /restore/survival
crafleet backup apply /restore/survival --dry-run
```

Check the recovery group, target paths and database IDs.
Add `--map root-id=absolute-path` for external roots and `--database id` for databases to both the preview and the actual apply command.
The example below assumes neither is required.

**Applying a snapshot replaces operating data and clears pending changes.**
Run it only after reviewing the preview.

```sh
crafleet backup apply /restore/survival
```

Apply verifies the extraction and targets, stops the recovery group, takes a pre-restore snapshot, restores operating data and the recorded active installation, clears pending, and leaves Java stopped. Declarations and the shared lock remain unchanged. Inspect the result, then use `start --active` to start the restored installation; `install` may prepare the still-declared desired state again.

Missing or corrupt embedded artifacts fail verification; pending or newer bytes are never substituted. After Java has run, recover coupled files and databases from a snapshot rather than reverting only a JAR.

## Interrupted operations

Start with the [read-only recovery checks](recovery.md#inspect-without-changing-files).
Review the process state and proposed recovery for the entire group before running `crafleet recover`.
If [a lock remains](recovery.md#when-a-lock-remains), preview both lock cleanup and recovery before proceeding.
Keep journals and partially applied files intact.

A failed MySQL/MariaDB restore requires manual database recovery from the pre-restore `backupId` in the journal; Crafleet does not replay it automatically. PostgreSQL resumes verified stages and retains the replaced database under a connection-disabled name. See its [interruption procedure](postgresql-backup.md#interrupted-recovery).

For interrupted file capture or migration, follow the [file recovery procedure](files.md#recovery).

## Pruning

`backup prune` and `cache prune` preview deletions; `--apply` performs them. Retention supports `keepLast`, `keepDaily`, `keepWeekly`, and `keepMonthly`, each at least one. Cache pruning protects registered locks, active/pending installations, and operations in progress. The default JAR cache is `~/.crafleet/cache/artifacts/sha256/`; `CRAFLEET_HOME` changes the shared home.

## Runtime limits

Use `crafleet settings show` to check the active limits for a backup command.
The [settings catalog](settings.md#catalog) lists the file, byte and timeout limits and which accept `-1`.
If a limit blocks journal recovery, raise the indicated setting before retrying and leave the journal intact.
