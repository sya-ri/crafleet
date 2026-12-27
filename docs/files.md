# Managed files and secrets

Java reads and writes `runtime/`. Crafleet keeps the copies you review and edit in `files/` at the same relative paths.
Capture brings changes from the server into `files/`. An install prepares your saved edits for [deployment back to the server](#deploy-the-saved-edit).

## Select and capture files

### Start with one file

Work in a single [project](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#project-layout).
If it still uses `config/`, [migrate it](#migrate-legacy-projects) first.
For a file containing credentials, [register the secrets](#register-other-credentials) before reading it into `files/`.
Paper's [management key](#paper-management-credentials) is handled automatically.

Suppose a plugin has written `runtime/plugins/Chat/config.yml`.
Stop Java and other writers for a consistent read. File commands never stop them for you.
If you need a world and a database from the same point in time, [take a cold backup](https://github.com/sya-ri/crafleet/blob/master/docs/backups.md#create-a-cold-backup).

Run these commands using the path relative to `runtime/`.

```sh
crafleet files list
crafleet files list --candidates
crafleet files capture --initial --include plugins/Chat/config.yml --dry-run
```

The first list shows managed files. The second shows discoverable new files without printing their contents.
The built-in rules skip arbitrary plugin YAML, so the file can be absent from **both** lists and still appear in the explicit preview.
If the preview misses it too, check the path and [declared patterns](#set-discovery-and-comparison-rules).

When the preview selects only `plugins/Chat/config.yml`, save the file.

```sh
crafleet files capture --initial --include plugins/Chat/config.yml
crafleet files diff
```

Open `files/plugins/Chat/config.yml`. Check that credentials appear as references before committing anything.
Expect `unchanged` for the new file. For later captures, use `crafleet files capture plugins/Chat/config.yml`.
To include other paths or keep missing files, [choose the capture scope](#choose-the-scope).

### If the server must stay online

You can list, compare, untrack and preview files while Java runs.
Tracking, capture, conflict resolution and migration require `--force` while running. The same rules apply to legacy `config` commands where available.
Starting, stopping and unknown states still block changes.

`crafleet files capture server.properties --force` reads only what Java has written to disk.
A live capture can miss unsaved data, and files can reflect different moments. If Crafleet detects a concurrent edit, it aborts capture or resolution.
To write settings to a running server, follow the separate [live deployment procedure](https://github.com/sya-ri/crafleet/blob/master/docs/operations.md#running-settings-deployment).

## Review differences

`crafleet files diff` compares both copies with the last version Crafleet observed on disk.

| Finding | Next step |
| --- | --- |
| `unchanged` | Neither side needs an update. |
| `runtime changed` | Inspect the server edit, then preview `crafleet files capture plugins/Chat/config.yml --dry-run` before saving it. |
| `base changed` | Check the edit in `files/` and [prepare it for deployment](#deploy-the-saved-edit). |
| Changes on both sides | Preview a capture. Inspect the merged file after saving it or resolve any conflicts. |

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

### Deploy the saved edit

In a project with a reviewed, current artifact lock, prepare the edited file and check the plan.
You can do this while Java runs.

```sh
crafleet install --frozen-lockfile
crafleet deploy plan
```

If you need to resolve new artifact declarations, review `crafleet install --dry-run` before using `crafleet install` instead.
The plan lists **all** pending managed files. Check for `plugins/Chat/config.yml` and note the pending ID.
If the prepared installation already matches the active one, there may be no pending entry.

For a standalone server, use `crafleet restart` if running, `crafleet start` to launch from stopped or `crafleet deploy apply` to apply while staying stopped.
For a group, [select every writer](https://github.com/sya-ri/crafleet/blob/master/docs/workspaces.md#shared-recovery-groups) for deployment.
A configured `backup.repository` makes the cold backup mandatory when replacing an existing installation. Without one, Crafleet skips it.

Run `crafleet deploy plan` again. The reviewed ID should now be active, with no pending entry.
Check the affected file with `crafleet files diff`.
If the inputs changed after preparation, inspect both copies and resolve the differences before preparing a new installation.

## Choose the scope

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

Keep journals, lock directories and partially written files intact.
Check `crafleet status` and investigate unknown process ownership, unsafe paths or external edits before retrying.

For an interrupted capture or install, stop Java on every affected project.
Run `crafleet recover --dry-run --json`. For a [recovery group](https://github.com/sya-ri/crafleet/blob/master/docs/recovery.md#preview-ordinary-recovery), select every member at the workspace root for both preview and execution.

- **Capture.** Look for `files.recovered` and `files.action` on the project's row in `result`.
  The text summary can miss file-only recovery.
  `finish-capture` completes the saved change and `rollback-capture` restores the previous copies.
- **Local defaults.** Inspect the proposed [installation recovery](https://github.com/sya-ri/crafleet/blob/master/docs/recovery.md#preview-ordinary-recovery) so the generated files and their comparison history recover together.
- **Stale lock.** Verify the recorded owners have exited, then add `--unlock` to the preview.
  On execution, this clears eligible locks and continues with ordinary recovery.

If the plan matches your intent, repeat the same command without `--dry-run` and recheck `crafleet files diff`.

**Migration uses a separate command.** Repeat `files migrate --from config` to resume or add `--rollback` to reverse an interruption.
Both support `--dry-run`. Repeating a completed migration has no effect.

For a world and database that must agree, use [snapshot recovery](https://github.com/sya-ri/crafleet/blob/master/docs/backups.md#restore-a-snapshot).
