# Crafleet documentation

Choose the task that matches the state of your server.
Use `crafleet <command> --help` to check what your installed CLI supports.
These guides follow the development branch. The [changelog](../CHANGELOG.md) identifies unreleased behavior.

## First use

| Starting point | What you will do |
| --- | --- |
| [Try Crafleet offline](first-project.md) | Save a sample file, edit the copy and see which side changed. |
| [Create a Paper or Velocity project](getting-started.md) | Check the host, install a server, inspect the deployment, open the console and stop safely. |
| [Import an existing server](operations.md#import-a-stopped-server) | Copy a stopped installation and check the new project before switching over. |

## Run a server

- **Check what is running.** [Inspect a server](operations.md#inspect-a-server-before-maintenance) or [follow its logs](operations.md#runtime).
- **Install a plugin or upgrade a build.** [Select the source](operations.md#plugin-sources), [check for updates](operations.md#check-and-update-a-plugin) and [choose a deployment window](operations.md#choose-a-deployment-window).
- **Keep the server available.** [Supervise an active installation](operations.md#supervision) or [restart a recovery group](workspaces.md#shared-recovery-groups).
- **Work across servers.** [Create a workspace](workspaces.md), [select projects](workspaces.md#select-projects) and [review updates](workspaces.md#review-updates-across-projects).
- **Complete a command.** Set up [shell completion](operations.md#diagnostics-and-completion) for the CLI or the [console addon](console.md#installation) for commands inside the server.

## Manage files and data

| I want to… | Start here |
| --- | --- |
| Decide what belongs in Git | [Project layout](getting-started.md#project-layout) and [secrets](files.md#secrets-and-formats) |
| Save a configuration change made by a server | [Capture selected files](files.md#select-and-capture-files) and [review differences](files.md#review-differences) |
| Apply edits while players are connected | [Check which settings qualify](operations.md#running-settings-deployment) |
| Share defaults across hosts | [Local configuration from examples](files.md#local-configuration-from-examples) |
| Retire the old `config/` directory | [Migration](files.md#migrate-legacy-projects) and [removal schedule](../DEPRECATION.md#legacy-configuration-management) |
| Protect worlds, artifacts and databases | [Plan a backup](backups.md) or [set up PostgreSQL](postgresql-backup.md) |
| Restore a known snapshot | [Extract and apply a backup](backups.md#restore-a-snapshot) |

## When something goes wrong

- **Console suggestions are missing.** Check [addon support](console.md#support) and [diagnose the connection](console.md#troubleshooting).
- **The CLI reports `BUSY` or `RECOVERY_REQUIRED`.** [Identify the interrupted operation](recovery.md) before attempting another change.
- **An update finished but the old version is running.** [How changes reach a server](deployments.md) explains the difference between preparing, deploying and activating a change.
- **A setting has an unexpected value.** Check the [precedence rules](settings.md#precedence) and inspect where the value came from.

## Look up a contract

- [Runtime settings](settings.md) lists keys, defaults, limits and restart requirements.
- [Automation](automation.md) describes JSON results, exit codes, confirmations and console sessions.
- [Deprecations](../DEPRECATION.md) lists compatibility aliases and replacements.
- [Release notes](../CHANGELOG.md) link to each version's installation and upgrade information.

## Work on Crafleet

Start with [Contributing](../CONTRIBUTING.md), then choose [CLI and packaging checks](development.md), [addon development](../addons/README.md), [real-server fixtures](../tests/fixtures/README.md) or [release preparation](releasing.md).

For an AI assistant operating a server project, see the [Crafleet skill](../skills/crafleet/SKILL.md) and [installation instructions](development.md#use-the-crafleet-skill).
