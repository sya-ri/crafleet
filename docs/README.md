# Crafleet documentation

Crafleet manages Paper and Velocity installations on the server host.
[Install the CLI](../README.md#install) or use `crafleet <command> --help` to see what your installed version supports.
These pages follow `master`. Check the [changelog](../CHANGELOG.md) for features marked **Unreleased**.

## Try it

- [Capture your first file](first-project.md) in an offline Velocity project. No Java process or server download is needed.
- [Start a Paper server](../README.md#start-a-server), connect to its console and shut it down.

## Run a server

| I want to… | Start here |
| --- | --- |
| Bring an existing server under management | [Import a stopped server](operations.md#import-a-stopped-server) |
| Choose a plugin and prepare an update | [Plugin sources](operations.md#plugin-sources) and [deployment commands](operations.md#artifacts-and-deployment) |
| Apply only settings while Java is running | [Check eligibility and preview the writes](operations.md#running-settings-deployment) |
| Operate several projects | [Workspace selection and recovery groups](operations.md#workspaces) |
| Start, stop or supervise Java | [Runtime controls](operations.md#runtime) and [supervision](operations.md#supervision) |
| Complete commands | [Shell setup](operations.md#diagnostics-and-completion) or [in-game server commands in the console](../addons/console/README.md#installation) |
| Save runtime changes | [Register secrets](files.md#secrets-and-formats), [select files](files.md#select-and-capture-files) and [review differences](files.md#review-differences) |
| Share defaults with local overrides | [Local configuration from examples](files.md#local-configuration-from-examples) |
| Move from `config/` to `files/` | [Migration](files.md#migrate-legacy-projects) and [removal schedule](../DEPRECATION.md#legacy-configuration-management) |

## Protect and recover data

| Situation | Procedure |
| --- | --- |
| First backup | [Register a repository](backups.md#register-a-repository) and [select files, JARs and databases](backups.md#select-data-and-artifacts) |
| Restore a world and its data | [Extract and apply a snapshot](backups.md#restore-a-snapshot) |
| PostgreSQL restore | [Credentials, staging and database replacement](postgresql-backup.md) |
| An operation stopped halfway | [Choose the recovery procedure](recovery.md) |
| Reclaim space | [Preview pruning](backups.md#pruning) |

## Understand an installation

[How changes reach a server](deployments.md) explains why editing a saved file, preparing a new installation, writing to disk and changing a running server can produce different results.

## Look up a contract

- [Project layout](../README.md#project-layout) describes which paths belong in Git.
- [Runtime settings](settings.md) lists keys, defaults, precedence, finite ranges and support for unlimited values.
- [Automation](automation.md) defines exit codes, JSON and streaming output, confirmation rules and console messages.
- [Console addon support](../addons/console/README.md#support) lists compatible server versions.
- [Changelog](../CHANGELOG.md) links each published version to its upgrade notes. [Deprecations](../DEPRECATION.md) maps older inputs to replacements.

## Work on Crafleet

[Contributing](../CONTRIBUTING.md) covers project setup and package boundaries.
Use [development checks](development.md) for the CLI and published files, [addon development](../addons/README.md) for Java, [server fixtures](../tests/fixtures/README.md) for end-to-end checks and [releasing](releasing.md) for publication.
The [Crafleet skill](../skills/crafleet/SKILL.md) guides agents operating an existing project.
