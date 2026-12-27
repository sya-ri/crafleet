# Recover an interrupted operation

`BUSY` can mean another command is still running. `RECOVERY_REQUIRED` means Crafleet found an unfinished operation.
Keep the journals, locks and partially written files intact. If the project belongs to a [recovery group](workspaces.md#shared-recovery-groups), identify every member.

## Inspect without changing files

Run these commands in the affected project or at its workspace root.

```sh
crafleet status
crafleet doctor --json
```

If the lock owner is still working, wait for it to finish.
If `status` shows `unknown`, establish which process owns the server before attempting recovery.
Investigate any changes made outside Crafleet. The `deployment.recovery` diagnostic in `doctor` covers both project and workspace journals.

## Choose the procedure

| What was interrupted? | Next step |
| --- | --- |
| An install, declaration change or deployment with Java stopped | [Preview ordinary recovery](#preview-ordinary-recovery). |
| An operation whose owner exited and left a lock | [Check the lock and preview recovery together](#when-a-lock-remains). |
| Import of an existing server | Preserve the incomplete destination and [retry in a fresh directory](operations.md#import-a-stopped-server). |
| File capture or creation of local defaults | [Recover the file transaction](files.md#recovery) before retrying. |
| Migration from `config/` | [Resume or reverse the migration](files.md#recovery) with `files migrate`. |
| A standalone live settings deployment | Before stopping Java, [decide whether to keep the current files](operations.md#recover-a-live-settings-deployment). |
| A live settings deployment across a group | Stop the group and [preview recovery for all members](#preview-ordinary-recovery). The standalone keep-runtime option does not apply. |
| A snapshot operation | [Inspect the backup journal](backups.md#interrupted-operations) and keep writers stopped during restore. |
| MySQL or MariaDB restore | Use the journal's pre-restore `backupId` for [manual recovery](backups.md#interrupted-operations). |
| PostgreSQL restore | [Resume the verified stage](postgresql-backup.md#interrupted-recovery). Do not rename or delete databases by hand. |

If Java has already run with the new data, a plugin may have migrated the world or database.
To roll back, [restore the world, databases and JARs together](backups.md#restore-a-snapshot).

## Preview ordinary recovery

Verify that Java is stopped on all affected servers. For a standalone project, preview recovery in its directory.

```sh
crafleet recover --dry-run --json
```

For a group such as `alpha` and `beta`, select every member at the workspace root.

```sh
crafleet --filter alpha --filter beta recover --dry-run --json
```

A partial selection fails with `BACKUP_GROUP_PARTIAL`. Read the group row in `result` as well as the individual project rows.

- For a file capture, check the project's `files.recovered` and `files.action`. The text summary can miss a pending capture.
- If `restore: true`, check the [restore journal](backups.md#interrupted-operations) for the affected data and the last recorded step.

Resolve any conflicts first. To apply the previewed recovery, repeat the command with the same selection and omit `--dry-run`.

### When a lock remains

Stop the managed server and verify that the recorded lock owner has exited.
Run `crafleet recover --unlock --dry-run --json` with the same group filters if applicable.
This checks ownership and previews the recovery that would follow. It lists no lock counts, so a stale lock can still exist when the preview shows no work.

Without `--dry-run`, `--unlock` clears eligible locks, updates stale runner records and **continues with ordinary recovery**.
Use it only if you intend both steps. It never terminates Java and cannot be combined with `--keep-runtime`.
If you see `LOCK_OWNER` or `UNKNOWN_PROCESS`, investigate the recorded owner and any surviving Java process. Leave the locks in place.

## Verify the outcome

Run `crafleet validate`, `crafleet status` and `crafleet deploy plan` for the affected projects.
Compare the active and pending IDs with the installations you expect. The `deployment.recovery` failure should be gone from `crafleet doctor --json`.
Review `crafleet files diff` in each project before preparing another deployment.
A completed restore leaves Java stopped. Verify the restored data before deciding to [start the restored installation](backups.md#restore-a-snapshot).
