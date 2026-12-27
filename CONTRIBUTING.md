# Contributing to Crafleet

For help running a server, see the [operator guides](https://crafleet.s7a.dev/).
For a release, follow the [publishing procedure](docs/releasing.md).

## Get started

Use the project-local versions pinned in `mise.toml`, `.node-version`, and `package.json`, then run:

```sh
pnpm install --frozen-lockfile
pnpm verify
```

`pnpm verify` builds the addons and CLI, checks the code and release notes, runs unit and integration tests with coverage, and installs the resulting package in a clean directory.
Changes to server behavior, database backups or shell completion need [additional checks](docs/development.md#checks).

## Code organization

| Package | Responsibility |
| --- | --- |
| `@crafleet/core` | Domain rules, schemas, use cases, and I/O contracts. |
| `@crafleet/adapters` | Filesystems, providers, processes, formats, databases, and restic. |
| `crafleet` | CLI parsing, presentation, composition, and runner entry point. |

The CLI can import core and adapters. Adapters can import core.
Core has no direct access to the filesystem, network, environment or console.
Use public entry points for cross-package imports.
`pnpm check:architecture` checks these boundaries in both source and bundles.

ArkType definitions generate the shipped JSON schemas.
Keep syntax in those definitions and handle normalization, filesystem checks and cross-field rules separately.

## Style and dependencies

Use strict TypeScript and Biome's four-space formatting. `pnpm check:fix` applies safe fixes. Formatting is scoped to development files; preserve managed server files and verbatim test fixtures.

Authored Java uses google-java-format's four-space AOSP style and Checkstyle. The standard format/check commands include addon and fixture sources; see [addon development](addons/README.md) for Java-only commands, pinned tools, and lint rules.

Pin external dependencies to exact stable versions and internal dependencies to `workspace:*`. Before adding one, check official documentation, current npm metadata, runtime/peer compatibility, license, and maintenance. Keep frozen installs and review install scripts. Registry credentials stay outside Git.

Write documentation and comments in English; preserve intentional Unicode fixtures. Follow recent prefixed commit messages, such as `docs: simplify the setup guide`.

## Documentation and comments

The README introduces Crafleet and links to the first server setup.
Put commands, prerequisites, expected results and recovery steps in the operator guides.
[Starting a server](docs/getting-started.md) shows the output to check after each step.
[How deployments work](docs/deployments.md) explains why the versions in a project can differ.

Keep each procedure on one page and group related tasks under headings.
Follow the [site instructions](docs/development.md#documentation-site) to preview changes, update navigation and run `pnpm docs:build`.
Developer guides explain the architecture and how to make a change.
Link to tests for the individual assertions.
Keep project-specific decisions in the agent skill and load its references by task.

Summarize user-visible changes in the changelog and put version-specific upgrade steps in the release notes.
In code, comment on the reason for a choice or a caller obligation that the implementation leaves implicit.

Edit root documents and [rebuild their tracked package mirrors](docs/development.md#distribution-assets).
Preserve licenses, source attribution, lint directives and comments used as fixture data.

Add tests for behavior changes and reproductions for bug fixes. Documentation-only changes need link/example checks and affected packaging checks; broader CI remains required for merging.
