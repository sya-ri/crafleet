# Managed files and secrets

Java reads and writes `runtime/`. In the same [project](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#project-layout), `files/` holds saved copies of selected settings, worlds, plugin data and assets.
[Capture](#select-and-capture-files) merges changes from `runtime/` into `files/`. To send edits back to the server, [review and deploy the saved files](#review-differences).
For settings that vary by host, [generate local copies from examples](#local-configuration-from-examples).

Work in one project at a time. Before the first capture, [migrate legacy projects](#migrate-legacy-projects) and [register credentials](#secrets-and-formats).
To save a world and database at the same point in time, [create a cold backup](https://github.com/sya-ri/crafleet/blob/master/docs/backups.md#create-a-cold-backup).

## Select and capture files

### Start with one file

Stop Java and any other writers for a consistent read. File commands leave the server running if it is already up.
For a plugin that created `runtime/plugins/Chat/config.yml`, pass the path relative to `runtime/`.

```sh
crafleet files list
crafleet files list --candidates
crafleet files capture --initial --include plugins/Chat/config.yml --dry-run
```

`files list` shows managed paths. Adding `--candidates` shows new files Crafleet can discover, without printing their contents.
The built-in rules skip arbitrary plugin YAML, so `--include` names this file explicitly.
The preview should list only `plugins/Chat/config.yml`. If it is missing, check the path and [discovery rules](#set-discovery-and-comparison-rules) before saving it.

```sh
crafleet files capture --initial --include plugins/Chat/config.yml
crafleet files diff
```

The new `files/plugins/Chat/config.yml` should show as `unchanged`. Inspect it for sensitive data before committing it.
For later captures, run `crafleet files capture plugins/Chat/config.yml`.
If you edit the saved copy, `crafleet files diff` reports `base changed`. The server keeps its copy until you [deploy the edit](#review-differences).

### Choose the scope

`crafleet files capture` with no paths selects every managed file.
**If a runtime file is missing, capture can delete the saved copy.** Add `--keep-missing` to retain it.

| Command or option | Scope |
| --- | --- |
| `files capture <paths...>` | Only the named paths. New paths become managed. For a first capture with credentials, follow [the initial capture example](#start-with-one-file). |
| `--initial` | Adds new candidates. Built-in Paper discovery includes server, world and access settings. Velocity starts with `velocity.toml`. |
| `--include-bans` | Adds standard ban lists to initial discovery. |
| `--include <glob>` | Limits capture to matching paths. Repeat for ordered rules. With `--initial`, it can extend built-in discovery but still respects explicitly declared patterns. |
| `files track <paths...>` | Keeps an existing saved copy or creates one from runtime. Tracking again preserves the previous observation. |
| `files untrack <paths...>` | Removes saved copies and observations after confirmation. Runtime files stay in place. |

To preview only the plugin's progress files, quote the glob so the shell passes it intact to Crafleet.

```sh
crafleet files capture --initial --include 'plugins/Chat/progress/**/*.yml' --keep-missing --dry-run
```

### Set discovery and comparison rules

In `crafleet.yaml`, `files.patterns` replaces the built-in discovery rules. Omit it to keep the defaults or set it to `[]` to disable discovery.
Files already under management stay tracked.

```yaml
files:
    patterns:
        - server.properties
        - pattern: plugins/Chat/config.yml
          mode: merge
        - pattern: plugins/Chat/progress/**/*.yml
          mode: copy
        - server-icon.png
        - pattern: plugins/Chat/progress/tmp/**
          mode: exclude
```

The last matching entry wins. In this example, `progress/tmp/` stays out of discovery despite the broader rule above it.

- **`merge`** uses normal managed-file comparison, including structured merging for supported text. A plain string glob also selects this mode.
- **`copy`** compares hashes and keeps exact bytes. Use it for generated data without credentials. It skips structured parsing and secret substitution and rejects secret placeholders. Different edits on both sides conflict as whole files.
- **`exclude`** skips discovery, like a `!` string rule.

Patterns are case-sensitive and relative to `runtime/`. Use `/` separators, `*`, `**`, `?` and character classes.
They match hidden files but never follow symlink targets. Absolute paths, parent traversal, regular expressions, braces and extglobs are unsupported.
Starting a pattern at `plugins/Chat/` keeps discovery within that plugin's directory. Manage JARs with artifact commands.

Keep `server.properties`, `config/paper-global.yml`, `eula.txt` and destinations in `files.defaults` out of copy rules.
Switching into or out of `copy` reuses the previous comparison by matching bytes.
The first deployment journal after switching can still contain the old text snapshots.
If it exceeds `state.maxDeployJournalBytes`, raise that limit with `--set state.maxDeployJournalBytes=<bytes>` for the transition. Subsequent copy observations use hashes.

### If the server must stay online

You can list, compare, untrack and preview files while Java runs.
Tracking, capture, conflict resolution and migration require `--force` while running. The same rules apply to legacy `config` commands where available.
Starting, stopping and unknown states still block changes.

`crafleet files capture server.properties --force` reads only what Java has written to disk.
A live capture can miss unsaved data, and files can reflect different moments. If Crafleet detects a concurrent edit, it aborts capture or resolution.
To write settings to a running server, follow the separate [live deployment procedure](https://github.com/sya-ri/crafleet/blob/master/docs/operations.md#running-settings-deployment).

## Review differences

`crafleet files diff` compares the saved file (`base`) and the current runtime file with the last version Crafleet saw on disk.
`unchanged` means neither side has edits. For `base changed`, review the saved edit before deployment.
For `runtime changed`, preview a capture to save the server's edit.

If both sides changed different keys, capture can merge them. Here the plugin changed a greeting while you edited its color in Git.

| YAML key | Last observation | Saved | Runtime | Saved after capture |
| --- | --- | --- | --- | --- |
| `greeting` | Welcome | Welcome | Hello | Hello |
| `color` | yellow | blue | yellow | blue |

After capture, `files diff` reports `base changed` because the saved color is blue and the server still uses yellow.
If the plugin then changes the color to green, the next capture reports a conflict and saves **none** of the selected files (exit code `3`).

Compare both copies before resolving the conflict. **Resolution selects a whole file**, including unrelated edits.
To keep the saved greeting and blue color, choose `base`.

```sh
crafleet files resolve plugins/Chat/config.yml --use base
crafleet files diff
```

`--use runtime` would take the server's copy, including the green color. Either choice records the current runtime version without writing to `runtime/`.
Choosing a missing side can accept a deletion. Retry the other files from the aborted capture.

Run `crafleet install` and inspect `crafleet deploy plan`. You can prepare the update while Java runs.
Use `install --frozen-lockfile` to require an up-to-date lock.
Deploy with a managed start or restart, or use `deploy apply` with Java stopped.
Crafleet rechecks the inputs and rejects changes made after preparation.

## Local configuration from examples

To give each host a local address while sharing the remaining defaults, add a mapping to `crafleet.yaml`.

```yaml
files:
    defaults:
        plugins/Chat/hosts.yml: files/plugins/Chat/hosts.example.yml
```

1. Commit the mapping and `files/plugins/Chat/hosts.example.yml`. The key is the runtime-relative destination. The value is a project-relative example in the same structured format.
2. Add `/files/plugins/Chat/hosts.yml` to `.gitignore`. Crafleet excludes the example itself from deployment and capture.
3. Run `crafleet install --dry-run` to preview generation without writing local files or history. Run `crafleet install` to create the missing saved file.
4. Edit `files/plugins/Chat/hosts.yml` locally, then run `crafleet install` again to prepare those edits. Review the pending deployment.

On the first install, Crafleet preserves any existing local file and records the example as a baseline.
Later installs compare the old example, the new example and your local file.
Untouched values follow new defaults, including removals. Local additions, edits and deletions survive conflicting defaults. Each array counts as one value.
Keep the private history at `.crafleet/file-defaults.json` with the project and out of Git.
Generated files and their history share the installation transaction. If interrupted, [recover](#recovery) before retrying.

## Secrets and formats

Paper's [management credential](#paper-management-credentials) has built-in handling.
Register other credentials before capturing their files. Never commit the private store, runtime data or extracted backups.

### Register other credentials

Set `MINECRAFT_DB_PASSWORD` on the server host and declare its name in `crafleet.yaml`.

```yaml
secrets:
    DATABASE_PASSWORD:
        env: MINECRAFT_DB_PASSWORD
```

A private `file` reference also works. Crafleet does not load `.env` files.
Supply the referenced value on every deployment host.

For a new file, [capture with `--initial --include`](#start-with-one-file) after checking where the credential belongs.
Look for `${secret:DATABASE_PASSWORD}` in the saved text. Crafleet fills in the value at deployment.
An exact-path capture without a previous template can fail with `SECRET_LOCATION`.
If a tracked file reports this error, check locally whether the secret changed or moved before retrying.

Known unregistered server secrets are rejected. Review plugin fields and examples yourself.
Runtime and extracted data can contain plaintext. Binary files receive no redaction.

### Paper management credentials

Before starting Paper 1.21.9 or newer, Crafleet generates a cryptographically random 40-character alphanumeric `management-server-secret` for a missing or blank property, or adopts an existing valid key.
It keeps the key in the owner-only `.crafleet/secrets/management-server.txt` and supplies it to runtime. The management API remains disabled unless separately enabled.
Capture uses `${secret:crafleet.management-server}` in saved files and metadata. No separate declaration is needed.
Explicit environment or file references take precedence. Inspection and previews never create this private file.

A new host can adopt a valid key from a restored runtime. If a restored or edited key differs from the stored key, Crafleet refuses to overwrite either. Reconcile the values locally before restarting.

### Text and binary changes

YAML, JSON, properties and TOML support semantic merging and local defaults.
Unchanged text retains formatting. Modified TOML loses comments. Crafleet does not run a source formatter on managed files.
The default text limit is 4 MiB. See [file size settings](https://github.com/sya-ri/crafleet/blob/master/docs/settings.md#file-size-limits) for declaration and tracking limits.

Compare binary hashes as well as the previous, saved and runtime sizes in `files diff`. Equal sizes can hide different bytes.
Divergent binary edits conflict as whole files. Leave private objects in `.crafleet/file-objects/` intact and out of Git.
Format 3 snapshots carry the objects and comparison baselines needed by active files independently of `backup.artifacts`.
Restore verifies and repopulates the store. Formats 1 and 2 remain readable.

## Migrate legacy projects

Upgrade all CLI installations and long-running supervisors first. Check that `files/` is unused and that the project has no mixed declarations.
Review the preview before running the last command.

```sh
crafleet stop
crafleet files migrate --from config --dry-run
crafleet files migrate --from config
```

Expect `config/` to become `files/` and `config.files` to become `files.patterns`.
File bytes, secret references, observations, active and pending identities, runtime data and resolved artifacts are preserved.
If downtime is unavailable, `files migrate --from config --force` changes only the saved layout and management metadata while running.
Restart long-running management tools as needed. See [the removal schedule](../DEPRECATION.md).

## Recovery

For capture and installation recovery, verify Java is stopped.
For a [recovery group](https://github.com/sya-ri/crafleet/blob/master/docs/recovery.md#preview-ordinary-recovery), select every member at the workspace root for preview and execution.

- **Interrupted capture.** Run `crafleet recover --dry-run --json`. The text summary can miss file-only recovery. Check `result[].files.recovered` and look for `files.action` equal to `finish-capture` or `rollback-capture`. If that matches the intended recovery, repeat without `--dry-run`.
- **Interrupted creation of local defaults.** Follow [installation recovery](https://github.com/sya-ri/crafleet/blob/master/docs/recovery.md#preview-ordinary-recovery) to recover the saved files and defaults history together.
- **Interrupted migration.** Repeat `files migrate --from config` to resume or add `--rollback` to reverse it. Both support `--dry-run`. Repeating a completed migration has no effect.
- **Stale lock.** Verify all recorded owners have exited, then preview `recover --unlock --dry-run`. `recover --unlock` cleans eligible locks and continues with ordinary recovery. Resume migrations separately.

Keep journals and lock directories intact. Investigate unknown process ownership, unsafe paths or external edits before retrying.
For a world and database that must agree, use [snapshot recovery](https://github.com/sya-ri/crafleet/blob/master/docs/backups.md#restore-a-snapshot).
