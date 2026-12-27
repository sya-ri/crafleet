# How changes reach a server

`crafleet plugins check` can say **up to date** while players are still using the previous version.
It compares the provider's release with the project's lock. Java keeps using the JARs it loaded at startup.
You can download and verify a new build while players are online, then [restart during maintenance](operations.md#choose-a-deployment-window).

## Four views of a project

| State | Where to look |
| --- | --- |
| Desired | `crafleet.yaml` specifies sources and launch options. [Saved files](getting-started.md#project-layout) live in `files/`. |
| Locked | The project's entry in `crafleet-lock.yaml` records the exact versions and SHA-256 hashes. |
| Pending | `Pending installation` in `crafleet deploy plan` identifies the build and files prepared for the next deployment. |
| Active | `Active installation` in the plan identifies the installation on disk, even when Java is stopped. |

Run `crafleet plugins` or `crafleet server` to compare locked, pending and active versions side by side.
For a running server, `activeId` in `crafleet status --json` identifies the installation that launched Java.
After a [live settings change](#why-a-running-server-can-still-use-old-settings), that ID can differ from the active ID on disk.

## Why the versions can differ

The server is running Example 1.0 when the plugin's author publishes 2.0.

| Operation | Locked | Pending | Active on disk | Loaded at launch |
| --- | --- | --- | --- | --- |
| `plugins check Example` reports 2.0 | 1.0 | — | 1.0 | 1.0 |
| `plugins update Example` prepares 2.0 | 2.0 | 2.0 | 1.0 | 1.0 |
| `restart --active` defers the update | 2.0 | 2.0 | 1.0 | 1.0 |
| `restart` applies it | 2.0 | — | 2.0 | 2.0 |

As soon as `plugins update Example` locks 2.0, a second check can say **up to date**.
Only the final restart in this example loads 2.0.

An update is available when the eligible source differs from the locked source or the lock entry is missing.
Providers can use arbitrary version labels. Check the release notes to confirm that the build is newer and compatible with your world.

### Why another install can bring an update back

If you run `deploy discard` just after `plugins update Example`, the pending installation disappears.
The declaration stays in place and the lock still pins 2.0. The next `install` can prepare 2.0 again while 1.0 remains active.

`install` reuses the locked artifact as long as the request still matches, even for `latest`.
Publishing another build or rebuilding a local JAR at the same path leaves that choice intact until you request an update.

Each project can have at most one pending installation. Naming a plugin in `plugins update` tells Crafleet which artifact to refresh.
It still prepares the entire project, so other edits to declarations or managed files can go live at the same restart.

### Why a pending ID can stay the same

Crafleet compares the lock, server and Java settings, secret references and managed file contents.
If they match the active installation, there is nothing to deploy.
If they match the pending installation, Crafleet keeps its ID and records the latest file contents or hashes to detect later edits.
To see changes on disk, [compare the files](files.md#review-differences).

## What happens during a restart

For a standalone project with a pending update, `crafleet restart` proceeds in four stages.

1. **Before shutdown**, Crafleet checks Java, the selected installation, existing JARs, free space and any required backup destination. It fetches missing artifacts. If a check fails, the old server can still be running.
2. **After Java exits**, Crafleet rechecks managed files and takes a cold backup if configured. A conflict or backup failure leaves the server stopped with the update still pending.
3. **During deployment**, Crafleet writes the prepared files and records the new active installation. If interrupted, [recovery](recovery.md) uses the journal to undo incomplete writes or finish recording the installation.
4. **At startup**, Crafleet launches Java and waits for the server to become ready. Even if startup fails, a plugin may already have migrated a world or database. Replacing one JAR cannot undo those writes.

The automatic snapshot requires `backup.repository` and an update over existing data. Relaunching the active installation skips it.
You can [take a snapshot separately](backups.md#create-a-cold-backup). Servers that share data need a [recovery group](workspaces.md#shared-recovery-groups) to restore it together.

## Why a running server can still use old settings

A plugin that reads its greeting at startup can keep sending the old greeting after a [live settings deployment](operations.md#running-settings-deployment).
The file and the active ID have changed on disk, but the plugin can still write the old greeting back during a save.
The plan reports activation as `unconfirmed` even after a manual reload because Crafleet cannot inspect the settings in Java's memory.

[Capture](files.md) reads only what Java has written to disk. The private copies saved during a live deployment cover only the affected settings.
To recover a world and database together, use a [cold backup](backups.md#create-a-cold-backup).
