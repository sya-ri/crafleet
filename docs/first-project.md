# Capture your first server file

You'll create a disposable Velocity project, save a sample configuration and see how Crafleet distinguishes a saved edit from a change to a running server.
Use an [installed CLI](../README.md#install) with a [supported Node.js version](getting-started.md#check-the-host) and a scratch directory outside any existing project or workspace.
This exercise stays offline and never starts Java.

## 1. Create a project

Choose an unused directory named `demo`.

```sh
crafleet init demo --type velocity --name proxy --version 3.4.0 --offline
cd demo
crafleet validate
crafleet status
```

The project is named `proxy` and its status is `stopped`.
Validation shows a missing lock and no active or pending installation.
That's expected because we haven't installed a server JAR.

## 2. Preview a capture

In a text editor, create `runtime/velocity.toml` with this single line.
This is sample data for the exercise, not a complete proxy configuration.

```toml
motd = "Welcome"
```

```sh
crafleet files list --candidates
crafleet files capture velocity.toml --dry-run
```

The preview lists `velocity.toml` and says it would capture one file.
Open the `files/` directory. There is no saved copy yet.

## 3. Save the file

```sh
crafleet files capture velocity.toml
crafleet files diff
```

Open `files/velocity.toml` and compare it with `runtime/velocity.toml`.
Both contain the same greeting. The diff reports `unchanged`.

## 4. Edit the saved copy

In **`files/velocity.toml`**, change the greeting to `"Welcome to the lobby"`.
Leave the runtime copy alone.

```sh
crafleet files diff
crafleet deploy plan
```

The diff now reports `base changed`. Here, *base* means the saved copy.
The runtime greeting is still `"Welcome"` and the deployment plan still has no pending installation.
An edit becomes part of a pending installation when you run `install`.

You can now tell which side of a managed file changed.
Leave the demo stopped. For a real project, [register secret references](files.md#secrets-and-formats) before capturing files and [review how updates reach the server](deployments.md).
