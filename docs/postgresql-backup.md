# PostgreSQL backup and recovery

When a plugin stores player data in PostgreSQL, restore its database and world from the same snapshot.
Crafleet restores the archive into a fresh staging database, verifies it and switches names.
The original database remains on disk with connections disabled.

If a restore has already started, keep writers stopped and go to [interrupted recovery](#interrupted-recovery).

## Before you begin

- Use PostgreSQL **17 or 18**. The source archive, target server and official client tools must share one major version. Plan major upgrades separately.
- Install `pg_dump`, `pg_restore` and `psql` on the Crafleet host. Check each with `--version`. The optional `command`, `restoreCommand` and `queryCommand` settings select these executables respectively.
- [Register a backup repository](backups.md#register-a-repository). Allow room for the archive, a pre-restore snapshot and two databases on the PostgreSQL host during replacement.
- [Group the servers](backups.md#back-up-a-group) if several write to the same database. Identify external writers, connection pools and other sessions that must be drained for the switch.

You supply PostgreSQL, the roles and the extensions. Crafleet does not require Docker or grant administrative privileges.

## Configuration

In this example, `application` is Crafleet's database ID and `game_data` is the name in PostgreSQL.
The backup and recovery accounts are separate. Add the `databases` entry to `backup` in `crafleet.yaml`, keeping your project's file selection.

```yaml
backup:
    repository: main
    files:
        - runtime/**
        - "!**/*.[jJ][aA][rR]"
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

Use a TCP hostname or IPv4/IPv6 address. Connection strings and socket paths are unsupported.
Outside loopback, set `sslCa` to a regular CA certificate file. With `sslCa`, the client uses `verify-full` TLS and checks the hostname.

Supply passwords by reference to an environment variable or private file.
Crafleet clears ambient `PG*` settings, removes its temporary password file after each call and withholds credentials and raw client output from errors.
Without the `restore` block, it reuses the backup account and connects to `postgres` for maintenance.

### Database privileges

| Account or resource | Requirements |
| --- | --- |
| Backup account | Connect to the target and read every object included in the dump. Keep this account available for the pre-restore backup too. |
| Recovery account | Connect to the maintenance database. Have `CREATEDB`, `CREATE` on the target tablespace (including `pg_default`) and permission to `SET ROLE` to the target owner, or superuser privileges. |
| Restored objects | Required roles, tablespaces and extension software must exist. The recovery account must be able to restore ownership, grants, extensions and database/role defaults. |
| Current target | An existing ordinary database that permits connections and differs from the maintenance and template databases. Security labels require a separate recovery strategy. |

The replacement inherits the target's owner, locale, encoding, tablespace, connection limit, comment and database/role settings.
It also keeps effective `CONNECT`, `CREATE` and `TEMPORARY` grants with their grantors.
The dump supplies object owners, permissions and data. Extra tables created since the snapshot disappear from the replacement.

## Backup and replacement

### Save the world and database

Run the examples in a standalone project. For a group, use [the same complete selection](backups.md#back-up-a-group) for each command at the workspace root.

```sh
crafleet backup plan
crafleet backup check --repository-only
```

Check for `application` under **Databases** and the expected world paths under **Selected files after exclusions**.
The repository check verifies storage access. PostgreSQL authentication, server and client versions are checked during the operation.
Stop unmanaged writers before starting the cold backup.

```sh
crafleet backup create
crafleet backup list --latest 10
```

Creation stores a custom archive, reads every archive data block with `pg_restore` and records its hash and source major alongside the world and active installation.
Record the snapshot ID and verify the expected servers resumed.

### Preview the replacement

Replace `SNAPSHOT_ID` with the chosen snapshot's ID from the list.
Use a separate empty directory and keep the extraction private.
This example assumes a single database and no external data roots.

```sh
crafleet backup restore SNAPSHOT_ID --to /restore/game
crafleet backup apply /restore/game --database application --dry-run
```

`--database application` selects the configured database ID. The target name in PostgreSQL is `game_data`.
Include [all database IDs and external mappings](backups.md#preview-and-apply) in the preview and the actual application.
Review all file changes, including deletions. Use `--json` if the listing is truncated.
The preview does not test live database access or guarantee JAR availability.

Stop unmanaged writers and drain sessions before confirming the next command. It replaces operating data, clears pending installations and leaves Java stopped.

```sh
crafleet backup apply /restore/game --database application
```

### Replacement sequence

Crafleet checks the extraction, exact artifacts and client prerequisites, stops the selected servers and takes a pre-restore snapshot.
The following phases are recorded in the restore journal.

| Phase | What happens |
| --- | --- |
| `planned` | Record the target's name, PostgreSQL object identifier (OID), properties and archive identity. Reserve unique staging and retained names in the journal. |
| `created`, `restoring` | Identify the new `crafleet_restore_<operation>` database and load the archive with `--exit-on-error` and `--single-transaction`. Even a `pg_restore` warning with exit code zero fails verification. |
| `ready` | Staging connections are blocked, outstanding sessions have cleared and database properties match. Crafleet applies the world and active artifacts while Java stays stopped. |
| `blocked` | Block new connections to both databases and check for remaining sessions and prepared transactions. |
| `switched` | In one transaction, rename the original to `crafleet_retained_<operation>` and the staging database to `game_data`. |
| `complete` | Commit active filesystem state and restore the replacement's connection policy. Keep the original connection-disabled. |

Record the pre-restore snapshot ID. Crafleet retains the completed PostgreSQL restore journal in `.crafleet/restore-completed/<installation-id>.json`.
Check that `crafleet status` shows Java stopped and that the world and database match the chosen snapshot.
Launch with `crafleet start --active` and confirm the plugin can read player data before admitting players.
The original database occupies space until an operator chooses to remove it. Crafleet schedules neither cleanup nor recurring backups.

## Interrupted recovery

Keep **all writers stopped**. Preserve the extraction, journal, original and staging databases.
Check `crafleet status` and `crafleet doctor --json`. Use the journal phase and error code to decide what to resolve before continuing.

| Signal | Action |
| --- | --- |
| Missing role, extension or grant | Restore the prerequisite. An interrupted archive load can repeat only in the identified staging database. |
| `DATABASE_CONNECTIONS` | Ask connection owners to drain sessions and resolve prepared transactions. New connections may be blocked. Crafleet never kills sessions. |
| Lost response during the rename | Let recovery compare the recorded OIDs and names. If the switch already committed, recovery can finish without reloading the archive. |
| `DATABASE_IDENTITY`, changed grants or mismatched extraction | Investigate the discrepancy first. A staging database created before its identifying comment was recorded cannot be reused or removed automatically. |

Never rename databases or discard journals to clear an error.
Run [`crafleet recover --dry-run --json`](recovery.md#preview-ordinary-recovery) with every member selected.
The preview reports `restore: true` for an interrupted restore.
Check the phase, names and database OIDs in the restore journal against PostgreSQL before repeating the command without `--dry-run`.
The preview does not include those details.

If the new Java process has already run, use the recorded pre-restore snapshot to recover the database, world and active artifacts together.
Re-enabling the retained database alone can put player data and the world out of sync.
