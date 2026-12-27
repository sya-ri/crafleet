# Project files

## Layout and declarations

| Path | Ownership |
| --- | --- |
| `crafleet.yaml` | Reviewed server, plugin, Java, file, secret, and backup declarations. |
| `crafleet-lock.yaml` | Crafleet-resolved versions, locations, sizes, and hashes; commit, but do not edit manually. |
| `files/` | Saved files mirroring runtime-relative paths; review before committing. |
| `runtime/` | Live files and deployed JARs; private. |
| `.crafleet/` | Private installation state, file objects, observations, locks, intent, and journals. |
| `~/.crafleet/` | Shared cache, tools, repository registry, runner, and EULA receipt; override with `CRAFLEET_HOME`. |

Prefer `init` for initial declarations. Project names allow letters, digits, dot, underscore, and dash. Server type is `paper` or `velocity`; version means Minecraft version for Paper and proxy version for Velocity. `java.command` is a PATH executable or absolute path.

Relative source, secret-file, database, and backup paths resolve from `crafleet.yaml` unless the command requires an absolute path. `init` adds runtime/local-state/secret exclusions to `.gitignore` only inside an existing Git worktree; it does not initialize or operate Git.

## Artifact sources

```text
modrinth:<project>@<version>
spigotmc:<resource-id>@<version>
hangar:<project>@<version>
github:<owner>/<repo>@<tag>#<asset-name>
file:../build/MyPlugin.jar
file:../build/MyPlugin-*.jar
```

Omit the provider version to select the latest eligible release.
Treat provider versions as opaque labels. The lock records the exact artifact.
A local glob must match exactly one file. Run `plugins update` to import changed bytes from a local build.

Plugin map keys come from `name` in Bukkit or Paper YAML and `id` in Velocity JSON.
Use `plugins inspect` or `plugins add` to discover them.
Crafleet rejects changed identities, incompatibilities and missing required dependencies without executing JAR code.

Structured sources require `provider` and the fields below.
External providers also accept `version`.

| Provider | Source fields |
| --- | --- |
| Modrinth, Hangar | `project` |
| SpigotMC | `resource` |
| GitHub | `owner`, `repo`, `asset` |
| Local file | `path` |

## Managed files

Check [secret handling](#secrets) before reading or capturing runtime data.
Use the [capture procedure](operations.md#capture-files) to distinguish saving changes from deploying them.

`files/` mirrors paths in `runtime/` and supports text and binary files.
Review what each file contains before committing it. A plugin's YAML may store player data.

### Migrating from config

Upgrade all CLI installations and supervisors before migrating.
Stop Java if possible. A running project requires `--force`.
Preview `files migrate --from config` with `--dry-run`.
Resolve mixed declarations and conflicts at the destination before proceeding.

The migration moves `config/` to `files/` and converts `config.files` to `files.patterns`.
It preserves file contents, secret references, observations and installation IDs.
Runtime data and artifact resolutions stay unchanged.
Restart management tools as needed.
If interrupted, keep the journal and repeat the command to resume or add `--rollback` to reverse it.

Unmigrated projects retain the legacy commands through 0.5.x.
The scheduled removal in 0.6.0 leaves migration and old backup readers available.

### Selecting files

Capture, tracking and conflict resolution require the lifecycle lock.
Stop the server or explicitly use `--force` while running.
Live reads miss unsaved changes and may see files at different points in time.
Capture and resolution abort if they detect concurrent changes.
Untracking can run live and leaves runtime files in place.

```yaml
files:
    patterns:
        - server.properties
        - plugins/MyPlugin/progress/**/*.yml
        - "!**/draft/**"
```

Omit `patterns` for standard candidates, set a list to replace them or use `[]` to disable discovery.
Patterns are case-sensitive and match hidden files.
Use narrow runtime-relative paths with `/`, `*`, `**`, `?` and character classes.
Prefix exclusions with `!`. The last matching rule wins.
Parent traversal, absolute paths, regex, braces, extglobs, JARs and symlink targets are excluded.

`files list --candidates` lists new files without changing anything.
Ordinary diff and capture inspect managed files. Excluding a candidate leaves tracked files alone.

- `--initial` adds discovery to capture.
- `--include` limits both managed and new paths. Explicit patterns still bound discovery. Without them an include can reach beyond the default candidates.
- `--keep-missing` retains saved files that are absent from runtime.

### Text and binary data

Structured text supports semantic merging. The default `files.maxManagedTextBytes` limit is 4 MiB.
Editing TOML can remove comments.
Crafleet copies binary content without redaction.
Compare both hashes and sizes and resolve divergent binary edits as whole files.

Keep the private binary objects in `.crafleet/file-objects/` intact and outside JSON state.
Format 3 snapshots embed required active objects and baselines regardless of the JAR policy.
Restore verifies and repopulates the store.

### Local defaults

`files.defaults` maps a runtime-relative destination to a project-relative example.
For `plugins/MyPlugin/hosts.yml: files/plugins/MyPlugin/hosts.example.yml`, commit the example and ignore only `files/plugins/MyPlugin/hosts.yml`.
Examples support YAML, JSON, TOML and properties and stay out of deployment and capture.

Install creates missing local files and keeps existing files that have no history.
On subsequent installs it uses the previous example in `.crafleet/file-defaults.json` to update unedited values.
Local edits win and arrays change as a unit.
`install --dry-run` writes nothing.
An actual install saves files and history in the same recoverable transaction.
Deploy or restart to apply pending changes, or use `start` on a stopped server.

## Secrets

Register other credentials before capture:

```yaml
secrets:
    DATABASE_PASSWORD:
        env: MINECRAFT_DB_PASSWORD
```

On supported Paper servers Crafleet generates and applies the management credential before startup or adopts the existing runtime value.
The saved `management-server-secret` uses `${secret:crafleet.management-server}`.
It resolves from the owner-only file `.crafleet/secrets/management-server.txt`.
Leave existing values and explicit references intact. Never add a manual reference or rotate the credential as part of capture.
Inspections and dry runs never create the private file.

Capture replaces other registered values with `${secret:NAME}` and deployment resolves them.
Crafleet does not load `.env` files.
It rejects known unregistered server secrets, but plugin credentials need a manual review.
Runtime and restored files can contain plaintext.

For a new file with a registered credential, verify its location and [preview a narrowly filtered initial capture](operations.md#capture-files).
An exact-path capture can return `SECRET_LOCATION` when no saved template exists.
Verify that the saved text contains the expected reference, such as `${secret:DATABASE_PASSWORD}`, without logging the value.
Investigate any change to the location in an existing template before proceeding.

## Backup selection

`backup.repository` enables automatic update backups. Omit it to allow startup and deployment without automatic backups, even if file or database selections are declared. A configured repository that is unavailable remains an error. Recovery groups must either omit the repository on every member or configure the same alias on every member.

`backup.files` uses project-relative ordered includes and `!` exclusions; last match wins. Re-include with a later normal rule. `.gitignore` and `!!` do not apply. Defaults include runtime/shared data and exclude JARs, logs, crash reports, libraries, and caches. External roots need explicit inclusion/mapping; symlink targets are not followed.

`backup.artifacts` is `none` (default), `local` (active file JARs), or `all` (active server/plugins). Embedding is independent of file exclusions, deduplicates hashes, and excludes pending/unmanaged JARs. All group members must agree. Formats 1–3 remain readable by this CLI; format 2 introduced embedded JARs and format 3 file objects.

`backup.databases` entries use `id` and `kind`. SQLite adds `path`. MySQL/MariaDB add connection settings and secret password references, require matching clients and InnoDB, and need `sslCa` outside loopback. PostgreSQL 17/18 requires matching-major `pg_dump`, `pg_restore`, and `psql`; optional `restore: { user, password, maintenanceDatabase }` separates recovery credentials. See [database recovery conditions](safety-and-recovery.md#databases) before restore.

Retention keys are `keepLast`, `keepDaily`, `keepWeekly`, and `keepMonthly`, each at least one.

## Workspaces

```yaml
schemaVersion: 1
projects:
    - servers/*
```

Projects share a lock and keep separate installations.
Use `-r` for all members or repeat `--filter` for names and relative paths.
Zero matches is an error.

Discovery stays within positive patterns and skips hidden directories, `runtime`, `config` and `node_modules`.
It rejects symlink bases and outside paths, limits traversal to twelve directories and reports permission errors in selected paths.
To exclude a subtree, use a pattern such as `!servers/retired/**`.

Projects that write to the same data need a common `backup.group` and compatible database, repository, artifact and retention settings.
Select the whole group for `start`, `restart`, `deploy apply`, `backup create` and `backup apply`.
Artifact preparation can target a subset.
