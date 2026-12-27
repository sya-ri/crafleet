# Managed files and secrets

`files/` stores saved configuration, worlds, plugin data, and binary assets at the same relative paths as `runtime/`. JARs remain managed by artifact commands. Use `install` to prepare saved changes, then a managed start/restart or stopped `deploy apply` to deploy them.

For a project with a legacy `config/` directory, [migrate it first](#migrate-legacy-projects).
For a new project, [register secrets](#secrets-and-formats) before copying any runtime content.
The [offline exercise](https://github.com/sya-ri/crafleet/blob/master/docs/first-project.md) demonstrates a capture with sample data.

## Select and capture files

| Task | Direction | Running server |
| --- | --- | --- |
| List candidates or compare files | Read only | Allowed |
| Track, capture or resolve | Update saved files or observations | Requires `--force` |
| Untrack | Remove the saved copy and observation, leaving runtime alone | Allowed |
| Prepare with `install` | Saved files to pending installation | Allowed |

These file commands never stop Java automatically.
The same rules apply to the legacy `config` commands.

With `--force`, reads cannot include unsaved in-memory data or guarantee a consistent snapshot across files. Detected concurrent changes still abort capture or resolution. Saved-file changes do not modify runtime; run `install` and deploy them separately. For a consistent capture, stop the server and other applications writing selected data. Read-only commands and dry runs are available while running without `--force`.

```yaml
files:
    patterns:
        - server.properties
        - pattern: plugins/MyPlugin/config.yml
          mode: merge
        - pattern: plugins/MyPlugin/progress/**/*.yml
          mode: copy
        - world/**
        - server-icon.png
        - pattern: "**/session.lock"
          mode: exclude
```

The last matching entry controls both selection and mode. String globs still work alongside object entries.

| Mode | Behavior |
| --- | --- |
| `merge` | Use normal managed-file handling, including structured merging for supported formats. A plain string glob has the same behavior. |
| `copy` | Compare by hash and copy exact bytes. Changes on one side can be carried forward, and differing changes on both sides conflict. |
| `exclude` | Exclude the path from new-file discovery, like a `!` string rule. Existing managed files stay tracked. |

Use `copy` for generated data or assets that contain no credentials. Copy files skip structured parsing and secret substitution. Secret placeholders are rejected. Keep `server.properties`, `config/paper-global.yml`, `eula.txt`, and destinations listed under `files.defaults` under their normal handling. Adding or removing a copy rule reuses the previous comparison by matching bytes.

When converting an existing deployment, its previous text snapshots still belong to the first deployment journal. If that deployment reaches `state.maxDeployJournalBytes`, raise the limit for the migration using `--set state.maxDeployJournalBytes=<bytes>`. Subsequent observations for copy files store hashes.

Omitted `patterns` keeps standard configuration candidates; an explicit list replaces them, and `[]` disables new-file discovery. Rules are runtime-relative, case-sensitive, and include hidden files. They support `*`, `**`, `?`, character classes, and `!` exclusions; the last match wins. Use `/` separators without the `runtime/` prefix. Absolute paths, parent traversal, regex, braces, and extglobs are unsupported. JARs and symlink targets are excluded; narrow roots keep discovery within its bounds.

```sh
crafleet files list --candidates
crafleet files capture --initial --include 'plugins/MyPlugin/progress/**/*.yml' --keep-missing
crafleet files diff
crafleet install --frozen-lockfile
```

For a deliberate live capture, use `crafleet files capture server.properties --force`. To write prepared settings into a running server's files, see [running settings deployment](https://github.com/sya-ri/crafleet/blob/master/docs/operations.md#running-settings-deployment).

| Selection | Effect |
| --- | --- |
| `files list` | Show managed files. |
| `files list --candidates` | List new candidates without tracking or printing contents. |
| `capture <paths...>` | Capture exact runtime-relative paths and begin tracking them. |
| `capture` without paths | Capture managed files only. |
| `--initial` | Include new candidates; standard ban lists also need `--include-bans`. |
| Repeated `--include <glob>` | Limit managed and new paths. Explicit `files.patterns` still bounds discovery; without it, includes can discover beyond standard defaults. |
| `--keep-missing` | Retain saved files missing from runtime; otherwise deletions participate in comparison. |
| `untrack <paths...>` | Remove saved files and observations, retaining runtime files. |

## Review differences

Run `crafleet files diff` before resolving changes.
Crafleet compares the saved copy (`base`), the last observation and the current runtime file.
A conflict or concurrent edit aborts the complete capture.

- To keep the reviewed saved copy, use `crafleet files resolve <path> --use base`.
- To take the server's copy, use `crafleet files resolve <path> --use runtime`.

Check the diff again and run `crafleet install` after capture or saved-file edits.
Deployment rechecks runtime and refuses unreviewed changes.
Excluding a discovery pattern does not untrack a saved file.

## Local configuration from examples

Keep shared defaults in a tracked example and edit a Git-ignored local file:

```yaml
files:
    defaults:
        plugins/MyPlugin/hosts.yml: files/plugins/MyPlugin/hosts.example.yml
```

Keys are runtime-relative destinations; Crafleet saves the generated file under `files/`. Values are project-relative example paths with the same structured format (YAML, JSON, TOML, or properties). Add only the generated path, such as `/files/plugins/MyPlugin/hosts.yml`, to `.gitignore`. Keep the example and declaration committed. Declared examples are source inputs and are excluded from deployment and capture.

Run `crafleet install --dry-run` to preview, then `crafleet install` to create missing local files and prepare deployment. Edit `files/plugins/MyPlugin/hosts.yml` for local hostnames. Each install compares the previous example, your local file, and the current example: untouched values follow new defaults, local edits win, and arrays are single values. Unedited removed keys disappear; local additions, deletions, and changed values survive conflicting default changes. An existing file without comparison history is kept intact on its first install, which records the example for subsequent comparisons.

Install does not change runtime. Apply the pending installation with the existing stopped `crafleet deploy apply`, `crafleet start`, or `crafleet restart` flow. Comparison history is local to `.crafleet/file-defaults.json`; keep it with the project and do not commit it. Generated files and history share the installation transaction. After interruption, follow the [recovery procedure](#recovery) before retrying install. Preview writes neither local files nor history. Existing format and secret-reference rules also apply to examples.

## Secrets and formats

Crafleet automatically manages Paper's `management-server-secret`. Before starting Paper 1.21.9 or newer, it generates a cryptographically random 40-character alphanumeric value when the property is absent or blank, stores it in the owner-only `.crafleet/secrets/management-server.txt`, and writes it to runtime. Existing valid runtime values are adopted without rotation. This does not enable the management API.

Capture replaces this property with `${secret:crafleet.management-server}` in saved files and metadata. Deployments resolve that built-in reference automatically; no `secrets` entry or setup script is required. Inspection and dry-run commands never create the private file. Existing explicit file/environment references continue to work and take precedence.

Keep the private store with the project and do not commit it. If runtime unexpectedly differs from a stored key, Crafleet refuses to overwrite either value; inspect the change locally. A restored runtime containing the same key is reusable, and a new host can adopt the valid key from restored runtime. Restoring a different historical key requires reconciling the private store.

### Register other credentials

Register server and plugin credentials before capture. For example, set the environment variable on the host and declare its name in `crafleet.yaml`.

```yaml
secrets:
    DATABASE_PASSWORD:
        env: MINECRAFT_DB_PASSWORD
```

Captured text uses `${secret:NAME}`; Crafleet resolves it on deployment. It does not load `.env` files. Other known unregistered server secrets are rejected, but plugin secrets still require review. Runtime and restored data can contain plaintext; binary contents are opaque and are not redacted.

### Text and binary changes

YAML, JSON, properties and TOML use semantic merging.
The default managed text limit is 4 MiB. See [file size settings](https://github.com/sya-ri/crafleet/blob/master/docs/settings.md#file-size-limits) for the distinct declaration and tracking limits. Unchanged text retains formatting; comments in modified TOML are not preserved. Managed files are not passed through a source formatter.

Binary diffs report hashes and saved/previous/runtime sizes with a byte delta. Equal sizes can have different hashes. Divergent edits conflict as whole files. Private immutable objects live in `.crafleet/file-objects/`; do not edit, delete, or commit them. Format 3 backups embed required active objects and comparison baselines independently of `backup.artifacts`; restoration verifies and repopulates the store. Formats 1 and 2 remain readable.

## Migrate legacy projects

Upgrade every CLI and long-running supervisor before migration. Stopping the server remains the recommended workflow:

```sh
crafleet stop
crafleet files migrate --from config --dry-run
crafleet files migrate --from config
```

Migration moves `config/` to `files/` and converts `config.files` to `files.patterns`, preserving bytes, secret references, observations, and active/pending identities. Runtime and artifact resolutions stay unchanged. An existing destination or mixed declarations blocks migration. See [DEPRECATION.md](../DEPRECATION.md) for the removal schedule.

Use `files migrate --from config --force` to migrate while running. This changes the saved layout and management metadata only; update and restart long-running management tools as necessary. Dry runs need no force flag. Starting, stopping, and unknown process states still block mutations.

## Recovery

For interrupted capture or creation of local defaults, check that Java is stopped.
Preview `crafleet recover --dry-run` and review the plan before running `crafleet recover`.
For a [recovery group](https://github.com/sya-ri/crafleet/blob/master/docs/recovery.md#preview-ordinary-recovery), select every member from the workspace root for both commands.

Resume an interrupted migration with `files migrate --from config` or reverse it with `--rollback`. Both support `--dry-run`.
Repeating a completed migration has no effect.

If the CLI was forcibly terminated, verify the recorded owners have exited and preview `recover --unlock --dry-run` before `recover --unlock`.
This cleans up eligible stale locks and then runs ordinary recovery. Resume migration separately if applicable.
Unknown process state, unsafe paths or external edits block recovery. Keep journals and lock directories intact.

For coupled world/database restoration, use [snapshot recovery](https://github.com/sya-ri/crafleet/blob/master/docs/backups.md#restore-a-snapshot).
