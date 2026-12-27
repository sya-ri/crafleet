<div class="intro">

# Crafleet

Run Paper servers and Velocity proxies from the command line.
Keep configuration in Git and prepare plugin updates while players are online.

- [Create a server](getting-started.md)
- [Import a server](getting-started.md#import-a-stopped-server)

</div>

## Common tasks

- [Update a plugin](operations.md#check-and-update-a-plugin) and [choose when to restart](operations.md#choose-a-deployment-window).
- [Open the server console](console.md) to run a command or [follow the logs](operations.md#log-display) from your shell.
- [Save configuration files](files.md#select-and-capture-files), [review changes](files.md#review-differences) and [apply settings while Java is running](operations.md#running-settings-deployment).
- [Manage several servers](workspaces.md) on one host or [restart a group that shares data](workspaces.md#shared-recovery-groups).
- [Back up a world and its databases](backups.md), [configure PostgreSQL](postgresql-backup.md) or [restore a snapshot](backups.md#restore-a-snapshot).

## Troubleshooting

| Symptom | Where to look |
| --- | --- |
| An operation fails with `BUSY` or `RECOVERY_REQUIRED` | [Identify the interrupted operation](recovery.md) before retrying. |
| Players still see the old plugin version | [Compare the locked, pending and running versions](deployments.md#why-the-versions-can-differ). |
| A setting has an unexpected value | [Find the flag, environment variable or file that supplied it](settings.md#precedence). |
| Tab gives no suggestions in the server console | [Check addon support](console.md#support) and [diagnose the connection](console.md#troubleshooting). |
| Tab gives no suggestions for `crafleet` in the shell | [Set up shell completion](operations.md#diagnostics-and-completion). |

## Reference

These guides follow the development branch.
The [changelog](../CHANGELOG.md) identifies unreleased features and links to upgrade notes for each version.
For the options in your installed CLI, run `crafleet <command> --help`.

- [Runtime settings and defaults](settings.md#catalog)
- [JSON output, exit codes and unattended operation](automation.md)
- [Deprecated options and replacements](../DEPRECATION.md)

## Work on Crafleet

[Contributing](../CONTRIBUTING.md) covers the local setup.
For changes to the CLI, follow the [development checks](development.md) and [release procedure](releasing.md).
The [addon guide](../addons/README.md) explains how to build and test plugins against the [server fixtures](../tests/fixtures/README.md).

For AI-assisted server maintenance, see the [Crafleet skill](../skills/crafleet/SKILL.md) and [installation instructions](development.md#use-the-crafleet-skill).
