# Start a server with Crafleet

Install Crafleet on the machine that will run Java. You can [create a Paper server or Velocity proxy](#create-a-project) or [import a stopped server](#import-a-stopped-server).
Java stays stopped until you run `crafleet start`.

## Check the host

Crafleet runs on Linux, macOS and Windows with [Node.js 24, 25 or 26](../packages/cli/package.json).
The examples use Paper 26.2 and Velocity 4.1.1, which both require Java 25 or later.
For an existing server, check which Java version its build requires.

```sh
node --version
java -version
npm install --global crafleet
crafleet --help
```

If `java -version` fails, put the Java executable on `PATH`.
You can select another JVM for a project by setting `java.command` in `crafleet.yaml` to an absolute executable path or a program name on `PATH`.

## Create a project

For a new server, choose one example and run it from the parent directory of the project.
If you already have a server directory, [import it](#import-a-stopped-server) instead. The import creates its own project.

### Paper

Read the [Minecraft EULA](https://www.minecraft.net/eula) and proceed only if you agree.
Crafleet asks for consent when needed and remembers it for your operating system user and Crafleet home.
In unattended setup, [`--yes` can record that consent](automation.md#consent-and-previews).

```sh
crafleet init survival --type paper --version 26.2
cd survival
```

For an interactive version prompt, use `crafleet init survival` in place of the first command.

### Velocity

For Velocity, `--version` selects the proxy release. You can connect the proxy to your backend servers after the first launch.

```sh
crafleet init proxy --type velocity --version 4.1.1
cd proxy
```

### Inspect the new project

Open `crafleet.yaml` in the new [project directory](#project-layout). Check the server type and version and choose the JVM here if necessary.
The project name defaults to the directory name. For other creation options, see `crafleet init --help`.

```sh
crafleet validate
crafleet status
```

`validate` should report `OK` and `status` should show `stopped`.
A missing lock is normal here. The first install creates it.

### Prepare the first installation

```sh
crafleet install
```

`install` downloads the requested build, records the exact artifacts in `crafleet-lock.yaml` and prepares a pending installation.
For Paper, you can [add a plugin](operations.md#plugin-sources) now. For example, `crafleet plugins add modrinth:luckperms` includes LuckPerms in the first launch.

Continue to [check the installation and start the server](#start-and-check-the-server).

## Import a stopped server

Crafleet copies the server into a new project and leaves the original files intact.
If Crafleet already manages the source, use that project or [restore a snapshot](backups.md#restore-a-snapshot).

1. Resolve any queued JAR updates in `plugins/update/` on the original server.
2. Stop the original server and any other writers. Keep them stopped while you test the copy, especially if both would use the same ports or database.
3. Choose a new or empty destination outside the source tree. Allow room for the server files and a second copy of the server and plugin JARs. Crafleet rejects symbolic links.

### Preview the copy

Run the example from the directory containing `old-server/`. It assumes Paper 26.2 with `old-server/server.jar`.
Supply your own name, type and version. For a Velocity proxy, use `--type velocity` and the proxy version.
For a different JAR, add `--server-jar` with its path relative to `old-server/` in both import commands.
The required `--stopped` flag confirms that you stopped the source yourself.

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped --dry-run --json
```

Check that `result.target` points to `my-server/`, `result.files` matches the source file count and `result.plugins` lists the expected plugin IDs.
The preview reads plugin descriptors, so the IDs can differ from the original JAR filenames.

### Import and inspect the project

```sh
crafleet import ./old-server ./my-server --name survival --type paper --version 26.2 --stopped
crafleet -C ./my-server validate
crafleet -C ./my-server deploy plan
crafleet -C ./my-server plugins
cd ./my-server
```

The import prepares an installation from the copied JARs without contacting providers.
In `validate`, **LOCK** and **PENDING** should both say `present`, and **ACTIVE** should say `none`.
The plan should show `Runtime: stopped`. Imported plugins appear as `local file` with matching **PENDING** and **LOCKED** versions.

If copying fails partway through, Crafleet blocks startup in the incomplete directory.
For `IMPORT_CHANGED`, check for a process still writing to the source. Leave the incomplete directory intact for inspection and retry in a fresh one.

The copied settings and worlds are under `runtime/`. Check the listening address, plugin database connections and world paths before starting the copy.
If you change `java.command` or another launch option in `crafleet.yaml`, run `crafleet install` again to prepare the change.

The JARs under `imports/` are the project's [local sources](operations.md#use-a-local-jar).
To manage selected settings in Git later, [register credentials](files.md#secrets-and-formats) before capturing them into `files/`.

### Protect the imported data

Plugins can still write to the original external database. Back up the world and database together before starting Java.
To have Crafleet take that backup, [register a repository](backups.md#register-a-repository) in the imported project.

1. Set the repository password in an environment variable. For a new repository, choose an empty directory outside the project on a mounted disk.
2. In an interactive terminal, run `crafleet backup setup main --init` for a new repository or `crafleet backup setup main` for an existing one. Enter the absolute path and the **name** of the environment variable when prompted.
3. [Declare any databases](backups.md#databases) in `crafleet.yaml`. Check `crafleet backup plan` for their IDs and a known world file such as `runtime/world/level.dat` on Paper.

## Start and check the server

From the new or imported project directory, check what the first launch will apply.

```sh
crafleet deploy plan
crafleet doctor --json
```

Note the **Pending installation** ID. You should also see `Runtime: stopped`, `Active installation: none` and `Recovery required: no`.
The `deployment.pending` warning in `doctor` is expected. Resolve any `fail` results and any `unknown` marked `required: true` before proceeding.

If `backup.repository` reports `skip`, Crafleet will proceed without an automatic backup.
For a new server, decide where to [store backups](backups.md#register-a-repository) before players join.

On Paper, the first launch can ask for [Minecraft EULA](https://www.minecraft.net/eula) consent. Continue only if you agree.

```sh
crafleet start
crafleet status
crafleet deploy plan
crafleet logs --lines 100
```

The runner waits for a startup message and a successful status ping.
When `status` shows `running`, the pending ID you noted should appear under **Active installation** in the plan, with `Pending installation: none`.
Check the logs for plugin errors. After an import, confirm that Paper loaded the expected world or that Velocity can reach the configured backends.

After `START_TIMEOUT`, Java may still be running. [Check the process and listening address](operations.md#start-and-stop-java) before retrying.
If the state is `unknown`, [identify the process](recovery.md#inspect-without-changing-files) first.

## Open the console and stop

```sh
crafleet console
```

If **Enable tab completion?** appears, choose **Not now** to continue without preparing an addon.
At the server prompt, enter `list` on Paper to see connected players or `velocity version` on Velocity to check the proxy version.
Press **Ctrl-C** to leave the console. The server keeps running.
See [console controls](console.md#console-editing-and-history) to review older output and edit commands.
Back in your shell, the first status should still show `running`.

```sh
crafleet status
crafleet stop
crafleet status
```

The last status should show `stopped`. If the server is still stopping, [check the logs and process state](operations.md#runtime).

### Before retiring the original server

After an import, use the [registered repository](#protect-the-imported-data) to take a [cold backup](backups.md#create-a-cold-backup) of the stopped project.
A snapshot taken before the first deployment can preserve files but lack the active installation that `backup apply` requires.

```sh
crafleet backup create
crafleet backup list --latest 1
crafleet backup check
```

Verify the latest snapshot belongs to the imported project and the repository check passes.
When you are ready to bring the project back online, run `crafleet start`.

## Project layout

Commit `crafleet.yaml` with the generated `crafleet-lock.yaml`.
The declaration specifies what to install. The lock records the exact versions and hashes of the selected artifacts.
Projects in a workspace share one lock.

| Directory | What belongs here |
| --- | --- |
| `files/` | Saved copies of selected server files. [Register secret references](files.md#secrets-and-formats) before capture and review each file before committing it. Binary data is copied verbatim. |
| `runtime/` | Deployed JARs, worlds and other files Java uses. Capture any settings you want to keep in Git. |
| `imports/` | Local JAR sources from an imported server. Keep them available for future installs and restores. |
| `shared-data/` | Local project data. Check that your [backup patterns](backups.md#select-data-and-artifacts) cover the paths you need. |
| `.crafleet/` | Private state, prepared installations and recovery journals. Keep these intact for [recovery](recovery.md). |

Inside a Git repository, `init` adds ignore rules for local data, imports and environment files.
Review the diff before committing. To restore a world and its database to the same point in time, take a [cold backup](backups.md#create-a-cold-backup).

## Next steps

- [Capture a configuration file](files.md#select-and-capture-files) after the server has written its defaults.
- [Update a plugin](operations.md#check-and-update-a-plugin) and choose the restart window.
- [Manage more than one server](workspaces.md) from a workspace root.
