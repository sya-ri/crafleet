# Crafleet

Crafleet is a command-line tool for managing Paper and Velocity servers.
Keep your server configuration in Git, prepare plugin updates while players are online and choose when to restart.

![Crafleet sets up a server, opens the console and applies a plugin update on restart](https://raw.githubusercontent.com/sya-ri/crafleet/master/docs/assets/crafleet-demo.gif)

## Install

[Check the host requirements](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#check-the-host), then install the CLI on the server host and list the available commands.

```sh
npm install --global crafleet
crafleet --help
```

To explore the commands without a global install, run `npx crafleet --help`.

## Set up a server

- Starting from scratch? [Create a server and connect to its console](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#create-a-project).
- Already running a server? [Import a stopped copy](https://github.com/sya-ri/crafleet/blob/master/docs/operations.md#import-a-stopped-server) and keep the original intact.

The [operator guides](https://github.com/sya-ri/crafleet/blob/master/docs/README.md) cover plugin updates, backups and recovery.
Before upgrading Crafleet, check the [changelog](https://github.com/sya-ri/crafleet/blob/master/CHANGELOG.md).

Crafleet is available under the [MIT license](https://github.com/sya-ri/crafleet/blob/master/LICENSE).
See the [contributor guide](https://github.com/sya-ri/crafleet/blob/master/CONTRIBUTING.md) to build and test the CLI locally.
