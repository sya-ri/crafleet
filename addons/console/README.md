# Crafleet console addon

Use Tab inside `crafleet console` to complete Paper or Velocity commands and their arguments.
The addon asks the running server for suggestions. Command history and log scrolling work without it.

## Installation

From the server project, run `crafleet addons info console` to check support.
The [installation guide](../../docs/console.md#installation) shows how to prepare the addon, review pending changes and verify completion after launch.

## Console controls and troubleshooting

- [Use the console and recall commands](../../docs/console.md#console-editing-and-history)
- [Check platform support](../../docs/console.md#support) or [troubleshoot Tab](../../docs/console.md#troubleshooting)
- [Set up shell completion for the Crafleet CLI](../../docs/operations.md#diagnostics-and-completion)

To change how Tab requests suggestions, [develop and test the completion protocol](implementation.md).
