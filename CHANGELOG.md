# Changelog

Changes under **Unreleased** may be missing from your installed CLI.
For older commands and configuration keys, see [deprecations and replacements](DEPRECATION.md).

## Unreleased

## 0.5.10 - 2026-12-30

[Installation and upgrade notes](docs/releases/v0.5.10.md)

### Added

- Add `recover --keep-runtime` to archive an interrupted standalone live deployment and discard its stale pending entry while preserving current runtime files.

### Changed

- Use restic 0.20.0 for backups. Run `crafleet tools prepare restic` after upgrading to cache the new executable.

### Fixed

- Roll back failed standalone live settings deployments automatically when the configuration and installation metadata can be restored safely.

## 0.5.9 - 2026-12-07

[Installation and upgrade notes](docs/releases/v0.5.9.md)

### Changed

- Show single-project and workspace status in the same table format, with state counts, process IDs, last exit, and short active installation IDs.
- Separate result tables from summaries and notes with a blank line.
- Group workspace plugin updates by the available artifact. Use `plugins check --by-project` to see the per-project checks.

## 0.5.8 - 2026-12-07

[Installation and upgrade notes](docs/releases/v0.5.8.md)

### Added

- Add `backup check --repository-only` to verify repository access and identity without loading snapshot metadata.

### Changed

- List existing backup histories in small batches. JSON listings omit recorded source paths by default and accept `--include-paths` to show them for selected snapshots.
- Stream restic setup downloads and executable extraction to reduce peak memory.
- Omit routine CLI progress lines for short commands and keep progress for longer operations.

### Fixed

- Keep new snapshots' source lists compact and store each SQLite backup as a standalone database file.

## 0.5.7 - 2026-12-04

[Installation and upgrade notes](docs/releases/v0.5.7.md)

### Added

- Support `copy`, `merge`, and `exclude` modes in managed file patterns. Copy mode handles generated data byte for byte, skips structured parsing, and reports divergent edits as conflicts.

### Fixed

- Sync the managed-files guide bundled in the npm package and verify that builds leave tracked files unchanged.

## 0.5.6 - 2026-12-04

[Installation and upgrade notes](docs/releases/v0.5.6.md)

Publication stopped when the release build detected an out-of-date bundled guide. The file pattern modes ship in 0.5.7.

## 0.5.5 - 2026-11-15

[Installation and upgrade notes](docs/releases/v0.5.5.md)

### Changed

- Update bundled dependencies and development tools to their latest stable versions, including pi-tui 1.5, Vitest 5 and pnpm 12.

### Fixed

- Keep supervision running when a server exits during a status query, while retaining unknown state for mismatched runners and uncleared lifetime guards.

## 0.5.4 - 2026-10-19

[Installation and upgrade notes](docs/releases/v0.5.4.md)

### Added

- Live file capture, tracking, resolution and migration with operation-specific `--force` warnings. Settings-only `deploy apply --force` retains private setting preimages without a cold backup or Java lifecycle changes; JAR and binary updates still require shutdown. See [running deployment](docs/operations.md#running-settings-deployment).
- Optional structured `warnings` on JSON success and error results.
- Configurable operational limits through project/workspace `settings`, `CRAFLEET_SETTINGS_*` environment variables and repeatable global `--set key=integer`. `settings list` and `settings show` expose the catalog, effective values and sources; supported limits accept integer `-1` for unlimited operation. See [runtime settings](docs/settings.md).

### Changed

- Untracking saved files now works while running. Legacy `config` tracking, capture and resolution now require `--force` while running, matching `files`; previews remain read-only and require no force flag.
- Group workspace inspection results by project and keep headings visible when a command returns no items.

### Fixed

- Preserve YAML sequences and mappings when migrating legacy configuration into managed files.
- Use English consistently in deprecated-input notices.

### Deprecated

- `java.startupTimeout`, `java.stopTimeout` and `PI_TUI_ESC_TIMEOUT` remain compatibility inputs with stderr warnings. Migrate to `settings.runtime.startupTimeoutMs`, `settings.runtime.stopTimeoutMs` and `CRAFLEET_SETTINGS_CONSOLE_ESCAPE_TIMEOUT_MS`. Removal is planned for a future release; no version has been scheduled. Update and restart runners/console addons to apply changed process limits.

## 0.5.3 - 2026-09-21

[Installation and upgrade notes](docs/releases/v0.5.3.md)

### Fixed

- Distinguish selected console completion candidates, status messages, and keyboard hints with consistent colors while preserving readable output when colors are disabled.

### Changed

- Avoid regular-expression backtracking when scanning configuration lines, console input, shell profiles, POSIX process output, and macOS file permissions.
- Simplify shared terminal handling, partial-failure reporting, artifact hashing, manifest validation, deployment startup, and bundle checks while preserving existing behavior.

## 0.5.2 - 2026-09-21

[Installation and upgrade notes](docs/releases/v0.5.2.md)

### Added

- Persistent console command history and optional Paper/Velocity tab completion, with per-server installation prompts and official `addons` management commands.

## 0.5.1 - 2026-09-20

[Installation and upgrade notes](docs/releases/v0.5.1.md)

### Added

- Guided command help with purpose-based groups, setup examples, and successful help output when no command is supplied.
- `files.defaults` initializes ignored local configuration from tracked examples and updates unedited values during install. YAML, JSON, TOML, and properties support local-wins three-way merging, read-only previews, and recovery of generated files and comparison history.
- Automatic generation, private storage, runtime application, and capture of Paper management-server secrets. Existing credentials and explicit secret references are preserved; inspection and dry runs do not create secret files.

### Fixed

- Preserve server-log colors in interactive consoles, foreground runs, and log output while keeping redirected and JSON output suitable for automation.

## 0.5.0 - 2026-09-16

[Installation and upgrade notes](docs/releases/v0.5.0.md)

### Added

- Command progress on stderr, including elapsed time and download byte counts, with human-readable results shown as projects and items finish. JSON output retains complete results without progress output.

### Changed

- Startup and deployment skip automatic backups when `backup.repository` is omitted. Configured repository errors and backup failures still block updates; recovery groups require all members to omit the repository or use the same alias.
- Large configuration files parse faster through linear duplicate-key checks, reuse of successful parsing and secret validation, and bounded concurrent file reads.
- Agent skill installation documentation covers both supported installers.

## 0.4.1 - 2026-09-12

[Installation and upgrade notes](docs/releases/v0.4.1.md)

### Fixed

- Supervision no longer treats normal operation lock handoffs as stale locks after interrupted reads or consecutive publication observations. Election, polling, and shutdown compare lock identities and retry; persistently unsafe locks still block.

## 0.4.0 - 2026-09-11

[Installation and upgrade notes](docs/releases/v0.4.0.md)

### Added

- Text and binary file management through `files/` and `files.patterns`, including hash/size diffs and whole-file binary conflicts.
- Stopped, atomic capture with repeatable `--include`, new-file discovery via `--initial`, `--keep-missing`, and interruption recovery.
- Restartable `files migrate --from config` with preview and rollback, preserving saved content, observations, and installation identities.
- Format 3 backups embed active file objects and restore without the original object store; formats 1 and 2 remain readable.

### Changed

- New projects use `files/` instead of `config/`.

### Deprecated

- Legacy configuration remains for unmigrated projects through 0.5.x; removal is scheduled in 0.6.0. Migration and old backup readers remain. See [deprecations](DEPRECATION.md).

## 0.3.1 - 2026-09-11

[Installation and upgrade notes](docs/releases/v0.3.1.md)

### Added

- `config.files` ordered discovery globs: omission keeps defaults, a list replaces them, and `[]` disables new discovery. Missing/non-directory roots yield no candidates.
- Previewed, confirmed `completion install [shell]` for Bash, Zsh, Fish, and PowerShell.
- `doctor --shell` checks persistent completion and offers setup in interactive terminals; automated diagnostics remain read-only.

### Changed

- `config list --candidates` lists only unmanaged files; use `config list` for managed files.

## 0.3.0 - 2026-09-10

[Installation and upgrade notes](docs/releases/v0.3.0.md)

### Added

- `backup.artifacts: none | local | all` embeds exact active JARs in format 2, deduplicates hashes, and seeds the restore cache. Format 1 remains readable; `all` removes source/cache/provider requirements for JAR recovery.
- PostgreSQL 17/18 backups with matching official clients and optional separate restore credentials. Staged, OID-checked replacement retains the original database and leaves Java stopped.
- Non-TTY `console --json` with bounded ordered requests, send acknowledgements, log events, backpressure, and detach-only EOF/Ctrl-C. No automatic reconnection or resend.
- Offline Bash/Zsh/Fish/PowerShell completion and interactive workspace project/recovery-group selection.
- Width-aware terminal tables, stderr progress, and labeled error hints.
- Structured `--help --json`, consistent finite JSON, and final results for foreground NDJSON streams.

### Fixed

- Runner acknowledgements wait for Java's stdin write callback.
- Workspace discovery prunes unrelated paths while retaining selected-path errors.
- Supervision retries maintenance-lock release races during owner reads.
- Failed checks and partial workspace operations return `ok: false` with retained results and nonzero exit codes.

## 0.2.1 - 2026-09-09

[Installation and upgrade notes](docs/releases/v0.2.1.md)

### Fixed

- Supervision retries transient lock contention during election, polling, and shutdown without stopping healthy Java. Abandoned/malformed locks and duplicate supervisors still block operation.

## 0.2.0 - 2026-09-09

[Installation and upgrade notes](docs/releases/v0.2.0.md)

### Added

- Foreground `supervise` with persisted intent, bounded restarts, and coordination with maintenance. Intentional stops remain stopped; automatic starts use active artifacts offline.
- Interactive Modrinth search and version selection in source-free `plugins add`.

### Fixed

- Accept Paper-compatible quoted multiline plugin descriptions while preserving descriptor validation and original JAR bytes.
- Support every Node.js 24 release in the published CLI.

### Compatibility

- CLI supports Node.js 24–26; development requires 24.11.1 or later.

## 0.1.0 - 2026-08-30

[Installation and upgrade notes](docs/releases/v0.1.0.md)

### Added

- Declarative Paper/Velocity projects, optional workspaces, and SHA-256-pinned locks.
- Server/plugin sources from Paper, Modrinth, Hangar, SpigotMC, GitHub Releases, and local JARs; descriptor inspection without code execution.
- Pending/active installations and managed deployment after a cold backup.
- Cross-platform runtime control, logs, and a detachable scrollback console.
- Three-way configuration capture, conflict resolution, and explicit secret references.
- Encrypted restic backups and staged restores for files, SQLite, and InnoDB MySQL/MariaDB, including shared recovery groups.
- Import, diagnostics, interruption recovery, cache pruning, and offline reuse.
- Human/JSON results, dry runs, explicit confirmation, and per-project failure reporting.
- Remembered Paper EULA consent, Git-worktree `.gitignore` setup, and a distributable agent skill.

### Fixed

- Private EULA receipt permissions for elevated Windows accounts.
- Retain successful project results alongside partial workspace failures.

### Compatibility

- Node.js 24.20.0 through 26 on Linux, Windows, and macOS; Java follows the selected server.
- Automatic restic: Linux/macOS x64 and arm64, Windows x64.

### Known limitations

- Java installation, remote access, and OS services are external to Crafleet.
- Plugin-specific secrets need review before captured files enter Git.
