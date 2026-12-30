# Safety and recovery

## Consent

A direct request authorizes the specified operation.
Ask again only if the consequences fall outside the request.

Fresh Paper consent requires explicit agreement in the terminal or authorization to use `--yes` after reading the Minecraft EULA.
On `init`, `start`, `run` and `restart`, the flag can record that agreement.
Never use it just to dismiss an unfamiliar prompt.
If consent is uncertain or declined, leave the receipt alone and do not retry with `--yes`.

CI, JSON and noninteractive runs fail if fresh consent is required and missing.
Dry runs, `install` and `deploy apply` cannot record consent.
Velocity has no EULA prompt.

## Deployment and downtime

Verify the selected projects, active and pending installations, process identity and access to the configured backup repository.
For an ordinary restart with a pending update, Crafleet checks prerequisites before requesting a graceful stop.
After Java exits, it rechecks the files, takes a cold backup when configured and deploys the new installation.
It then starts Java and waits for readiness.

Without `backup.repository`, startup and deployment skip automatic backups without another prompt.
In a recovery group, all members must either omit the repository or use the same alias.
An unavailable configured repository or failed backup blocks deployment.
Explicit snapshots and `backup apply` still require a repository.

Never replace running JARs or force-kill after a timeout.
If the process identity is ambiguous, keep its state `unknown`. A PID alone is insufficient.
Supervision shares the operation lock and respects stopped intent.
Use `stop` to keep the server down. Shutting down the supervisor preserves intent.
Leave the intent file under Crafleet's control.

A deployment failure after Java stops can leave the server offline.
Once the new server has run, reverting the JAR alone can break migrated data.
Recover the matching files and database together from a snapshot.

Live `deploy apply --force` requires an active installation with unchanged JARs and launch settings.
Only YAML, JSON, TOML and properties files can change or be deleted.
Check for plugin save data in those files before proceeding.

This path skips the cold backup even if one is configured.
It saves tokenized copies of the previous settings in the private `.crafleet/live-deploy/` directory.
Java and runtime intent stay unchanged on success and failure.
Report the archive path and explain that the running process may still use the old settings.
Recommend a restart for Paper. Suggest a reload only for components that explicitly support it.
Never send a generic reload automatically.

### Standalone live recovery

Check the installed `recover --help --json` before proposing `--keep-runtime`.
The option and automatic rollback require Crafleet 0.5.10 or later.

`LIVE_DEPLOY_ROLLED_BACK` means automatic rollback completed.
If a standalone live deployment still needs recovery, decide which files to keep.

- To keep the current settings, review or manually apply them first. Preview with `recover --keep-runtime --dry-run`. The confirmed operation archives the interrupted journal and drops its uncommitted pending entry while preserving the current files. Review `files diff` afterward.
- To roll back the interruption, shut down and use ordinary `recover`.

Recovery groups still require group recovery.

## Files and repositories

Review runtime differences before preparing deployment. Register secrets other than the automatic Paper management-server credential before capture and keep values out of pending metadata, logs, diffs, Git, and answers. Binary data is not redacted. Select intended files instead of broadly tracking plugin directories.

Keep the registered repository path/identity. An absent NAS mount does not authorize creating a repository at the empty mount point or redirecting backups. Verify repository/tool availability before downtime. Preserve old custom JARs when not embedded by `backup.artifacts`; never substitute newer bytes for missing snapshot artifacts.

Restore extracts into a separate empty directory. Before apply, verify the snapshot, project/group identity, mapped roots, selected database IDs, and destinations. Apply makes a pre-restore snapshot, restores active state, clears pending, retains desired declarations/lock, and leaves Java stopped. Use `start --active` only within authorized restart scope.

Pruning previews until `--apply`. A space inspection request does not authorize deletion.

## Databases

Stop all managed group members and external writers. Crafleet cannot guarantee consistency for writers outside its control.

A failed MySQL/MariaDB restore is not automatically replayed or rolled back. Use the pre-restore `backupId` in the journal for deliberate recovery.

PostgreSQL supports same-major restores on 17 and 18 with matching official clients.
Outside loopback, use verified TLS with `sslCa`.
Check the [PostgreSQL prerequisites](https://github.com/sya-ri/crafleet/blob/master/docs/postgresql-backup.md) before taking the group offline.

- The target database must exist and differ from the maintenance and template databases. Security-labeled databases are unsupported.
- The restore account needs maintenance access, `CREATEDB`, `CREATE` on the target tablespace and permission to restore owners, grants, settings and extensions.
- Required roles, privileges and extension software must already be in place. Crafleet grants no additional privileges.

Crafleet restores into a staging database and verifies names, OIDs, properties and archive identity before replacing worlds.
After switching, it keeps the original database under a different name with connections disabled.
Re-enabling that database alone leaves the world changes in place.

External sessions and prepared transactions block progress.
Never force a disconnect or drop a retained database to clear an error.
After a lost rename acknowledgement, let Crafleet reconcile the OIDs before attempting another restore.

## Interrupted operations

For `RECOVERY_REQUIRED` or `BUSY`, inspect `status` and `doctor --json`. Wait for active owners to finish.
For a settings-only interruption, check [standalone live recovery](#standalone-live-recovery) before stopping Java or discarding pending changes.

For ordinary recovery, verify Java is stopped before `recover --dry-run`. Select all members of a group from the workspace root for preview and execution.
`recover --unlock` cleans up eligible stale locks and continues with ordinary recovery. Stop the managed server, verify that owners have exited and run `recover --unlock --dry-run`. This checks ownership and previews ordinary recovery without listing the locks. Never combine it with `--keep-runtime`.
Execute only the authorized recovery, then recheck validation, status and relevant application health.
For a restore, follow the [database-specific rules](#databases).

For an interrupted capture, inspect `result[].files.recovered` and `files.action` in `recover --dry-run --json`. Text output alone can miss a pending capture. A restore preview only flags the restore. Check its journal for the phase and recorded identities. Migration interruption uses `files migrate --from config` to resume or `--rollback` to reverse. Do not delete journals, locks, or partially applied files. Changed identities or unexplained external edits require investigation before proceeding.

Report created snapshot IDs and any server left stopped, unknown, or needing recovery. A submitted command, queued plan, or spawned process is not proof of completion.
