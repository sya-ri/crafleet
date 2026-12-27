# Crafleet

Crafleet manages Paper servers and Velocity proxies from the command line.
You can keep your server configuration in Git and prepare plugin updates while players are online.
A normal restart applies the pending update.

![Crafleet sets up a server, opens the console and applies a plugin update on restart](https://raw.githubusercontent.com/sya-ri/crafleet/master/docs/assets/crafleet-demo.gif)

## Install

On the server host, check the [Node.js and Java requirements](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#check-the-host), then install the CLI and list its commands.

```sh
npm install --global crafleet
crafleet --help
```

For help without a global install, run `npx crafleet --help`.

## Set up a server

- [Create a server and connect to its console](https://github.com/sya-ri/crafleet/blob/master/docs/getting-started.md#create-a-project).
- [Import a stopped server](https://github.com/sya-ri/crafleet/blob/master/docs/operations.md#import-a-stopped-server). Crafleet copies the files into a new project and leaves the original intact.

## Documentation

- [Server operations, backups and recovery](https://github.com/sya-ri/crafleet/blob/master/docs/README.md)
- [Changelog](https://github.com/sya-ri/crafleet/blob/master/CHANGELOG.md)
- [Contributing](https://github.com/sya-ri/crafleet/blob/master/CONTRIBUTING.md)
- [MIT license](https://github.com/sya-ri/crafleet/blob/master/LICENSE)
