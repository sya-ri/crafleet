# Recover an interrupted operation

Start with the project that reported `RECOVERY_REQUIRED` or `BUSY`.
Keep its journal, locks and partially written files intact.
For a [recovery group](workspaces.md#shared-recovery-groups), identify every member before changing anything.

## Inspect without changing files

Run these commands in the affected project or at its workspace root.

```sh
crafleet status
crafleet doctor --json
```

Read the error code and check which processes are still running.
A busy operation may still be working. Wait for it to finish.
If process ownership is unknown or files have changed outside Crafleet, investigate before continuing.

## Choose the procedure

| What was interrupted? | Next step |
| --- | --- |
| An install, declaration change or stopped deployment | [Preview ordinary recovery](#preview-ordinary-recovery). |
| An operation whose owner exited and left a lock | [Check the lock and preview recovery together](#when-a-lock-remains). |
| File capture or creation of local defaults | [Recover the file transaction](files.md#recovery) before retrying. |
| Migration from `config/` | [Resume or reverse the migration](files.md#recovery) with `files migrate`. |
| A standalone live settings deployment | [Choose rollback or keep the reviewed runtime files](operations.md#recover-a-live-settings-deployment) before deciding whether to stop Java. |
| A live settings deployment across a group | Stop the group and [preview recovery for all members](#preview-ordinary-recovery). The standalone keep-runtime option does not apply. |
| A snapshot operation | [Inspect the backup journal](backups.md#interrupted-operations) and keep writers stopped during restore. |
| MySQL or MariaDB restore | Use the journal's pre-restore `backupId` for [manual recovery](backups.md#interrupted-operations). |
| PostgreSQL restore | [Resume the verified stage](postgresql-backup.md#interrupted-recovery). Do not rename or delete databases by hand. |

If the server has already run with the new data, restoring an earlier JAR alone can leave the world and database incompatible.
Use a [snapshot of the full recovery group](backups.md#restore-a-snapshot) for a rollback.

## Preview ordinary recovery

Check that Java is stopped on every affected server before the preview.
For a standalone project, run this in its directory.

```sh
crafleet recover --dry-run --json
```

For a group, run the preview at the workspace root and select every member.
For example, if the group consists of `alpha` and `beta`, run the following command.

```sh
crafleet --filter alpha --filter beta recover --dry-run --json
```

A partial selection fails with `BACKUP_GROUP_PARTIAL`.
Inspect each row in `result`, including the separate group row when present.

- For an interrupted file capture, check the project row's `files.recovered` and `files.action`. The text summary alone can miss a pending capture.
- For a backup restore, `restore: true` flags an interrupted operation. Use the [restore journal](backups.md#interrupted-operations) to establish the stage and identity of the affected data.

If the proposed recovery matches your intent, repeat the same command with the same selection and omit `--dry-run`.
If the preview reports a conflict, resolve it before retrying.

### When a lock remains

Stop any running managed server first. Only use `--unlock` after verifying that the recorded owner has exited.
It can clear stale locks and update stopped runner records, then **continues with ordinary recovery**.
It never terminates Java.
Check ownership and preview subsequent recovery with `crafleet recover --unlock --dry-run --json`, using the same group filters when applicable.
The preview does not list or count locks. An empty recovery plan can still leave a stale lock to clear.
Run the command without `--dry-run` only if you intend both effects.
You cannot combine `--unlock` with `--keep-runtime`.

## Verify the outcome

Repeat `crafleet validate`, `crafleet status` and `crafleet deploy plan` for the affected projects.
Check that recovery is clear, that the expected installation is active and that you understand any pending changes.
Review `crafleet files diff` before staging another deployment.
A completed restore leaves Java stopped. Verify the restored data before deciding to [start the restored installation](backups.md#restore-a-snapshot).
