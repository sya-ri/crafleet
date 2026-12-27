# Runtime settings

`crafleet settings show` prints each limit and [where its value came from](#precedence).
For defaults, units and environment variable names, run `crafleet settings list` or search the [catalog](#catalog).
Both commands accept `--json`. In a workspace, `crafleet -r settings show` lists the effective values for each project.

## Precedence

```sh
crafleet settings show --json
crafleet --set files.maxManagedTextBytes=8388608 files list
crafleet settings show --set backup.maxFiles=1000 --set backup.maxFiles=-1
```

For each key, the highest source on this list takes precedence.

1. A command-line override (`--set key=integer`) before or after the command. The last override for a key wins.
2. An environment variable beginning with `CRAFLEET_SETTINGS_` and ending with the key in uppercase snake case, such as `CRAFLEET_SETTINGS_BACKUP_MAX_FILES`.
3. The project's `crafleet.yaml`.
4. The workspace's `crafleet-workspace.yaml`.
5. The built-in default.

In the examples above, `files list` allows up to 8 MiB per managed text file for that invocation.
The last command prints `backup.maxFiles = -1 count [cli]` because the second override wins.

To keep these values across commands, add a `settings` mapping to either YAML file.

```yaml
settings:
    files:
        maxManagedTextBytes: 8388608
    backup:
        maxFiles: -1
    runtime:
        startupTimeoutMs: 180000
        stopTimeoutMs: 120000
    console:
        escapeTimeoutMs: 10
```

Here, `backup.maxFiles: -1` [removes the file count limit](#unlimited-values).

## Unlimited values

Use the integer `-1` to disable a limit where the catalog says **Supports -1**.
A zero has its literal meaning, such as zero retries, and works only where the finite range starts at zero.
Polling intervals, delays, chunk sizes and page sizes must be positive and finite.
The largest finite timeout is 2,147,483,647 milliseconds.
Unknown keys and invalid values, including the word `unlimited`, stop the command before it begins work.

You can still cancel an operation with no timeout. Disconnects and shutdowns still take effect.
The operating system, provider and client libraries can impose their own limits.

## When changes apply

Each command reads its settings once. A new command picks up edits even while an earlier command is still running.
Workspace discovery, shared locks and group journals use workspace settings. Operations on individual members use each project's settings.

The runner keeps the settings it read at startup and passes the relevant limits to the Java console addon.
If `settings show` lists a new limit but the running server still uses the old one, restart the runner.
Update older runners and addons before restarting so both understand the new limits.

Over SSH, `console.escapeTimeoutMs` defaults to 100 ms when either `SSH_CONNECTION` or `SSH_TTY` is nonempty. Otherwise it defaults to 10 ms.

## File size limits

Each limit applies to one file. For example, a plugin's YAML and the `crafleet.yaml` that selects it have separate limits.

| Setting | Default | Files covered |
| --- | --- | --- |
| `files.maxDeclarationBytes` | 2 MiB | `crafleet.yaml`, `crafleet-workspace.yaml` and `crafleet-lock.yaml` |
| `files.maxManagedTextBytes` | 4 MiB | Managed YAML, JSON, TOML, properties and plain-text files |
| `files.maxTrackingStateBytes` | 32 MiB | `.crafleet/files-state.json`, legacy `.crafleet/config-state.json` and `.crafleet/file-defaults.json` |
| `state.maxInstallationBytes` | 128 MiB | Active and pending installations in `.crafleet/state.json` |

Many small managed files can fill a single tracking file because it stores their contents for later comparisons.
In that case, raise `files.maxTrackingStateBytes`.

If `YAML_SIZE` names `crafleet.yaml`, raise `files.maxDeclarationBytes` in the workspace, the environment or with `--set`.
For `crafleet-workspace.yaml`, use the environment or `--set`.
Crafleet has to read a declaration before it can use the settings inside it. The same limits apply when writing declarations.

Lowering a limit can make existing state, journals or backups unreadable. Keep these files intact, raise the indicated limit and retry recovery.
Even with broken declaration YAML, you can run `crafleet status` and `crafleet stop` from the project directory.

## Deprecated compatibility inputs

| Deprecated input | Replacement | Conversion |
| --- | --- | --- |
| `java.startupTimeout` | `settings.runtime.startupTimeoutMs` | seconds × 1000 |
| `java.stopTimeout` | `settings.runtime.stopTimeoutMs` | seconds × 1000 |
| `PI_TUI_ESC_TIMEOUT` | `CRAFLEET_SETTINGS_CONSOLE_ESCAPE_TIMEOUT_MS` or `settings.console.escapeTimeoutMs` | milliseconds |

The old YAML keys still count as project settings and `PI_TUI_ESC_TIMEOUT` as an environment variable.
A replacement takes precedence over the old key at the same level.
Each deprecated key produces one warning per command even if another value overrides it.
Warnings go to stderr and omit the input value, leaving JSON stdout intact.

These aliases have no scheduled removal date. The 0.6.0 removal covers separate legacy configuration features.
Crafleet leaves existing files unchanged. See the [migration examples](../DEPRECATION.md#runtime-settings-compatibility-inputs) to update them.

## Scope of the limits

Some limits take effect outside the CLI.

- The Java addon enforces `addon.maxCompletionResponseBytes`, `addon.connectTimeoutMs` and `addon.reconnectDelayMs`. With an older runner that sends no settings, the addon uses its own defaults.
- Crafleet rounds finite `database.postgresConnectTimeoutMs` values up to whole seconds for PostgreSQL's libpq.
- By default, a search for the latest compatible Hangar release checks one page of up to 25 releases. Increase `artifacts.hangarMaxVersionPages` to search further.

## Catalog

This table and the JSON Schemas are generated from `packages/core/src/domain/settings.ts` during the build. Runtime validation and `settings list` use the same catalog.
For older timeout names, see [deprecated inputs and their replacements](#deprecated-compatibility-inputs).

<!-- catalog:start -->

| Key | Default | Unit | Supports -1 | Finite range | Applies to |
| --- | ---: | --- | --- | --- | --- |
| `database.postgresConnectTimeoutMs` | 10000 | ms | yes | 1–2147483647 | PostgreSQL connection deadline (libpq rounds to seconds) |
| `state.maxGroupRestoreOwnerBytes` | 16384 | bytes | yes | 1–9007199254740991 | Group restore workspace owner record |
| `console.exitDrainTimeoutMs` | 100 | ms | yes | 1–2147483647 | Terminal input drain deadline on exit |
| `console.exitDrainIdleMs` | 20 | ms | no | 1–2147483647 | Terminal input idle interval on exit |
| `logs.historyPageLines` | 200 | count | no | 1–9007199254740991 | Default console log page size |
| `display.maxTableWidthColumns` | 500 | columns | yes | 1–9007199254740991 | Maximum table width in terminal display columns |
| `display.maxErrorChars` | 220 | characters | yes | 1–9007199254740991 | Plugin picker error text |
| `display.maxSelectionChars` | 60 | characters | yes | 1–9007199254740991 | Plugin picker selection labels |
| `display.maxListTitleChars` | 80 | characters | yes | 1–9007199254740991 | Plugin picker list titles and version IDs |
| `display.maxAuthorChars` | 50 | characters | yes | 1–9007199254740991 | Plugin author names |
| `display.maxVersionChars` | 90 | characters | yes | 1–9007199254740991 | Plugin version labels |
| `display.maxDateChars` | 30 | characters | yes | 1–9007199254740991 | Plugin publication date |
| `display.maxReviewChars` | 70 | characters | yes | 1–9007199254740991 | Plugin selection review labels |
| `completion.maxRequestBytes` | 65536 | bytes | yes | 1–9007199254740991 | Total shell completion request size |
| `files.readChunkBytes` | 65536 | bytes | no | 1–2147483647 | Bounded text read chunk |
| `files.hashChunkBytes` | 262144 | bytes | no | 1–2147483647 | Managed file hashing chunk |
| `backup.copyChunkBytes` | 1048576 | bytes | no | 1–2147483647 | Backup file copy chunk |
| `backup.maxResticArchiveEntries` | 16 | count | yes | 1–9007199254740991 | Restic ZIP entry count |
| `runtime.maxIpcConnections` | 32 | count | yes | 1–9007199254740991 | Runner IPC connections |
| `artifacts.hangarMaxVersionPages` | 1 | count | yes | 1–9007199254740991 | Hangar version lookup pages |
| `artifacts.hangarVersionPageSize` | 25 | count | no | 1–25 | Hangar version page size |
| `artifacts.spigotVersionPageSize` | 100 | count | no | 1–100 | Spiget version page size |
| `logs.readRetries` | 1 | count | yes | 0–9007199254740991 | Log rotation read retries |
| `console.maxVisibleSuggestions` | 4 | count | yes | 1–9007199254740991 | Visible completion candidates |
| `database.sqliteLockRetryMs` | 50 | ms | no | 1–2147483647 | SQLite busy retry delay |
| `files.maxDeclarationBytes` | 2097152 | bytes | yes | 1–9007199254740991 | Size of each crafleet.yaml, crafleet-workspace.yaml or crafleet-lock.yaml file |
| `files.maxGitignoreBytes` | 1048576 | bytes | yes | 1–9007199254740991 | .gitignore size |
| `files.maxManagedTextBytes` | 4194304 | bytes | yes | 1–9007199254740991 | Size of each managed YAML, JSON, TOML, properties or plain-text file |
| `files.maxTrackingStateBytes` | 33554432 | bytes | yes | 1–9007199254740991 | Size of each files-state.json, config-state.json or file-defaults.json tracking file |
| `files.maxOperationJournalBytes` | 100663296 | bytes | yes | 1–9007199254740991 | File capture and migration journal size |
| `files.maxManagedPaths` | 10000 | count | yes | 1–9007199254740991 | Managed file paths per operation |
| `files.maxDiscoveryEntries` | 10000 | count | yes | 1–9007199254740991 | Entries visited during file discovery |
| `files.maxDiscoveryDepth` | 16 | count | yes | 1–9007199254740991 | File discovery directory depth |
| `files.maxPatterns` | 512 | count | yes | 1–9007199254740991 | File selection patterns |
| `files.maxPatternChars` | 4096 | characters | yes | 1–65536 | Glob pattern length (picomatch also imposes its own ceiling) |
| `files.maxStructureNodes` | 100000 | count | yes | 1–9007199254740991 | Nodes in structured configuration |
| `files.maxStructureDepth` | 100 | count | yes | 1–9007199254740991 | Structured configuration nesting |
| `files.maxYamlAliases` | 50 | count | yes | 1–9007199254740991 | YAML alias expansion |
| `files.maxMergeCells` | 1000000 | count | yes | 1–9007199254740991 | Text merge comparison cells |
| `files.maxConcurrentReads` | 4 | count | yes | 1–9007199254740991 | Concurrent file reads |
| `files.maxValidatedCacheEntries` | 10000 | count | yes | 0–9007199254740991 | Validated file object cache entries |
| `files.maxTokenizedCacheEntries` | 10000 | count | yes | 0–9007199254740991 | Tokenized file cache entries |
| `files.maxTokenizedCacheBytes` | 16777216 | bytes | yes | 0–9007199254740991 | Tokenized file cache size |
| `files.windowsRetries` | 5 | count | yes | 0–9007199254740991 | Retries after Windows sharing violations |
| `files.windowsRetryDelayMs` | 10 | ms | no | 1–2147483647 | Initial Windows sharing retry delay |
| `files.windowsRetryMaxDelayMs` | 80 | ms | no | 1–2147483647 | Maximum Windows sharing retry delay |
| `files.maxSecretBytes` | 65536 | bytes | yes | 1–9007199254740991 | Secret file size |
| `files.maxSecretChars` | 65536 | characters | yes | 1–9007199254740991 | Resolved secret length |
| `files.maxEulaBytes` | 65536 | bytes | yes | 1–9007199254740991 | EULA and consent record size |
| `workspace.maxDepth` | 12 | count | yes | 1–9007199254740991 | Workspace directory depth |
| `state.maxInstallationBytes` | 134217728 | bytes | yes | 1–9007199254740991 | Size of .crafleet/state.json containing active and pending installations |
| `state.maxDeployJournalBytes` | 33554432 | bytes | yes | 1–9007199254740991 | Deployment journal size |
| `state.maxManifestJournalBytes` | 268435456 | bytes | yes | 1–9007199254740991 | Managed-files declaration transaction size |
| `state.maxLegacyManifestJournalBytes` | 33554432 | bytes | yes | 1–9007199254740991 | Legacy declaration transaction size |
| `state.maxManifestChanges` | 4096 | count | yes | 1–9007199254740991 | Declaration transaction changes |
| `state.maxRestoreJournalBytes` | 134217728 | bytes | yes | 1–9007199254740991 | Restore and group restore journal size |
| `state.maxRestoreChanges` | 250100 | count | yes | 1–9007199254740991 | Single-project restore changes |
| `state.maxGroupRestoreChanges` | 300000 | count | yes | 1–9007199254740991 | Group restore changes |
| `state.maxLockAndIntentBytes` | 4096 | bytes | yes | 1–9007199254740991 | Size of each operation/supervisor lock owner record or runtime-intent.json file |
| `state.maxRuntimeRecoveryRecordBytes` | 65536 | bytes | yes | 1–9007199254740991 | Size of each runner or lock owner record read during runtime recovery |
| `backup.maxFiles` | 250000 | count | yes | 1–9007199254740991 | Backup files, database dumps and embedded objects |
| `backup.maxRoots` | 513 | count | yes | 1–9007199254740991 | Backup roots |
| `backup.maxGroupMembers` | 512 | count | yes | 1–9007199254740991 | Recovery group members |
| `backup.maxSnapshotMetadataBytes` | 67108864 | bytes | yes | 1–9007199254740991 | Backup snapshot metadata size |
| `backup.maxLegacyInstallationMetadataBytes` | 4194304 | bytes | yes | 1–9007199254740991 | Legacy active installation metadata size |
| `backup.maxManagedFilesInstallationMetadataBytes` | 33554432 | bytes | yes | 1–9007199254740991 | Managed-files active installation metadata size |
| `backup.maxPathChars` | 4096 | characters | yes | 1–9007199254740991 | Backup relative path length |
| `backup.maxPatterns` | 512 | count | yes | 1–9007199254740991 | Backup selection patterns |
| `backup.commandTimeoutMs` | 1800000 | ms | yes | 1–2147483647 | Backup subprocess deadline |
| `backup.maxCommandOutputBytes` | 16777216 | bytes | yes | 1–9007199254740991 | Backup subprocess captured output |
| `backup.killGraceMs` | 1000 | ms | no | 1–2147483647 | Subprocess termination grace period |
| `backup.probeTimeoutMs` | 10000 | ms | yes | 1–2147483647 | Backup and database executable probe deadline |
| `backup.maxProbeOutputBytes` | 8192 | bytes | yes | 1–9007199254740991 | Executable probe output size |
| `backup.maxResticBinaryBytes` | 67108864 | bytes | yes | 1–9007199254740991 | Expanded restic executable size |
| `backup.resticExtractTimeoutMs` | 30000 | ms | yes | 1–2147483647 | Restic executable archive extraction deadline |
| `backup.resticDownloadTimeoutMs` | 120000 | ms | yes | 1–2147483647 | Restic download deadline |
| `backup.maxResticDownloadRedirects` | 4 | count | yes | 0–9007199254740991 | Restic download redirects |
| `database.verificationQueryTimeoutMs` | 30000 | ms | yes | 1–2147483647 | Database verification query deadline |
| `database.postgresLockTimeoutMs` | 5000 | ms | yes | 1–2147483647 | PostgreSQL lock acquisition deadline |
| `database.maxPostgresCommandOutputBytes` | 8388608 | bytes | yes | 1–9007199254740991 | PostgreSQL command output size |
| `database.maxVerificationOutputBytes` | 65536 | bytes | yes | 1–9007199254740991 | Database verification output size |
| `database.sqliteLockTimeoutMs` | 5000 | ms | yes | 1–2147483647 | SQLite lock wait deadline |
| `database.sqliteBackupPagesPerStep` | 128 | count | no | 1–2147483647 | SQLite pages copied per backup step |
| `http.requestTimeoutMs` | 120000 | ms | yes | 1–2147483647 | Provider request deadline |
| `http.maxMetadataResponseBytes` | 8388608 | bytes | yes | 1–9007199254740991 | Provider metadata response size |
| `http.maxRedirects` | 5 | count | yes | 0–9007199254740991 | Provider download redirects |
| `artifacts.maxJarBytes` | 536870912 | bytes | yes | 1–9007199254740991 | Artifact JAR size |
| `artifacts.maxGlobEntries` | 20000 | count | yes | 1–9007199254740991 | Entries visited while resolving local JARs |
| `artifacts.maxGlobDepth` | 64 | count | yes | 1–9007199254740991 | Local JAR discovery depth |
| `artifacts.maxJarEntries` | 100000 | count | yes | 1–9007199254740991 | JAR ZIP entries |
| `artifacts.maxDescriptorBytes` | 262144 | bytes | yes | 1–9007199254740991 | Expanded plugin descriptor size |
| `artifacts.maxPluginIdChars` | 128 | characters | yes | 1–9007199254740991 | Plugin identifier length |
| `artifacts.spigotMaxVersionPages` | 10 | count | yes | 1–9007199254740991 | SpigotMC version label search pages |
| `runtime.startupTimeoutMs` | 180000 | ms | yes | 1–2147483647 | Server readiness deadline |
| `runtime.stopTimeoutMs` | 120000 | ms | yes | 1–2147483647 | Graceful server stop deadline |
| `runtime.ipcRequestTimeoutMs` | 5000 | ms | yes | 1–2147483647 | Runner IPC request deadline |
| `runtime.stopGraceMs` | 5000 | ms | no | 1–2147483647 | Runner stop acknowledgement grace |
| `runtime.startupPollMs` | 150 | ms | no | 1–2147483647 | Readiness polling interval |
| `runtime.stopPollMs` | 50 | ms | no | 1–2147483647 | Runner exit polling interval |
| `runtime.statusPollMs` | 500 | ms | no | 1–2147483647 | Foreground server status polling interval |
| `runtime.statusPingTimeoutMs` | 2000 | ms | yes | 1–2147483647 | Minecraft status ping deadline |
| `runtime.maxStatusPingResponseBytes` | 1048576 | bytes | yes | 1–9007199254740991 | Minecraft status response size |
| `runtime.maxIpcFrameBytes` | 65536 | bytes | yes | 1–9007199254740991 | Runner IPC frame size |
| `runtime.maxRunnerRecordBytes` | 32768 | bytes | yes | 1–9007199254740991 | Runner record size |
| `runtime.javaProbeTimeoutMs` | 5000 | ms | yes | 1–2147483647 | Java executable probe deadline |
| `runtime.maxJavaProbeOutputBytes` | 65536 | bytes | yes | 1–9007199254740991 | Java executable probe output |
| `supervision.pollMs` | 1000 | ms | no | 1–2147483647 | Supervisor polling interval |
| `supervision.restartDelayMs` | 10000 | ms | no | 1–2147483647 | Automatic restart delay |
| `supervision.automaticStartWindowMs` | 300000 | ms | no | 1–2147483647 | Accounting window for automatic initial starts and restarts |
| `supervision.maxAutomaticStarts` | 5 | count | yes | 1–9007199254740991 | Automatic initial starts and restarts within automaticStartWindowMs |
| `console.maxCommandChars` | 8192 | characters | yes | 1–9007199254740991 | Console command and completion text length |
| `console.maxJsonCommandBytes` | 8192 | bytes | yes | 1–9007199254740991 | UTF-8 size of a JSON-encoded command string, including quotes and escapes |
| `console.maxJsonInputLineBytes` | 16384 | bytes | yes | 1–9007199254740991 | UTF-8 size of each complete JSON console input line |
| `console.maxRequestIdChars` | 128 | characters | yes | 1–9007199254740991 | JSON console request identifier length |
| `console.maxHistoryEntries` | 1000 | count | yes | 1–9007199254740991 | Retained console command history |
| `console.maxHistoryBytes` | 41943040 | bytes | yes | 1–9007199254740991 | Console history file size |
| `console.maxUndoEntries` | 100 | count | yes | 1–9007199254740991 | Console input undo history |
| `console.maxPasteChars` | 65536 | characters | yes | 1–9007199254740991 | Buffered terminal paste length |
| `console.historyLockTimeoutMs` | 10000 | ms | yes | 1–2147483647 | Console history lock wait deadline |
| `console.historyLockPollMs` | 25 | ms | no | 1–2147483647 | Console history lock retry interval |
| `console.maxAddonPreferenceBytes` | 1024 | bytes | yes | 1–9007199254740991 | Console addon preference record size |
| `console.escapeTimeoutMs` | 10 | ms | no | 1–2147483647 | Terminal escape sequence idle time; defaults to 100 ms over SSH |
| `console.drainTimeoutMs` | 1000 | ms | yes | 1–2147483647 | Terminal input drain deadline |
| `console.drainIdleMs` | 50 | ms | no | 1–2147483647 | Terminal input drain idle interval |
| `console.jsonOutputFlushTimeoutMs` | 1000 | ms | yes | 1–2147483647 | JSON console output flush deadline |
| `console.capabilitiesTimeoutMs` | 1000 | ms | yes | 1–2147483647 | Console capability request deadline |
| `console.completionTimeoutMs` | 2000 | ms | yes | 1–2147483647 | Console completion IPC deadline |
| `console.maxLiveTranscriptLines` | 2000 | count | yes | 1–9007199254740991 | Retained live console transcript lines |
| `console.maxLiveTranscriptBytes` | 4194304 | bytes | yes | 1–9007199254740991 | Retained live console transcript bytes |
| `console.maxEmptyLogPagesPerScroll` | 8 | count | yes | 1–9007199254740991 | Empty log pages inspected per scroll |
| `addon.maxConnections` | 8 | count | yes | 1–9007199254740991 | Console bridge connections |
| `addon.maxPendingCompletionRequests` | 32 | count | yes | 1–9007199254740991 | Concurrent console completion requests |
| `addon.maxSuggestions` | 256 | count | yes | 1–9007199254740991 | Completion suggestions per response |
| `addon.maxFrameBytes` | 65536 | bytes | yes | 1–9007199254740991 | Console addon transport frame size |
| `addon.maxCompletionResponseBytes` | 60000 | bytes | yes | 1–9007199254740991 | Console addon completion response size |
| `addon.completionTimeoutMs` | 1500 | ms | yes | 1–2147483647 | Console addon completion deadline |
| `addon.handshakeTimeoutMs` | 3000 | ms | yes | 1–2147483647 | Console addon authentication deadline |
| `addon.connectTimeoutMs` | 2000 | ms | yes | 1–2147483647 | Console addon connection deadline |
| `addon.reconnectDelayMs` | 1000 | ms | no | 1–2147483647 | Console addon reconnect interval |
| `logs.maxRequestedLines` | 10000 | count | yes | 1–9007199254740991 | Requested log lines |
| `logs.maxLineBytes` | 262144 | bytes | yes | 1–9007199254740991 | Displayed server log line size |
| `logs.maxCapturedLineChars` | 65536 | characters | yes | 1–9007199254740991 | Captured Java output line length |
| `logs.historyReadChunkBytes` | 1048576 | bytes | no | 1–9007199254740991 | Bytes read per chunk while loading log history |
| `logs.followReadChunkBytes` | 65536 | bytes | no | 1–9007199254740991 | Live log read chunk size |
| `logs.rotationAnchorBytes` | 4096 | bytes | no | 1–9007199254740991 | Log rotation identity anchor size |
| `logs.pollMs` | 150 | ms | no | 1–2147483647 | Live log polling interval |
| `logs.maxStyleChars` | 128 | characters | yes | 1–9007199254740991 | ANSI style sequence length |
| `cache.maxRegistryBytes` | 2097152 | bytes | yes | 1–9007199254740991 | Cache project registry size |
| `cache.maxProjects` | 10000 | count | yes | 1–9007199254740991 | Registered cache projects |
| `cache.pruneMinAgeMs` | 86400000 | ms | no | 1–2147483647 | Minimum age before pruning unreferenced artifact JARs |
| `completion.maxWordChars` | 4096 | characters | yes | 1–9007199254740991 | Shell completion word length |
| `completion.maxWords` | 128 | count | yes | 1–9007199254740991 | Shell completion request words |
| `completion.maxScanEntries` | 10000 | count | yes | 1–9007199254740991 | Shell completion directory entries |
| `completion.maxCandidates` | 200 | count | yes | 1–9007199254740991 | Shell completion candidates |
| `completion.maxProfileBytes` | 1048576 | bytes | yes | 1–9007199254740991 | Shell startup profile size |
| `completion.hostTimeoutMs` | 3000 | ms | yes | 1–2147483647 | Shell host discovery deadline |
| `completion.maxHostOutputBytes` | 65536 | bytes | yes | 1–9007199254740991 | Shell host process output size |
| `completion.maxParentDepth` | 12 | count | yes | 1–9007199254740991 | Shell host parent process depth |
| `search.debounceMs` | 300 | ms | no | 1–2147483647 | Plugin search debounce interval |
| `search.pageSize` | 20 | count | no | 1–100 | Plugin search API page size |
| `search.maxResults` | 100 | count | yes | 1–9007199254740991 | Plugin search results retained |
| `search.maxQueryChars` | 120 | characters | yes | 1–9007199254740991 | Plugin search query length |
| `display.maxSummaryItems` | 20 | count | yes | 1–9007199254740991 | Items shown in human-readable summaries |
| `display.maxInlineTextChars` | 240 | characters | yes | 1–9007199254740991 | Inline terminal text length |
| `display.maxCatalogTextChars` | 160 | characters | yes | 1–9007199254740991 | Default plugin catalog text length |
| `display.maxDescriptionChars` | 180 | characters | yes | 1–9007199254740991 | Plugin description length |
| `display.maxTitleChars` | 100 | characters | yes | 1–9007199254740991 | Plugin title length |
| `display.progressTickMs` | 100 | ms | no | 1–2147483647 | Interactive progress refresh interval |
| `display.progressPollMs` | 1000 | ms | no | 1–2147483647 | Noninteractive progress refresh interval |
| `display.progressReportMs` | 10000 | ms | no | 1–2147483647 | Noninteractive waiting report interval |
| `process.permissionsTimeoutMs` | 15000 | ms | yes | 1–2147483647 | Filesystem permission command deadline |
| `process.maxPermissionCommandOutputBytes` | 4096 | bytes | yes | 1–9007199254740991 | Filesystem permission command output |
| `process.maxAclOutputBytes` | 65536 | bytes | yes | 1–9007199254740991 | ACL inspection output |

<!-- catalog:end -->
