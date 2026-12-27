# How changes reach a server

A plugin update can finish successfully while players are still using the old version.
Crafleet keeps preparation separate from deployment so downloads and review can take place before downtime.

## Four views of a project

| View | What it represents | Where to inspect it |
| --- | --- | --- |
| Desired | Server and plugin choices in `crafleet.yaml` plus the saved content in `files/`. | The declaration and `crafleet files diff` |
| Locked | Exact artifact versions and hashes selected for those declarations. A lock can be missing or stale after an edit. | `crafleet-lock.yaml`, `crafleet server` and `crafleet plugins` |
| Pending | A prepared installation waiting to be applied. | `crafleet deploy plan` |
| Active | The installation deployed to disk. It can exist while Java is stopped. | `crafleet deploy plan` and the active ID in `crafleet status` |

The [project layout](../README.md#project-layout) separates the files you can review in Git from private operational data.

## Why the versions can differ

Suppose a server is running plugin A and its provider releases B.
A check reports B without changing the project.
An update selects B, records its exact bytes in the lock and prepares a pending installation.
A stays active until deployment.

A normal restart can apply B after checks, shutdown and a successful cold backup when configured.
If the backup fails after shutdown, the server stays stopped and the pending update is unapplied.
With no repository configured, there is no automatic backup.

Restarting with `--active` uses A and leaves B pending.
Discarding pending instead leaves the declaration and lock in place, so another install can prepare B again.
Neither choice restores world data changed by a plugin.
That requires a [consistent snapshot](backups.md#restore-a-snapshot).

## Why a running server can still use old settings

A [live settings deployment](operations.md#running-settings-deployment) can update structured files on disk while the existing Java process keeps its launch identity.
The process can keep using an older in-memory value or write it back later.
That is why the plan can show an updated installation and unconfirmed activation at the same time.

The same distinction works in reverse.
[Capturing a file](files.md#select-and-capture-files) saves what the server has written to disk.
A live capture cannot include unsaved changes held in memory.

For exact commands, see [artifact and deployment operations](operations.md#artifacts-and-deployment).
If a write was interrupted, [identify the recovery path](recovery.md) before preparing another installation.
