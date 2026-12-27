# Managed files and secrets

In a [Crafleet project](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#project-layout), `files/` holds a reviewed copy of selected settings, worlds, plugin data and assets.
Java reads and writes the corresponding files in `runtime/`.
Crafleet remembers what it last saw on disk so it can merge the server's changes with yours.

| Goal | Choose |
| --- | --- |
| Learn on a disposable project | [Capture a sample file offline](https://github.com/sya-ri/crafleet/blob/master/docs/first-project.md) |
| Save changes made by the server | [Capture selected files](#select-and-capture-files) |
| Send a saved edit to the server | [Review differences and prepare a deployment](#review-differences) |
| Give each host its own settings | [Generate local files from examples](#local-configuration-from-examples) |
| Keep a recoverable world and database together | [Create a cold backup](https://github.com/sya-ri/crafleet/blob/master/docs/backups.md#create-a-cold-backup) |

Work in one project. [Migrate legacy projects](#migrate-legacy-projects) and [register credentials](#secrets-and-formats) before capturing real data.

## Select and capture files

### Start with one file

Stop the server and other writers for a consistent read. File commands never stop Java for you.
Suppose a plugin has created `runtime/plugins/Chat/config.yml`. Use its runtime-relative path in commands.

```sh
crafleet files list
crafleet files list --candidates
crafleet files capture --initial --include plugins/Chat/config.yml --dry-run
```

The first list shows managed files. The second shows unmanaged candidates without printing their contents.
Built-in discovery skips arbitrary plugin YAML, so the preview explicitly includes this file.
If it is missing from the preview, check the path and [discovery rules](#set-discovery-and-comparison-rules).
After confirming only the intended file appears, save it.

```sh
crafleet files capture --initial --include plugins/Chat/config.yml
crafleet files diff
```

Expect `files/plugins/Chat/config.yml` and an `unchanged` comparison. Inspect the saved copy for sensitive data before committing it.
Capture leaves runtime alone. For later captures use `crafleet files capture plugins/Chat/config.yml`.

### Choose the scope

| Command or option | What it selects or changes |
| --- | --- |
| `files capture` | All managed files. A missing runtime file can propagate a deletion. |
| `files capture <paths...>` | Only the named paths. New paths become managed. For a first capture with credentials, follow [the initial capture example](#start-with-one-file). |
| `--initial` | Also discover new candidates. Built-in Paper discovery includes server, world and access settings. Velocity starts with `velocity.toml`. |
| `--include-bans` | Include standard ban lists in initial discovery. |
| `--include <glob>` | Limit capture to matching paths. Repeat to apply ordered rules. With `--initial` this can discover beyond built-in defaults, within any explicitly declared patterns. |
| `--keep-missing` | Skip selected paths missing from runtime and retain their saved copies. |
| `files track <paths...>` | Begin tracking. Keep an existing saved copy or create one from runtime if absent. Tracking again preserves the previous observation. |
| `files untrack <paths...>` | After confirmation, remove saved copies and observations. Keep the runtime files. |

For example, preview just the plugin's progress files. Quote the glob to pass it intact to Crafleet.

```sh
crafleet files capture --initial --include 'plugins/Chat/progress/**/*.yml' --keep-missing --dry-run
```

### Set discovery and comparison rules

In `crafleet.yaml`, omit `files.patterns` to keep built-in discovery.
A list replaces the defaults, and `[]` disables new-file discovery.
Changing discovery rules leaves already managed files tracked.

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

Use case-sensitive paths with `/` separators, relative to `runtime/`. Patterns also match hidden files.
Use `*`, `**`, `?` and character classes. Absolute paths, parent traversal, regular expressions, braces and extglobs are unsupported.
Choose narrow roots to stay within discovery limits. Discovery never follows symlink targets. Use artifact commands for JARs.

Keep `server.properties`, `config/paper-global.yml`, `eula.txt` and destinations in `files.defaults` out of copy rules.
Switching into or out of `copy` reuses the previous comparison by matching bytes.
The first deployment journal after switching can still contain the old text snapshots.
If it exceeds `state.maxDeployJournalBytes`, raise that limit with `--set state.maxDeployJournalBytes=<bytes>` for the transition. Subsequent copy observations use hashes.

### If the server must stay online

Listing, comparison, untracking and previews can run without `--force`.
Tracking, capture, resolution and migration require `--force` while running. The same rules apply to legacy `config` commands where available.
Starting, stopping and unknown states still block changes.

A live capture such as `crafleet files capture server.properties --force` reads what has reached disk.
Unsaved data can be missing and different files can represent different moments.
Detected concurrent edits still abort capture or resolution.
To write settings to a running server, follow the separate [live deployment procedure](https://github.com/sya-ri/crafleet/blob/master/docs/operations.md#running-settings-deployment).

## Review differences

Run `crafleet files diff`. Compare the saved file (`base`), previous observation and current runtime file.

| Report | Meaning | Next action |
| --- | --- | --- |
| `unchanged` | The comparison found no edits. | Continue with other files. |
| `base changed` | The saved copy changed. | Review the saved edit before preparing it for deployment. |
| `runtime changed` | The server's copy changed. | Preview a capture if you want to save that change. |
| Both changed, no conflicts | The edits can be combined. | Capture the path and inspect the merged saved file. |
| One or more conflicts | At least one edit requires a decision. | Review both copies before choosing a side. |

Suppose the plugin changes a greeting while you edit its color in Git.

| YAML key | Last observation | Saved | Runtime | Saved after capture |
| --- | --- | --- | --- | --- |
| `greeting` | Welcome | Welcome | Hello | Hello |
| `color` | yellow | blue | yellow | blue |

The diff still says `base changed` because the server still has yellow on disk.
If the server now changes the color to green, the next capture conflicts and saves **none** of the selected files (exit code `3`).

To keep the reviewed blue version, choose the saved **file** and check the result.

```sh
crafleet files resolve plugins/Chat/config.yml --use base
crafleet files diff
```

Use `--use runtime` to take the server's entire version instead. Either choice records the runtime observation without writing to runtime.
Choosing a missing side can accept deletion. Retry any other files from the aborted capture.

When the saved changes are ready, run `crafleet install` and inspect `crafleet deploy plan`. You can prepare this update while Java runs.
Use `install --frozen-lockfile` when artifact resolution must use an up-to-date lock.
Deploy with a managed start or restart, or use `deploy apply` with Java stopped.
Deployment rechecks the inputs and rejects changes made after preparation.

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

Set the environment variable on the server host and declare its name in `crafleet.yaml`.

```yaml
secrets:
    DATABASE_PASSWORD:
        env: MINECRAFT_DB_PASSWORD
```

A private `file` reference also works. Crafleet does not load `.env` files.
Supply the referenced value on every deployment host.

Verify where the credential belongs before [initial capture](#start-with-one-file).
Check for `${secret:DATABASE_PASSWORD}` in the saved text. Crafleet resolves the reference on deployment.
An exact-path capture without a previous template can fail with `SECRET_LOCATION`.
On a tracked file, investigate a changed or moved secret locally before retrying.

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
