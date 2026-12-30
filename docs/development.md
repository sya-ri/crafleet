# Development checks

[Set up the repository](../CONTRIBUTING.md#get-started) with the pinned tools.
Development needs Node.js 24.11.1 or later in the supported 24–26 range.
CI also tests the packaged CLI on Node.js 24.0.0.

## Checks

For a documentation change, check the [site](#documentation-site) and any [packaged files](#distribution-assets).
For CLI output changes, also [compare the saved snapshots](#cli-output-snapshots).
The [real-server](#real-servers), [database and shell](#database-and-shell-checks) and [addon](#addon-development) checks have separate prerequisites.

| Command | Scope |
| --- | --- |
| `pnpm check`, `pnpm typecheck` | Formatting/lint/imports and TypeScript. |
| `pnpm format:java`, `pnpm check:java` | Format authored Java or verify formatting and Checkstyle rules. |
| `pnpm build:addons`, `pnpm test:addons` | Build every official addon or run each addon's real-server verification. |
| `pnpm check:architecture` | Package boundaries and bundled dependencies. |
| `pnpm check:release-notes` | Release version, changelog, filename, and title agreement. |
| `pnpm test`, `pnpm test:watch` | Unit tests, once or watched. |
| `pnpm bench:config` | Generated large-YAML secret-handling benchmarks. |
| `pnpm bench:config-io` | Managed-file scans and binary hashing with generated temporary files. |
| `pnpm test:integration` | Filesystem and I/O integration tests. |
| `pnpm test:coverage` | Unit/integration tests with coverage gates. |
| `pnpm build`, `pnpm test:package` | Distribution build and isolated tarball installation. |
| `pnpm verify` | Addon build, lint and formatting checks, types, architecture, release notes, unit and integration coverage, distribution build and package test. |
| `pnpm test:e2e` | Real Paper and Velocity; requires fixture setup and Paper consent. |
| `pnpm test:completion` | Real shell completion against the built CLI. |

Integration tests use temporary files, HTTP servers and subprocesses.
They inject faults that can be hard to reproduce with a real server or database.
Coverage includes unimported production code.
The minimum is 95% of lines and 90% of branches in core, and 90% of lines and 85% of branches overall.

## CLI output snapshots

The [saved output](https://github.com/sya-ri/crafleet/tree/master/tests/integration/snapshots/cli) includes help for each command, shell completion, status and update reports, previews, backup results and command errors.
Compare the current CLI against those files after a change.

```sh
pnpm exec vitest run -t "CLI output snapshots"
```

If the output changed intentionally, update the snapshots and review the diff.

```sh
pnpm exec vitest run -t "CLI output snapshots" --update
```

A snapshot should look the same on another machine.
Fixtures use fixed PIDs and backup data, paths relative to the workspace fixture and placeholders for the home directory and release version.

## Configuration benchmarks

Both benchmarks use generated files and leave your server data alone.
Use the same machine and toolchain for the before and after runs.
Compare medians for each case. Ordinary tests have no timing thresholds.

- `pnpm bench:config` measures in-memory validation, secret injection and tokenization for 12,000-entry YAML files, including the order of operations when applying several files.
- `pnpm bench:config-io` measures `NodeConfigManager.diff()` against temporary base and runtime directories. The fixture has one registered secret, 64 small YAML files, four 12,000-entry YAML files and 16 binary files of 8 MiB each.

The I/O benchmark reports peak resident memory for the entire worker, including setup and all cases, then removes the temporary files.
Storage speed and filesystem caching affect these measurements.
Neither benchmark includes backups or Java startup.

Each operation overlaps up to four reads for inspection and retained-object checks.
YAML parsing runs on the main thread.
Results stay in path order, and failed operations wait for active reads to finish.
Writes and journal commits run in sequence.

Managed-file inspection can reuse a successful check for identical merge inputs or public text that needs no secret substitution.
Changes to bytes, paths, formats, secret values or protected token locations require fresh checks.
The standalone merger validates even identical documents.

Run each `before` command on the original code and its `after` counterpart on the change.

```sh
pnpm bench:config --reporter=json --outputFile .test-tmp/config-before.json
pnpm bench:config --reporter=json --outputFile .test-tmp/config-after.json
pnpm bench:config-io --reporter=json --outputFile .test-tmp/config-io-before.json
pnpm bench:config-io --reporter=json --outputFile .test-tmp/config-io-after.json
```

## Continuous integration

CI runs on pull requests, pushes to `master` or `v*` tags, and manual dispatches. Quality checks and coverage gates run on Node.js 24.11.1; every supported development Node version runs unit/integration tests, build, and package verification.

Windows runs the integration suite in two shards (`--shard=1/2` and `--shard=2/2`).
Each shard uses `--no-file-parallelism` to keep PowerShell ACL helpers responsive.
Individual tests still exercise concurrent operations.
Linux and macOS each run the full suite.
Real-server tests run separately.

The [CI workflow](../.github/workflows/ci.yml) lists the shards, platform checks, databases and shells required by `All supported environments`.

CI caches downloads in `artifacts/fixtures/cache` by OS, architecture and both fixture locks.
It checks restored files against the locked hashes and sizes and downloads anything missing.
Each run rebuilds the plugins and checks reproducibility.
Generated manifests, compiled plugins and mutable test data stay out of the cache.
Keep database images pinned by digest in the test matrix.

GitHub reads [`actions.lock`](../.github/workflows/actions.lock) to pin each action and its dependencies.
Install [gh-actions-lock](https://github.com/github/gh-actions-lock) with `gh extension install github/gh-actions-lock`.
After changing an action, run `gh actions-lock`, review the generated commits and include the lockfile in the same change.
Use `gh actions-lock --verify-local` to check coverage or `gh actions-lock --verify` to verify the commits against GitHub.

## Real servers

Build the locked fixtures and package:

```sh
node tests/fixtures/build.mjs --with-servers --verify-reproducible
pnpm build
pnpm test:package
```

Set `CRAFLEET_E2E_EULA=true` only after reading and accepting the [Minecraft EULA](https://www.minecraft.net/eula).
Only an administrator who has accepted it may set the CI variable.
The harness fails if Java or the required consent is missing.
With consent set in your shell, run the tests against the verified tarball.

```sh
CRAFLEET_VERSION="$(node -p "require('./packages/cli/package.json').version")"
CRAFLEET_E2E_PACKAGE="artifacts/crafleet-${CRAFLEET_VERSION}.tgz" pnpm test:e2e
```

In PowerShell, set `$env:CRAFLEET_E2E_PACKAGE` to the tarball path and run `pnpm test:e2e`.
Remove the test environment variables afterward.
The harness installs the package outside the repository without workspace links.
See the [fixture guide](../tests/fixtures/README.md) for JDK selection, fault controls and lock updates.

Isolate test projects, ports, homes and databases.
Confirm shutdown before deleting test data.
Failed runs keep `.test-tmp/real-e2e-*/`.
Set `CRAFLEET_E2E_KEEP=true` to keep successful runs too.
Upload only redacted `diagnostics/` and coverage. Keep raw worlds, configuration, databases and repositories private.

## Database and shell checks

`CRAFLEET_TEST_RESTIC=1` enables tests using the pinned official restic binary.

The [MySQL and MariaDB jobs](https://github.com/sya-ri/crafleet/blob/master/.github/workflows/ci.yml) run [backup-database-service.test.ts](../tests/integration/backup-database-service.test.ts) against disposable containers.
To reproduce a failure, use the full `image` value from the job's `databases` matrix, including the digest.
The dump and restore commands use the clients bundled in that image.

With Docker available, run the PostgreSQL service suite for each supported major:

```sh
CRAFLEET_TEST_POSTGRES_MAJOR=17 pnpm exec vitest run --project integration tests/integration/backup-postgres-service.test.ts
CRAFLEET_TEST_POSTGRES_MAJOR=18 pnpm exec vitest run --project integration tests/integration/backup-postgres-service.test.ts
```

In PowerShell, set `$env:CRAFLEET_TEST_POSTGRES_MAJOR` before each run.
The [PostgreSQL fixture](../tests/support/postgres-service.ts) starts the matching image on an isolated network and runs its own clients.
Never point these tests at application databases.

After `pnpm build`, `pnpm test:completion` checks installed shells. Select a subset with `node tests/support/test-shell-completion.mjs bash zsh fish`. Unix tests require Python 3 and use disposable pseudo-terminals; PowerShell uses its native completion engine. Zsh uses `compinit -i -D` to exclude insecure inherited directories without prompting. These tests launch no Minecraft server.

## Documentation site

From the repository root, run `pnpm docs:dev` to edit the guides with live reload.
The [overview](README.md) is the site home page.
Keep related steps under headings in an existing guide. For a new topic, add a link from the overview and an entry in the [sidebar](.vitepress/config.mts).

The [changelog](../CHANGELOG.md) and [deprecations](../DEPRECATION.md) are included from the repository root.
Edit the originals. Leave versioned release notes in `docs/releases/v<version>.md`.
Use relative Markdown links between guides so they also work on GitHub.

Run `pnpm docs:build` to build the static site and check the rendered links, anchors and assets.
Use `pnpm docs:preview` to inspect the build. Test a search, a direct link to a heading and the affected examples.

The [documentation workflow](../.github/workflows/docs.yml) builds a Pages artifact on pull requests.
A push to `master` publishes the checked output to [crafleet.s7a.dev](https://crafleet.s7a.dev/).
To redeploy the current site, run **Documentation** on `master` in GitHub Actions.
The site publishes independently of npm releases.

## Distribution assets

Only `packages/cli` is published. Its [third-party notices](../packages/cli/THIRD_PARTY_NOTICES.md) cover dependencies bundled into the CLI and runner.
The [asset builder](../scripts/build-assets.mjs) copies the reader documents and demo after bundling the CLI and runner.

| Edit | Build output | What to commit |
| --- | --- | --- |
| `README.md`, `DEPRECATION.md`, `docs/files.md` | Packaged [README](../packages/cli/README.md), [deprecations](../packages/cli/DEPRECATION.md) and [files guide](../packages/cli/docs/files.md) | Originals and rebuilt mirrors |
| [Runtime settings](settings.md) and [catalog definitions](../packages/core/src/domain/settings.ts) | Generated catalog rows, JSON schemas and packaged settings page | Canonical sources and the refreshed table in `docs/settings.md` |
| [Demo GIF](https://github.com/sya-ri/crafleet/blob/master/docs/assets/crafleet-demo.gif) | Copy under `packages/cli/docs/assets/` | Source GIF |

Use absolute documentation or repository URLs for links from the mirrored documents to pages outside the tracked mirrors.
For example, the package contains `docs/settings.md` after a build but the copy is ignored in Git, so link to the canonical settings page.
Run these checks from the repository root.

```sh
pnpm build
pnpm test:package
git diff --check
git status --short
```

Review the tracked copies before committing.
Keep [the settings table](settings.md#catalog) between its generated markers intact when editing the surrounding text.

`test:package` produces `artifacts/crafleet-<version>.tgz`, installs it in a fresh directory, and checks direct execution and npm-exec, required assets, and absence of private/runtime dependencies.

Generate the terminal demo with `python scripts/generate-readme-demo.py` using Pillow in an isolated tooling environment. Review the transcript when CLI output or demo versions change. Keep the raw GitHub asset and package copy identical, and check GitHub/npm rendering after release.

## Addon development

Run `pnpm build:addons` before installation tests or a CLI build.
It compiles each project's Java targets with the pinned JDK 25.0.5.1.
The CLI embeds the resulting JAR checksums.

The [addon development guide](../addons/README.md) covers formatting, lint, reproducible builds and the runtime checks used by the `Addons` CI job.
For console changes, check the [protocol](../addons/console/implementation.md#development-and-protocol) and [supported servers](console.md#support).

## Use the Crafleet skill

The [Crafleet skill](../skills/crafleet/SKILL.md) helps an AI assistant select a project, check consent and recover interrupted operations.

It checks available commands against the installed CLI's help.
Installing the skill does not install a server, accept the Minecraft EULA or grant access to a host.

### GitHub CLI

```sh
gh skill install sya-ri/crafleet skills/crafleet
```

### Skills CLI

```sh
npx skills add sya-ri/crafleet --skill crafleet
```
