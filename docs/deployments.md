# How changes reach a server

A plugin check can say **up to date** while players are still using the previous version.
The check compares the provider's release with the project's lock.
The server keeps running the installation it started with until a deployment and a new launch bring those versions together.

This separation lets an operator download and verify an update during the day, then spend the maintenance window on shutdown, backup, placement and startup.

## Four views of a project

| View | Question it answers | Evidence |
| --- | --- | --- |
| Desired | Which sources, launch options and saved files did the operator choose? | `crafleet.yaml` and `files/` |
| Locked | Which exact artifacts did Crafleet resolve for the declarations? | The project's entry in `crafleet-lock.yaml`, including versions and SHA-256 hashes |
| Pending | What installation is prepared for the next deployment? | The pending ID in `crafleet deploy plan` and the pending versions in `crafleet plugins` and `crafleet server` |
| Active | What installation has Crafleet deployed to disk? | The active ID in `crafleet deploy plan` and the active versions in the two inventories |

For a running server, there is one more question. **Which installation launched this Java process?**
The runner reports that ID in `crafleet status --json` as `activeId`.
A stopped server can still have an active installation on disk.
A running server can report a different ID after a [live settings change](#why-a-running-server-can-still-use-old-settings).

The [project layout](getting-started.md#project-layout) explains which inputs can travel through Git and which records stay on the host.

## Why the versions can differ

Imagine a project with one plugin, Example. Version 1.0 is running when the provider publishes 2.0.
Each row shows the plugin version after a successful operation on that project.

| Operation | Locked | Pending | Active on disk | Loaded at launch |
| --- | --- | --- | --- | --- |
| `plugins check Example` reports 2.0 | 1.0 | — | 1.0 | 1.0 |
| `plugins update Example` prepares 2.0 | 2.0 | 2.0 | 1.0 | 1.0 |
| `restart --active` defers the update | 2.0 | 2.0 | 1.0 | 1.0 |
| `restart` applies it | 2.0 | — | 2.0 | 2.0 |

After the second row, another check can already say **up to date**.
The comparison uses the resolved source in the lock, including the provider's version or build.
Crafleet treats provider versions as labels. An available update means the eligible source differs from the lock or the lock entry is missing.
It makes no promise about numerical order or compatibility with a particular world.

### Why another install can bring an update back

Each project has room for one pending installation.
Preparation considers the whole project, including managed files, even when the command names one plugin.
The plugin selector controls which existing resolution to refresh.
Other declarations that changed since the last install can also affect the result.

An ordinary `install` reuses a matching request's locked artifact, even if the declaration originally asked for `latest`.
A provider publishing a new build does not itself rewrite the lock.
An explicit update requests a fresh resolution.
For a local JAR, this distinction lets a build directory change without silently replacing a deployed plugin.

`deploy discard` clears the pending installation and leaves the desired inputs and lock intact.
In the example, discarding after the second row leaves 2.0 locked and 1.0 active.
A later install can therefore prepare 2.0 again.

### Why a pending ID can stay the same

Crafleet compares the resolved lock, server and Java settings, secret references and managed file contents with the active installation.
When they match, there is nothing to deploy.
When they match an existing pending installation instead, Crafleet can keep its ID and refresh the file observations used to detect later edits.
A repeated ID alone cannot tell you whether runtime files changed between preparations.

## What happens during a restart

For a standalone project with a pending update, Crafleet first checks the selected installation, Java, the existing JARs, runtime space and any required backup destination.
It obtains missing artifacts before requesting a graceful shutdown.
After Java exits, it rechecks managed files, takes the configured cold backup, places the prepared files and records the new active installation.
It then starts Java and waits for readiness.

The point of failure matters.

- A failed prerequisite check can leave the old server running.
- A file conflict or backup failure after shutdown leaves the server stopped with the update unapplied.
- An interruption during placement leaves a journal. [Recovery](recovery.md) can undo incomplete writes or finish recording a deployment that already reached its applied phase.
- Java can fail to become ready after the new installation becomes active. A plugin may already have migrated a world or database by then. Replacing one JAR cannot undo those writes.

Without `backup.repository`, the automatic snapshot step is skipped.
A configured repository protects existing data during ordinary updates, but simply relaunching the active installation skips this step.
[Explicit snapshots](backups.md#create-a-cold-backup) are independent of deployment.
Shared writers need a [recovery group](workspaces.md#shared-recovery-groups) so their files and databases can be restored together.

## Why a running server can still use old settings

Consider a plugin that reads its greeting only at startup.
A live deployment can write a new greeting to disk and advance the active ID while the plugin continues to send the old greeting.
The same process can even write its old value back during a save.
The deployment plan reports activation as `unconfirmed` because Crafleet cannot observe the plugin's in-memory settings.
That remains true after a manual reload.

The same boundary applies in the other direction.
[Capturing a file](files.md) saves what the server has written to disk.
It cannot include unsaved changes held by Java.
The private copies retained for a live deployment cover only the affected settings, so they cannot replace a world or database backup.

For the operational choices, see [when to deploy an update](operations.md#choose-a-deployment-window) and [how to apply settings while running](operations.md#running-settings-deployment).
