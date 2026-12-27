# Recover an interrupted operation

Keep journals, locks and partially written files intact. If the project belongs to a [recovery group](workspaces.md#shared-recovery-groups), identify every member.
If a restore stopped during replacement, **keep all writers stopped** and preserve the extracted snapshot.

## Inspect without changing files

Run these commands in the affected project or at its workspace root.

```sh
crafleet status
crafleet doctor --json
```

| Signal | What to do first |
| --- | --- |
| `BUSY` | Check whether the command holding the lock is still working. Wait if it is. If the owner has exited, [check the lock](#when-a-lock-remains). |
| `unknown` in `status`, or `UNKNOWN_PROCESS` | Identify the runner and any surviving Java process. Do not start another server or remove ownership records. |
| `RECOVERY_REQUIRED` or a failed `deployment.recovery` check | Identify the unfinished operation below. The diagnostic covers both project and workspace journals. |

Check for edits made outside Crafleet before resuming. If Java has already run with new data, a plugin may have migrated the world or database.
To roll back that change, [restore the world, databases and JARs together](backups.md#restore-a-snapshot).

## Choose the procedure

Look under `.crafleet/` in the affected project and at the workspace root. The journal filename can help identify which command stopped.
For ordinary recovery, [preview the operation](#preview-ordinary-recovery) before making changes.

| What was interrupted? | Next step |
| --- | --- |
| Installation, declaration changes or creation of local defaults (`manifest-transaction.json`) | Use ordinary recovery to undo the interrupted writes together. |
| Deployment with Java stopped (`deploy.json` or `group-operation.json`) | Use ordinary recovery before preparing another deployment. |
| A standalone live settings deployment | Before stopping Java, [decide whether to keep the current files](operations.md#recover-a-live-settings-deployment). |
| A live settings deployment across a group | Stop the group and use ordinary recovery for all members. The standalone `--keep-runtime` option does not apply. |
| Import of an existing server (`import-incomplete.json`) | Preserve the incomplete destination and [retry in a fresh directory](getting-started.md#import-a-stopped-server). |
| File capture (`files-capture.json`) | Check the file action in the ordinary recovery preview. |
| Migration from `config/` (`files-migration.json`) | [Resume or reverse the migration](files.md#recovery) with `files migrate`. Ordinary recovery does not finish a migration. |
| Snapshot creation | [Check whether the snapshot was saved](backups.md#create-a-cold-backup) before retrying. |
| Snapshot extraction, file replacement or SQLite restore | [Check the restore marker or journal](backups.md#interrupted-operations). Extraction and application have different recovery procedures. |
| MySQL or MariaDB import with `RESTORE_DATABASE_RECOVERY` | Use the journal's pre-restore `backupId` for [manual recovery](backups.md#interrupted-operations). Crafleet will not replay a potentially partial import. |
| PostgreSQL restore | [Resume the verified stage](postgresql-backup.md#interrupted-recovery). Do not rename or delete databases by hand. |

## Preview ordinary recovery

Verify that Java is stopped on all affected servers. For a standalone project, preview recovery in its directory.

```sh
crafleet recover --dry-run --json
```

For a group such as `alpha` and `beta`, select every member at the workspace root.

```sh
crafleet --filter alpha --filter beta recover --dry-run --json
```

A partial selection fails with `BACKUP_GROUP_PARTIAL`. Read every row in `result`, including the group row. The text summary can miss a pending file capture.

| Preview field | What recovery will do |
| --- | --- |
| `declarations: true` | Undo the recorded manifest transaction, including any affected lockfile, installation state or generated defaults. |
| `files.recovered: true` | Finish or undo the capture according to `files.action` (`finish-capture` or `rollback-capture`). |
| `restore: true` | Resume the original [restore plan](backups.md#interrupted-operations). Check its journal for the affected data and last recorded step. For a group this flag appears on the group row. |
| `recovered: true` without a restore | Resolve the deployment journal. On a standalone server, `applying` reverses incomplete writes and leaves the proposed installation pending. `applied` records the new installation as active. |

For a group deployment with Java stopped, recovery can finish applying the intended installation on members that had not reached it.
For a live settings deployment, an incomplete group operation rolls back on all members. A committed group keeps the new settings.

If the preview reports a conflict, preserve the current files and investigate what changed. If it shows no work but `doctor` still reports an interruption, recheck the journal type and selection.

Once the preview matches the intended operation, run `crafleet recover --json` with the same selection. For the example group, run `crafleet --filter alpha --filter beta recover --json`.

### When a lock remains

Stop the managed server and verify that the recorded lock owner has exited. For a group, stop all members and use the same filters as above.

```sh
crafleet recover --unlock --dry-run --json
```

This checks ownership and previews the recovery that would follow. It lists no lock counts, so a stale lock can still exist when the preview shows no work.

Without `--dry-run`, `--unlock` clears eligible locks, updates stale runner records and **continues with ordinary recovery**.
Use it only if you intend both steps. It never terminates Java and cannot be combined with `--keep-runtime`.
If you see `LOCK_OWNER`, `LOCK_CHANGED` or `UNKNOWN_PROCESS`, investigate the recorded owner and any surviving Java process. Leave the locks in place.

## Verify the outcome

Check the affected projects with the same selection.

```sh
crafleet validate
crafleet doctor --json
crafleet status
crafleet deploy plan
```

The `deployment.recovery` failure should be gone. Compare the active and pending IDs with the installations you expect.
Review `crafleet files diff` in each project before preparing another deployment.

If a pending installation remains, a normal start can apply it. Use `crafleet start --active` only when you have verified the active installation and want to keep pending changes for later.
A completed restore leaves Java stopped. [Verify the restored data](backups.md#preview-and-apply) before starting it.
