# Safety and recovery

## Consent

A direct request authorizes the specified operation. Ask only when its consequences are outside the request; existing authorization does not need to be repeated.

Minecraft EULA acceptance is separate. Fresh Paper consent requires the user's explicit agreement in the terminal or authorization to use `--yes` after reading the EULA. That flag on `init`, `start`, `run`, or `restart` can record consent; do not add it as a generic launch confirmation. CI/JSON/noninteractive runs fail without it when fresh consent is needed. Dry runs never record consent; `install` and `deploy apply` cannot accept it. Velocity has no such flow. If declined or uncertain, do not retry with `--yes` or edit the receipt.

## Deployment and downtime

Verify the selected projects, active/pending state, process identity, and configured backup availability. Crafleet's deployment order is preflight → graceful stop → verified exit → file recheck → cold backup when configured → placement → launch → readiness.

If `backup.repository` is omitted, startup and deployment skip the automatic backup without additional confirmation. For a recovery group, every member must omit it or every member must configure the same alias. A configured repository or backup failure still blocks deployment. Explicit snapshot operations and `backup apply` require a repository and retain their backup checks.

Never replace running JARs or force-kill after a timeout. Keep ambiguous process state `unknown`; a PID alone is insufficient. Supervision shares the operation lock and respects stopped intent. Use ordinary Crafleet commands to record that intent, not manual state edits. Supervisor shutdown preserves intent; use `stop` for an intentional persistent stop.

A failed operation after maintenance begins leaves Java stopped. After replacement Java has launched, JAR-only rollback can break migrated data; recover a coupled snapshot instead.

Explicit running `deploy apply --force` uses a separate settings-only path: active must exist, JARs/launch settings must be unchanged, and writes/deletions must be YAML, JSON, TOML or properties. Text may also contain plugin save data. It skips the cold backup even if configured, retains private tokenized setting preimages under `.crafleet/live-deploy/`, and preserves Java and runtime intent on success and failure. Report the archive path and unconfirmed runtime activation; recommend a restart for Paper, or a reload only when the component explicitly supports it. Never send a generic reload automatically.

### Standalone live recovery

Check the installed `recover --help --json` before proposing `--keep-runtime`.
The option and automatic rollback are unavailable in 0.5.9.

`LIVE_DEPLOY_ROLLED_BACK` means automatic rollback completed. For a standalone live deployment that still needs recovery, use `recover --keep-runtime --dry-run` after reviewing or manually applying the settings. The confirmed operation archives the interrupted journal and drops its uncommitted pending entry while preserving the current files. Review `files diff` afterward. To roll back an unresolved interruption, shut down and use ordinary `recover`. Recovery groups still require group recovery.

## Files and repositories

Review runtime differences before preparing deployment. Register secrets other than the automatic Paper management-server credential before capture and keep values out of pending metadata, logs, diffs, Git, and answers. Binary data is not redacted. Select intended files instead of broadly tracking plugin directories.

Keep the registered repository path/identity. An absent NAS mount does not authorize creating a repository at the empty mount point or redirecting backups. Verify repository/tool availability before downtime. Preserve old custom JARs when not embedded by `backup.artifacts`; never substitute newer bytes for missing snapshot artifacts.

Restore extracts into a separate empty directory. Before apply, verify the snapshot, project/group identity, mapped roots, selected database IDs, and destinations. Apply makes a pre-restore snapshot, restores active state, clears pending, retains desired declarations/lock, and leaves Java stopped. Use `start --active` only within authorized restart scope.

Pruning previews until `--apply`. A space inspection request does not authorize deletion.

## Databases

Stop all managed group members and external writers. Crafleet cannot guarantee consistency for writers outside its control.

A failed MySQL/MariaDB restore is not automatically replayed or rolled back. Use the pre-restore `backupId` in the journal for deliberate recovery.

PostgreSQL supports same-major 17/18 restoration with official matching clients and verified TLS (`sslCa`) outside loopback. The target must exist and differ from maintenance/template databases. Restore credentials need maintenance access, `CREATEDB`, target-tablespace `CREATE`, and authority to restore owners/grants/settings/extensions. Required roles and extension software must already exist; Crafleet does not grant privileges. Security-labeled databases are unsupported.

PostgreSQL restores and verifies staging before world replacement. It checks names, OIDs, properties, and archive identity, then retains the original database under a connection-disabled name after switching. External sessions/prepared transactions block progress; never force-disconnect them or drop a retained DB to clear an error. A lost rename acknowledgement is reconciled by OID, not by blindly repeating restore. Re-enabling a retained database alone cannot undo world changes. Full prerequisites: [PostgreSQL guide](https://github.com/sya-ri/crafleet/blob/master/docs/postgresql-backup.md).

## Interrupted operations

For `RECOVERY_REQUIRED` or `BUSY`, inspect `status` and `doctor --json`. Wait for active owners to finish.
For a settings-only interruption, check [standalone live recovery](#standalone-live-recovery) before stopping Java or discarding pending changes.

For ordinary recovery, verify Java is stopped before `recover --dry-run`. Select all members of a group from the workspace root for preview and execution.
`recover --unlock` cleans up eligible stale locks and continues with ordinary recovery. Stop the managed server, verify that owners have exited and run `recover --unlock --dry-run`. This checks ownership and previews ordinary recovery without listing the locks. Never combine it with `--keep-runtime`.
Execute only the authorized recovery, then recheck validation, status and relevant application health.
For a restore, follow the [database-specific rules](#databases).

For an interrupted capture, inspect `result[].files.recovered` and `files.action` in `recover --dry-run --json`. Text output alone can miss a pending capture. A restore preview only flags the restore. Check its journal for the phase and recorded identities. Migration interruption uses `files migrate --from config` to resume or `--rollback` to reverse. Do not delete journals, locks, or partially applied files. Changed identities or unexplained external edits require investigation before proceeding.

Report created snapshot IDs and any server left stopped, unknown, or needing recovery. A submitted command, queued plan, or spawned process is not proof of completion.
