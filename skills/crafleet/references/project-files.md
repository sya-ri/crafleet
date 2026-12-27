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

Omitted provider versions select the latest eligible release; the lock records exact artifacts. Local globs need exactly one match; `plugins update` imports changed local bytes. Provider versions are opaque, not SemVer ranges.

Plugin map keys come from descriptors: `name` in Bukkit/Paper YAML or `id` in Velocity JSON. Use `plugins inspect` or `plugins add` to discover them. Identity changes, incompatibility, and missing required dependencies are rejected without executing JAR code.

Structured sources use `provider` plus: Modrinth/Hangar `project`; SpigotMC `resource`; GitHub `owner`, `repo`, `asset`; file `path`. External providers also accept `version`.

## Managed files

Check [secret handling](#secrets) before reading or capturing runtime data.
Use the [capture procedure](operations.md#capture-files) to distinguish saving changes from deploying them.

Legacy migration requires upgrading every operator/supervisor. Stopping Java is recommended; `--force` permits migration while running. Preview and run `files migrate --from config`; it moves `config/`, converts `config.files` to `files.patterns`, and preserves bytes, references, observations, and installation identities. It does not touch runtime or resolve new artifacts. Restart management tools as necessary after the layout change. Conflicting destinations/mixed declarations are refused. Resume interruption with the same command or add `--rollback`; keep journals intact. Legacy commands remain for unmigrated projects through 0.5.x, with removal scheduled in 0.6.0. Migration and old backup readers remain afterward.

`files/` mirrors `runtime/` paths and supports text/binary content. Capture, track and resolve require stopped state or explicit `--force` while running, plus the lifecycle lock. Untrack can run live and retains runtime. Live reads miss unsaved data and cannot guarantee cross-file consistency; detected changes still abort capture/resolution. Do not infer that all plugin YAML is configuration or safe to commit.

```yaml
files:
    patterns:
        - server.properties
        - plugins/MyPlugin/progress/**/*.yml
        - "!**/draft/**"
```

Omission keeps standard candidates; an explicit list replaces them; `[]` disables discovery. Rules support `*`, `**`, `?`, character classes, and ordered `!` exclusions with last-match precedence. They are case-sensitive, include hidden files, and use runtime-relative `/` paths. No parent traversal, absolute paths, regex, braces, extglobs, JARs, or symlink targets. Prefer narrow roots.

`list --candidates` is read-only and shows only new files. Ordinary diff/capture uses managed files. `--initial` adds discovery; `--include` limits managed and new paths; `--keep-missing` retains saved files absent from runtime. Explicit patterns still bound discovery; without them, includes may select beyond standard defaults. Excluding candidates does not untrack files.

Binary diffs compare hash and size; divergent changes need whole-file resolution. Binary objects remain private in `.crafleet/file-objects/`, outside JSON state. Format 3 embeds required active objects and baselines regardless of JAR policy; restore verifies and repopulates the store. Do not edit/delete objects. Text keeps semantic merging and the 4 MiB structured-text bound; modified TOML comments are not preserved. Binary data is not redacted.

`files.defaults` maps runtime-relative configuration destinations to project-relative example files, for example `plugins/MyPlugin/hosts.yml: files/plugins/MyPlugin/hosts.example.yml`. Commit the example and ignore only `files/plugins/MyPlugin/hosts.yml`. Install creates missing local files and updates unedited values using the previous example in `.crafleet/file-defaults.json`; local edits win, arrays are atomic, and existing files without history are retained on their first install. YAML, JSON, TOML, and properties are supported. Declared examples are not deployed or captured. `install --dry-run` writes nothing; install saves files and history in the recoverable installation transaction. Use the normal deploy/start/restart flow to apply pending changes.

## Secrets

Register other credentials before capture:

```yaml
secrets:
    DATABASE_PASSWORD:
        env: MINECRAFT_DB_PASSWORD
```

Paper management-server secrets are generated and applied automatically before supported Paper startup, or adopted from existing runtime. Saved `management-server-secret` uses `${secret:crafleet.management-server}` and resolves from the owner-only `.crafleet/secrets/management-server.txt`; do not add a manual reference or rotate an existing value. Explicit references are preserved, and inspections/dry runs do not create the private file. Other saved secrets use `${secret:NAME}`. Capture tokenizes known values; deployment resolves them. Crafleet does not load `.env` files. Other unregistered known server secrets are rejected, but plugin-specific secrets need review. Runtime/restored files may contain plaintext.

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

Each project retains its installation; the workspace shares the lock. `-r` selects all; repeated `--filter` selects names/relative paths. Zero matches is an error. Discovery stays in positive pattern scope, skips hidden/runtime/config/node_modules directories, rejects link bases/outside paths, and enforces 12-directory depth. Use `!servers/retired/**` for subtree exclusions; selected permission errors remain visible.

Shared writers need the same `backup.group` and compatible database, repository, artifact, and retention settings. `start`, `restart`, `deploy apply`, `backup create`, and `backup apply` require the complete group; artifact preparation may target a subset.
