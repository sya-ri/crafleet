# Start a server with Crafleet

This guide takes a new server from an empty directory to a running process and back to a verified stop.
Run the commands on the machine that will host the server.
For an existing installation, [import the stopped server](operations.md#import-a-stopped-server) to preserve the original.

If you only want to learn how Crafleet tracks configuration, [try the offline exercise](first-project.md).
It requires neither Java nor a server download.

## Check the host

Use Linux, macOS or Windows with Node.js 24, 25 or 26.
The [published package](../packages/cli/package.json) declares the supported Node.js range.
The Java version depends on the server you choose.
Both examples below use Java 25, the minimum for Paper 26.2 and Velocity 4.1.1.
Make `java` available on `PATH`. To select another JVM, set `java.command` in `crafleet.yaml` to an absolute executable path or a program name on `PATH`.

```sh
node --version
java -version
npm install --global crafleet
crafleet --help
```

The help groups commands by task.
Use `crafleet init --help` to check the options in your installed version.

## Create a project

Choose **one** example and use an unused directory.
If you prefer a prompt for the Paper version, run `crafleet init survival` in an interactive terminal.

### Paper

Read the [Minecraft EULA](https://www.minecraft.net/eula) before creating the project.
Crafleet asks for consent when needed and remembers it for your operating system user and Crafleet home.
Proceed only if you agree.
For unattended operation, review [how consent works](automation.md#consent-and-previews) before passing `--yes`.

```sh
crafleet init survival --type paper --version 26.2
cd survival
```

### Velocity

Use the proxy's version for `--version`.
Replace the example with the version you intend to run.

```sh
crafleet init proxy --type velocity --version 4.1.1
cd proxy
```

### Inspect the new project

Open `crafleet.yaml` and check the project name, server type and version.
The project name defaults to the directory name.

```sh
crafleet validate
crafleet status
```

Expect a stopped project with no active installation.
Initialization creates the declaration and working directories. The first install supplies the artifact lock and prepares the server.

## Prepare the first installation

```sh
crafleet install
crafleet deploy plan
crafleet doctor --json
```

`install` resolves the requested build, records the exact artifacts in `crafleet-lock.yaml` and prepares a **pending** installation.
Check the plan for a pending ID and a stopped runtime.
Review the diagnostics for Java and file errors before going further.
The [deployment model](deployments.md) explains why the active ID is still empty.

To include a plugin, choose a [compatible source](operations.md#plugin-sources) and run the plan again after adding it.
For example, on Paper you can prepare LuckPerms with `crafleet plugins add modrinth:luckperms`.

Decide where to [store backups](backups.md#register-a-repository) before players create data.
Without `backup.repository`, Crafleet skips automatic backups during startup and deployment.

## Start and check the server

```sh
crafleet start
crafleet status
crafleet deploy plan
```

After startup, check for `running` in the status and the prepared installation's ID under `Active installation` in the plan.
Use `crafleet logs` to check for plugin errors and confirm that the server is ready for connections.
If the state is `unknown`, inspect the process before retrying. See [recovery checks](recovery.md#inspect-without-changing-files).

## Open the console and stop

```sh
crafleet console
```

If **Enable tab completion?** appears, choose **Not now** to continue without preparing an addon.
On Paper, enter `list` at the server prompt to see the connected players.
Press **Ctrl-C** to leave the console. The server keeps running.
See [console controls](console.md#console-editing-and-history) to review older output and edit commands.
Back in your shell, check its state, request a graceful stop and verify the result.

```sh
crafleet status
crafleet stop
crafleet status
```

The last status should be `stopped`.
If it is still stopping, check the logs and process state.
For a future session, [runtime controls](operations.md#runtime) explain how `run`, `console` and `logs --follow` handle Ctrl-C.

## Project layout

| Path | What you will find | What to do with it |
| --- | --- | --- |
| `crafleet.yaml` | The intended server, plugins and operating settings | Review changes in Git. Use references for secret values. |
| `crafleet-lock.yaml` | Selected artifacts and hashes | Commit the generated lock alongside the declaration. Workspaces share one lock. |
| `files/` | Saved copies selected from the server | Commit reviewed files only. [Register secret references](files.md#secrets-and-formats) before capture. Binary data is copied verbatim. |
| `runtime/` | The live server directory, including deployed JARs and worlds | Treat it as operating data. Capture changes you intend to keep. |
| `shared-data/` | Local data available to the project | Check the [backup file selection](backups.md#select-data-and-artifacts) for the paths you rely on. |
| `.crafleet/` | Local state, prepared installations and recovery journals | Keep it private and intact. Use the CLI to recover interrupted work. |

When creating a project inside Git, `init` adds ignore rules for local data, imports and environment files.
Review the actual diff before committing.
Git history alone cannot restore a running world's files and database to the same point in time.

## Next steps

- [Capture a configuration file](files.md#select-and-capture-files) after the server has written its defaults.
- [Update a plugin](operations.md#check-and-update-a-plugin) and choose the restart window.
- [Manage more than one server](workspaces.md) from a workspace root.
