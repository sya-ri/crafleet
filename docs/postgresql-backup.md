# PostgreSQL backup and recovery

If a restore stopped partway through, **keep all writers stopped** and follow [interrupted recovery](#interrupted-recovery).

Use one snapshot for the world and its PostgreSQL player data.
During a restore, Crafleet loads the archive into a new database, verifies it and swaps the database names.
The original stays on disk with connections disabled.

## Before you begin

Use PostgreSQL **17 or 18**. Check the server with `SHOW server_version;` in a SQL session, then check the official tools on the Crafleet host.
All three tools must match the server's major version, even for backups.

```sh
pg_dump --version
pg_restore --version
psql --version
```

If you configure `command`, `restoreCommand` or `queryCommand`, check those executables in place of `pg_dump`, `pg_restore` or `psql`, respectively.
Restore archives only to the same major version. Plan major upgrades separately.

- [Register a backup repository](backups.md#register-a-repository) with room for a pre-restore snapshot. Allow space for the archive on the Crafleet host and both databases on the PostgreSQL host.
- [Group the servers](backups.md#back-up-a-group) if several write to the same database. Identify external writers, connection pools and other sessions that must stop for the switch.
- Check the [database roles and privileges](#database-privileges) and install required extensions on the PostgreSQL host. Docker is optional.

## Configuration

In `crafleet.yaml`, add `databases` under your existing `backup` key. If you already have a list, append the new entry.
Here, `application` is the ID you pass to Crafleet and `game_data` is the PostgreSQL database that will be replaced.

```yaml
databases:
    - id: application
      kind: postgres
      host: 127.0.0.1
      port: 5432
      database: game_data
      user: snapshot_reader
      password:
          env: GAME_BACKUP_PASSWORD
      restore:
          user: recovery_operator
          password:
              file: /private/game-recovery-password
          maintenanceDatabase: postgres
```

Set `host` to a TCP hostname or IPv4/IPv6 address. Connection strings and socket paths are unsupported.
For hosts other than `localhost`, `127.0.0.1` and `::1`, set `sslCa` to a regular CA certificate file. This enables `verify-full` TLS, including hostname verification.
On those three local addresses, omitting `sslCa` disables TLS.

Supply each password through an environment variable or private file. In this example, make `GAME_BACKUP_PASSWORD` available to Crafleet and keep `/private/game-recovery-password` readable by the account running the CLI.
Without a `restore` block, Crafleet reuses the backup account and connects to `postgres` for maintenance.
The clients ignore inherited `PG*` variables. Crafleet removes its temporary password file after each call and omits credentials and raw client output from errors.

### Database privileges

| Account or resource | Requirements |
| --- | --- |
| Backup account | Connect to the target and read every object included in the dump. Keep this account available for the pre-restore backup too. |
| Recovery account | Connect to the maintenance database. A non-superuser needs `CREATEDB`, `CREATE` on the target tablespace (including `pg_default`) and permission to `SET ROLE` to the target owner. Crafleet never grants these privileges. |
| Restored objects | Required roles, tablespaces and extension software must exist. The recovery account must be able to restore ownership, grants, extensions and database/role defaults. |
| Current target | An existing ordinary database that permits connections and differs from the maintenance and template databases. Security labels require a separate recovery strategy. |

The current target supplies the database owner, locale, encoding, tablespace, connection limit, comment and database/role settings.
The replacement also keeps effective `CONNECT`, `CREATE` and `TEMPORARY` grants and their grantors.
Object ownership, permissions and data come from the dump. Tables added since the snapshot will be absent from the replacement.

## Backup and replacement

### Save the world and database

Run the examples in a standalone project. For a group, use [the same complete selection](backups.md#back-up-a-group) for each command at the workspace root.

```sh
crafleet backup plan
crafleet backup check --repository-only
```

Check for `application` under **Databases** and the expected world paths under **Selected files after exclusions**.
The repository check verifies storage access and identity. During `backup create`, Crafleet checks PostgreSQL authentication and server and client versions before stopping Java.
Stop unmanaged writers before starting the cold backup.

```sh
crafleet backup create
crafleet status
crafleet backup list --latest 10
```

Crafleet runs `pg_dump` in custom format and reads every archive data block with `pg_restore`.
The snapshot stores the archive, its hash and the PostgreSQL major version alongside the world and active installation.
Save the snapshot ID and check that the servers that were running have resumed.

### Preview the replacement

Replace `SNAPSHOT_ID` with an ID from `crafleet backup list`.
Choose a private, empty directory outside the project, Crafleet home and repositories.

```sh
crafleet backup show SNAPSHOT_ID --json
crafleet backup restore SNAPSHOT_ID --to /restore/game --dry-run
```

In the output of `backup show`, check `result.databases` for the ID `application`, kind `postgres` and the expected `postgresMajor`.
If the version matches and you have enough space, extract the snapshot and preview the changes. The example assumes one database and no additional data roots.

```sh
crafleet backup restore SNAPSHOT_ID --to /restore/game
crafleet backup apply /restore/game --database application --dry-run
```

Check the host and database for `application` in the current `crafleet.yaml`. Crafleet restores to that target.
Include [all database IDs and additional root mappings](backups.md#preview-and-apply) in both the preview and the final command.
Review the proposed file changes, especially deletions. Add `--json` if the listing is truncated.
The preview cannot confirm live database access or the availability of JARs missing from the snapshot.

Stop unmanaged writers and drain sessions before confirming the next command. **It replaces data, clears pending installations and leaves Java stopped.**

```sh
crafleet backup apply /restore/game --database application
```

### Replacement sequence

Crafleet checks the extraction, exact artifacts and client prerequisites, stops the selected servers and takes a pre-restore snapshot.
During the switch, the project's `.crafleet/restore.json` records progress under `postgres.application.phase` for this example.

| Phase | What happens |
| --- | --- |
| `planned` | The journal identifies the target by name and PostgreSQL object identifier (OID). It also records the target properties, archive identity and proposed names for the staging and retained databases. |
| `created`, `restoring` | Crafleet records the OID of `crafleet_restore_<operation>` and loads the archive with `--exit-on-error` and `--single-transaction`. A `pg_restore` warning fails verification even with exit code zero. |
| `ready` | The staging database blocks new connections, has no open sessions and matches the target properties. Crafleet restores the world and active artifacts while Java stays stopped. |
| `blocked` | Crafleet blocks new connections to both databases and checks for open sessions and prepared transactions. |
| `switched` | One transaction has renamed the original to `crafleet_retained_<operation>` and the staging database to `game_data`. |
| `complete` | The active installation is recorded on disk. The replacement accepts connections again and the original remains disabled. |

Record the pre-restore snapshot ID. Crafleet retains the completed PostgreSQL restore journal in `.crafleet/restore-completed/<installation-id>.json`.
Check that `crafleet status` shows Java stopped and `crafleet deploy plan` shows no pending installation.
Verify that `game_data` accepts connections and that its player records and the world match the chosen snapshot.
Launch with `crafleet start --active` and confirm the plugin can read player data before admitting players.
Allow for the retained database in your storage budget. Cleanup and recurring backups require separate scheduling.

## Interrupted recovery

Keep **all writers stopped**. Preserve the extraction, journal, original and staging databases.
Check `crafleet status` and `crafleet doctor --json`. For a group, preserve the workspace's `.crafleet/group-restore.json` too.
The database can reach `complete` while other members still have files to restore.

If there is no project or group restore journal, check the [interruption and cleanup messages](backups.md#interrupted-operations).
Otherwise, look for `postgres.application` in the project's `.crafleet/restore.json` (substitute your database ID).
For that entry, note the [journal phase](#replacement-sequence), `originalOid`, `stagingOid` if recorded, and the names in `target`, `staging` and `retained`.

Connect to the maintenance database (`postgres` in the example). Inspect the names and OIDs without opening a session on the replacement.

```sql
SELECT oid, datname, datallowconn
FROM pg_database
ORDER BY datname;
```

Before the rename, `game_data` should have `originalOid`. After the rename, `game_data` should have `stagingOid` and the retained database should have `originalOid` with `datallowconn` false.
The transaction can commit before Crafleet records `switched`.

| Signal | Action |
| --- | --- |
| `DATABASE_CLIENT` or `DATABASE_VERSION` | Compare the archive's `postgresMajor` with the [server and client versions](#before-you-begin). Correct the mismatch before retrying. |
| `DATABASE_PERMISSIONS`, missing role, extension or grant | Restore the [prerequisite](#database-privileges). An interrupted archive load can repeat only in the identified staging database. |
| `DATABASE_CONNECTIONS` | Ask connection owners to drain sessions and resolve prepared transactions. New connections may be blocked. Crafleet never kills sessions. |
| Lost response during the rename | Let recovery compare the recorded OIDs and names. If the switch already committed, recovery can finish without reloading the archive. |
| `DATABASE_IDENTITY`, changed grants or mismatched extraction | Investigate the discrepancy first. A staging database created before its identifying comment was recorded cannot be reused or removed automatically. |

Never rename databases or discard journals to clear an error. Once you have accounted for any rename and resolved the cause, [preview recovery](recovery.md#preview-ordinary-recovery) with every member selected.

```sh
crafleet recover --dry-run --json
```

Look for `restore: true` on the project or group row. The preview omits the phase and OIDs.
If it matches the interrupted operation, run `crafleet recover --json` with the same selection. Repeat the [post-restore checks](#replacement-sequence) before starting Java.

If the new Java process has already run, use the recorded pre-restore snapshot to recover the database, world and active artifacts together.
Re-enabling the retained database alone can put player data and the world out of sync.
