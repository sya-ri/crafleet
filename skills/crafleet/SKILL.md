---
name: crafleet
description: "Operate Paper and Velocity projects managed by Crafleet: setup, artifacts, files, backups, and recovery. Use for crafleet.yaml or crafleet-workspace.yaml; not for unmanaged servers or OS service setup."
license: MIT
---

# Crafleet

Run the CLI on the server host.
Locate `crafleet.yaml` or `crafleet-workspace.yaml` and select the authorized projects explicitly with `-C`, `--filter` or `-r`.

## Before changing a server

Compare `status`, `validate` and `deploy plan`.
Use JSON results for automation, `--help --json` for the installed version's options and supported dry runs for previews.
`doctor --json` is read-only. Interactive `doctor` may offer to install shell completion.

A direct request authorizes the specified operation, including its stated downtime or restoration.
Ask only about consequential actions outside that scope.
Never infer fresh Minecraft EULA acceptance or add `--yes` to suppress an unknown prompt.

## Working model

- `crafleet.yaml` and saved `files/` describe the desired installation. The lock pins the resolved artifacts.
- `install` and artifact changes prepare a pending installation. Running JARs stay in place.
- `start`, `run` and `restart` can apply pending changes. Use `--active` to launch what is already deployed. Automatic update backups require `backup.repository`. A configured backup failure blocks deployment.
- `stop` records that the server should stay stopped. `supervise` respects that intent and waits during maintenance. Shutting down the supervisor preserves intent for its next start.
- Before tracking a legacy `config/` project, check the migration steps. With Java running, untracking is allowed but tracking, capture, resolution and migration require `--force`. Live reads can miss unsaved changes or span inconsistent file versions.

Before applying settings to a running server, read [deployment and downtime](references/safety-and-recovery.md#deployment-and-downtime).
Live `deploy apply --force` accepts only structured settings with unchanged JARs and launch settings.
It saves the previous settings in place of a cold backup and leaves Java running.
The new files on disk may still need a restart or a supported reload.

## Task references

Load only the reference needed for the operation.

| Task | Reference |
| --- | --- |
| Declarations, sources, files, secrets, or backup selection | [Project files](references/project-files.md) |
| Choose commands and inspect outcomes | [Operations](references/operations.md) |
| Consent or downtime | [Consent](references/safety-and-recovery.md#consent) and [deployment](references/safety-and-recovery.md#deployment-and-downtime) |
| Interrupted operation or a stale lock | [Recovery](references/safety-and-recovery.md#interrupted-operations) |
| Restore or prune | [Repository checks](references/safety-and-recovery.md#files-and-repositories) and [database recovery](references/safety-and-recovery.md#databases) |

Let Crafleet manage locks, journals, installations, JARs and backup metadata.
SSH connections, Java installation, OS services and Git operations are separate tasks.

Report the selected projects, process state, active and pending installations, snapshot IDs and unresolved errors.
Preserve error codes and recovery hints.
Distinguish a preview or a submitted command from a verified outcome.
