# Crafleet documentation

[Create a Paper server or Velocity proxy](getting-started.md) or [import a stopped server](operations.md#import-a-stopped-server) into a separate directory.

These guides track the development branch.
The [changelog](../CHANGELOG.md) marks unreleased changes.
For the options in your installed version, run `crafleet <command> --help`.

## Run a server

- [Check server status](operations.md#inspect-a-server-before-maintenance) and [follow the logs](operations.md#log-display).
- [Connect to the console](console.md), recall commands and [enable Tab completion](console.md#installation).
- [Choose a plugin source](operations.md#plugin-sources) and [prepare an update](operations.md#check-and-update-a-plugin).
- [Apply a pending update or defer it until a later restart](operations.md#choose-a-deployment-window).
- [Restart a server automatically after a crash](operations.md#supervision).

A [workspace](workspaces.md) groups projects on one host.
You can [select a subset of servers](workspaces.md#select-projects), [review their updates](workspaces.md#review-updates-across-projects) or [restart servers that share data](workspaces.md#shared-recovery-groups).

## Manage files and data

The [project layout](getting-started.md#project-layout) shows which files belong in Git.
Check [how Crafleet handles secrets](files.md#secrets-and-formats) before saving server-generated files.

- [Capture selected files](files.md#select-and-capture-files) and [review the diff](files.md#review-differences).
- [Apply settings while the server is running](operations.md#running-settings-deployment).
- [Share configuration defaults across hosts](files.md#local-configuration-from-examples).
- [Migrate a legacy `config/` directory](files.md#migrate-legacy-projects) before [support ends](../DEPRECATION.md#legacy-configuration-management).

## Backups and recovery

- [Back up worlds, plugins and databases](backups.md)
- [Configure PostgreSQL backups](postgresql-backup.md)
- [Preview and restore a snapshot](backups.md#restore-a-snapshot)

## Troubleshooting

| Symptom | Where to check |
| --- | --- |
| `BUSY` or `RECOVERY_REQUIRED` | [Identify the interrupted operation](recovery.md) before retrying. |
| A plugin is up to date but players still see the old version | [Compare the locked, pending and running versions](deployments.md#why-the-versions-can-differ). |
| A setting has an unexpected value | [Check which flag, environment variable or file takes precedence](settings.md#precedence). |
| Tab gives no suggestions in the server console | [Check addon support](console.md#support) and [diagnose the connection](console.md#troubleshooting). |
| Tab gives no suggestions for `crafleet` in the shell | [Set up shell completion](operations.md#diagnostics-and-completion). |

## Reference

- [Runtime settings and defaults](settings.md)
- [JSON output, exit codes and unattended operation](automation.md)
- [Deprecated options and replacements](../DEPRECATION.md)

## Work on Crafleet

- [Contributing](../CONTRIBUTING.md)
- [CLI development and packaging](development.md)
- [Addon development](../addons/README.md)
- [Real-server fixtures](../tests/fixtures/README.md)
- [Release procedure](releasing.md)

For AI-assisted server maintenance, [review the Crafleet skill](../skills/crafleet/SKILL.md) and its [installation instructions](development.md#use-the-crafleet-skill).
