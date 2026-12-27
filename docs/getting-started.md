# Start a server with Crafleet

Run these commands on the host where you want to start a new Paper server or Velocity proxy.
If you already have a server directory, [import the stopped server](operations.md#import-a-stopped-server) to keep the original intact.

## Check the host

On Linux, macOS or Windows, use Node.js 24, 25 or 26 as listed in the [package requirements](../packages/cli/package.json).
Make sure `java` is on `PATH`.
Paper 26.2 and Velocity 4.1.1 both require Java 25 or later. Other builds may have different requirements.

```sh
node --version
java -version
npm install --global crafleet
crafleet --help
```

If an option differs in your installed version, check `crafleet init --help`.

## Create a project

Choose Paper or Velocity and give the project a new directory. Run the rest of the commands from that directory.

### Paper

Read the [Minecraft EULA](https://www.minecraft.net/eula) and proceed only if you agree.
Crafleet prompts for consent when needed and remembers it for your operating system user and Crafleet home.
For unattended setup, review [what `--yes` confirms](automation.md#consent-and-previews) first.

```sh
crafleet init survival --type paper --version 26.2
cd survival
```

In an interactive terminal, `crafleet init survival` prompts for the Paper version.

### Velocity

Set `--version` to the proxy release you want to run.

```sh
crafleet init proxy --type velocity --version 4.1.1
cd proxy
```

### Inspect the new project

`init` creates `crafleet.yaml` and the [project directories](#project-layout). Check the server type, version and project name, which defaults to the directory name.
To select another JVM, set `java.command` to an absolute executable path or a program name on `PATH`.

```sh
crafleet validate
crafleet status
```

The project should validate and report `stopped`. It has no active installation yet.

## Prepare the first installation

```sh
crafleet install
crafleet deploy plan
crafleet doctor --json
```

`install` selects a build and records the exact artifacts in `crafleet-lock.yaml`.
The plan should show a **Pending installation** ID, `Active installation: none` and a stopped server.
The `deployment.pending` warning from `doctor` is expected [until the first deployment](deployments.md).
Resolve any `fail` results and any `unknown` results marked `required: true` before starting Java.

To include a plugin, [add its source](operations.md#plugin-sources) and run `crafleet deploy plan` again.
For example, on Paper you can add LuckPerms with `crafleet plugins add modrinth:luckperms`.

Decide where to [store backups](backups.md#register-a-repository) before players create data.
Without `backup.repository`, Crafleet skips automatic backups during startup and deployment.

## Start and check the server

```sh
crafleet start
crafleet status
crafleet deploy plan
```

Once the server is `running`, the ID you saw under **Pending installation** should appear under **Active installation**.
Check `crafleet logs` for plugin errors before letting players connect.
If the state is `unknown`, [identify the process](recovery.md#inspect-without-changing-files) before retrying.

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

## Project layout

Commit `crafleet.yaml` with the generated `crafleet-lock.yaml`.
The declaration specifies what to install. The lock records the exact versions and hashes of the selected artifacts.
Projects in a workspace share one lock.

| Directory | What belongs here |
| --- | --- |
| `files/` | Saved copies of selected server files. [Register secret references](files.md#secrets-and-formats) before capture and review each file before committing it. Binary data is copied verbatim. |
| `runtime/` | Deployed JARs, worlds and other files Java uses. Capture any settings you want to keep in Git. |
| `shared-data/` | Local project data. Check that your [backup patterns](backups.md#select-data-and-artifacts) cover the paths you need. |
| `.crafleet/` | Private state, prepared installations and recovery journals. Keep these intact for [recovery](recovery.md). |

Inside a Git repository, `init` adds ignore rules for local data, imports and environment files.
Review the diff before committing. To restore a world and its database to the same point in time, take a [cold backup](backups.md#create-a-cold-backup).

## Next steps

- [Capture a configuration file](files.md#select-and-capture-files) after the server has written its defaults.
- [Update a plugin](operations.md#check-and-update-a-plugin) and choose the restart window.
- [Manage more than one server](workspaces.md) from a workspace root.
