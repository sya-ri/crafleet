# Deprecations

| Old interface | Migration | Removal |
| --- | --- | --- |
| `config/`, `config.files` or `config` commands | [Migrate to managed files](#legacy-configuration-management) | 0.6.0 |
| Java timeouts in seconds or `PI_TUI_ESC_TIMEOUT` | [Convert the settings](#runtime-settings-compatibility-inputs) | No version scheduled |

## Runtime settings compatibility inputs

Crafleet deprecated these inputs when it introduced configurable runtime settings.
It still accepts them and leaves existing configuration files untouched.

| Old input | Replacement | Units |
| --- | --- | --- |
| `java.startupTimeout` | `settings.runtime.startupTimeoutMs` | Convert seconds to milliseconds |
| `java.stopTimeout` | `settings.runtime.stopTimeoutMs` | Convert seconds to milliseconds |
| `PI_TUI_ESC_TIMEOUT` | `CRAFLEET_SETTINGS_CONSOLE_ESCAPE_TIMEOUT_MS` or `settings.console.escapeTimeoutMs` | Milliseconds unchanged |

For example, replace `java: {startupTimeout: 180, stopTimeout: 120}` with the following settings.

```yaml
settings:
    runtime:
        startupTimeoutMs: 180000
        stopTimeoutMs: 120000
```

Replace `PI_TUI_ESC_TIMEOUT=100` with `CRAFLEET_SETTINGS_CONSOLE_ESCAPE_TIMEOUT_MS=100`.
Use the integer `-1` only for limits that [support unlimited values](https://github.com/sya-ri/crafleet/blob/master/docs/settings.md#unlimited-values).

The old Java keys still count as project settings and the old environment variable still counts as an environment override.
The new name wins within the same layer.
See [settings precedence and restart requirements](https://github.com/sya-ri/crafleet/blob/master/docs/settings.md#precedence) for changes that span layers.

Reading an old key triggers one warning per command on stderr, even when a new value overrides it.
Warnings omit the values and leave JSON on stdout intact.

## Legacy configuration management

Crafleet deprecated `config` in 0.4.0.
Unmigrated projects can keep using it through 0.5.x, with warnings on stderr and valid JSON on stdout.
The ordinary commands and declarations below are scheduled for removal in 0.6.0.

| Old interface | Replacement |
| --- | --- |
| `config/` saved tree | `files/` |
| `config.files` declaration | `files.patterns` |
| `config list / track / untrack / diff / capture / resolve` | The corresponding `files` subcommands |

New and migrated projects use `files`.
On a migrated project, the old commands print their replacements and exit without making changes.

Upgrade every CLI installation and supervisor first.
If possible, stop the server before you [preview and run the migration](docs/files.md#migrate-legacy-projects).
If the server must stay online, `files migrate --from config --force` can migrate a normally running project.

While the server is running, tracking, capture and conflict resolution also require `--force`, even under `config`.
Untracking leaves runtime files in place and needs no force flag.

After removal, you can still migrate a project, recover an interrupted migration and restore snapshots in formats 1 and 2.
Restore still converts legacy installation metadata.
The removal leaves saved files, runtime data and backups intact.
