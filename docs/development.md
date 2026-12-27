# Development checks

Use the pinned project toolchain from [CONTRIBUTING.md](../CONTRIBUTING.md). The published CLI supports Node.js 24–26; development requires 24.11.1 or later. CI separately tests the packaged runtime on 24.0.0.

## Checks

For a [documentation change](#distribution-assets), verify the affected examples, links and packaged files.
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

Integration tests use temporary files, HTTP servers, and subprocesses. Fault injection supplements real server/database tests. Coverage includes unimported production code: core needs 95% lines/90% branches; overall needs 90% lines/85% branches.

## CLI output snapshots

[CLI snapshots](../tests/integration/snapshots/cli) cover help for every registered command, including the shell completion entry point. They also cover displayed results for workspace status and update reports, deployment and lifecycle previews, managed files, artifact changes, addons, backup operations, shell completion, and command errors. Fixtures use fixed PIDs and backup data. The workspace inventory stores project paths relative to the fixture root, and the tool preview and addon catalog use placeholders for the home directory and release version.

Run the first command to compare against the saved files. Use `--update` after an intentional output change.

```sh
pnpm exec vitest run -t "CLI output snapshots"
pnpm exec vitest run -t "CLI output snapshots" --update
```

Review the file diffs before committing the updated expectations.

## Configuration benchmarks

`pnpm bench:config` measures validation, secret injection, and tokenization with generated 12,000-entry YAML files, including the phase ordering used when applying multiple files. Fixtures contain no server data. These measure in-memory configuration work, not disk I/O, backups, or Java startup; normal tests have no timing thresholds.

`pnpm bench:config-io` measures `NodeConfigManager.diff()` against generated base/runtime trees with a registered fixture secret: 64 small YAML files, four 12,000-entry YAML files, and 16 binary files of 8 MiB each. File inspection and retained-object verification overlap at most four reads per operation; YAML parsing still runs on the main thread. Results retain path order, and failures drain active reads before returning. Writes and journal commits remain sequential. The benchmark prints the peak RSS of the benchmark worker, including fixture setup and all cases, and removes its temporary files afterward. Filesystem caching and storage speed affect these results; they do not measure full server startup.

Managed-file inspection also reuses successful validation when both merge sides are identical and when public text needs no secret substitution. Changed bytes, paths, formats, secret values, or protected token locations still require their existing checks. The standalone format merger continues to validate identical documents.

Save results before and after changing the implementation, then compare the reported medians on the same machine and toolchain:

```sh
pnpm bench:config --reporter=json --outputFile .test-tmp/config-before.json
pnpm bench:config --reporter=json --outputFile .test-tmp/config-after.json
pnpm bench:config-io --reporter=json --outputFile .test-tmp/config-io-before.json
pnpm bench:config-io --reporter=json --outputFile .test-tmp/config-io-after.json
```

## Continuous integration

CI runs on pull requests, pushes to `master` or `v*` tags, and manual dispatches. Quality checks and coverage gates run on Node.js 24.11.1; every supported development Node version runs unit/integration tests, build, and package verification.

Integration tests run independently of real server E2E. Windows splits files across two runners (`--shard=1/2` and `--shard=2/2`), with `--no-file-parallelism` inside each shard to avoid starving PowerShell ACL helpers. Tests still exercise concurrent operations internally. Linux and macOS each run the full integration suite. `All supported environments` requires every shard and the platform, database, and shell checks in [.github/workflows/ci.yml](../.github/workflows/ci.yml).

The fixture download cache (`artifacts/fixtures/cache`) is keyed by OS, architecture, and both fixture locks. Restored downloads are checked against locked hashes and sizes; missing artifacts are downloaded, and plugins are rebuilt with reproducibility checks every run. Generated manifests, compiled plugins, and mutable test data are not cached. Keep actions, images, and fixtures pinned.

## Real servers

Build the locked fixtures and package:

```sh
node tests/fixtures/build.mjs --with-servers --verify-reproducible
pnpm build
pnpm test:package
```

Read and accept the [Minecraft EULA](https://www.minecraft.net/eula) before setting `CRAFLEET_E2E_EULA=true`. The harness never grants consent; missing consent or Java fails instead of skipping. In a shell with that explicit test consent:

```sh
CRAFLEET_VERSION="$(node -p "require('./packages/cli/package.json').version")"
CRAFLEET_E2E_PACKAGE="artifacts/crafleet-${CRAFLEET_VERSION}.tgz" pnpm test:e2e
```

In PowerShell, set `$env:CRAFLEET_E2E_PACKAGE` to the tarball path and run `pnpm test:e2e`; remove test environment variables afterward. The package is installed outside the repository without workspace links. See the [fixture guide](../tests/fixtures/README.md) for JDK selection, fault controls, and lock updates.

Use isolated projects, ports, homes, and databases. Cleanup must confirm shutdown before removing owned data. Failed runs retain `.test-tmp/real-e2e-*/`; `CRAFLEET_E2E_KEEP=true` retains successful runs too. Upload only redacted `diagnostics/` and coverage, never raw worlds, configuration, databases, or repositories. CI's EULA variable must be set by an administrator who accepted it.

## Database and shell checks

`CRAFLEET_TEST_RESTIC=1` enables tests using the pinned official restic binary. CI's disposable MySQL/MariaDB jobs run [backup-database-service.test.ts](../tests/integration/backup-database-service.test.ts).

With Docker available, run the PostgreSQL service suite for each supported major:

```sh
CRAFLEET_TEST_POSTGRES_MAJOR=17 pnpm exec vitest run --project integration tests/integration/backup-postgres-service.test.ts
CRAFLEET_TEST_POSTGRES_MAJOR=18 pnpm exec vitest run --project integration tests/integration/backup-postgres-service.test.ts
```

In PowerShell, set `$env:CRAFLEET_TEST_POSTGRES_MAJOR` before each run. Fixtures use pinned images and private networks; Docker is a test transport, while production calls official clients. Never point these tests at application databases.

After `pnpm build`, `pnpm test:completion` checks installed shells. Select a subset with `node tests/support/test-shell-completion.mjs bash zsh fish`. Unix tests require Python 3 and use disposable pseudo-terminals; PowerShell uses its native completion engine. Zsh uses `compinit -i -D` to exclude insecure inherited directories without prompting. These tests launch no Minecraft server.

## Distribution assets

Only `packages/cli` is published. Its [third-party notices](../packages/cli/THIRD_PARTY_NOTICES.md) cover dependencies bundled into the CLI and runner.
The [asset builder](../scripts/build-assets.mjs) copies the reader documents and demo after bundling the CLI and runner.

| Edit | Build output | What to commit |
| --- | --- | --- |
| `README.md`, `DEPRECATION.md`, `docs/files.md` | Packaged [README](../packages/cli/README.md), [deprecations](../packages/cli/DEPRECATION.md) and [files guide](../packages/cli/docs/files.md) | Originals and rebuilt mirrors |
| [Runtime settings](settings.md) and [catalog definitions](../packages/core/src/domain/settings.ts) | Generated catalog rows, JSON schemas and packaged settings page | Canonical sources and the refreshed table in `docs/settings.md` |
| [Demo GIF](assets/crafleet-demo.gif) | Copy under `packages/cli/docs/assets/` | Source GIF |

Use repository URLs for links from the mirrored documents to pages outside the tracked mirrors.
For example, the package contains `docs/settings.md` after a build but the copy is ignored in Git, so link to the canonical GitHub page.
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

The [shared addon development guide](../addons/README.md) covers Java formatting/lint, project configuration, deterministic builds, and runtime verification. `pnpm build:addons` discovers all addon projects and builds their configured Java targets with the pinned JDK 25.0.3. Build addons before installation tests or the CLI, which embeds their checksums. The `Addons` CI job uses the same common entry points. Read the [console protocol](../addons/console/implementation.md#development-and-protocol) before changing the transport. The [support table](console.md#support) lists eligible servers.

## Use the Crafleet skill

The [Crafleet skill](../skills/crafleet/SKILL.md) guides an AI assistant through project selection, consent, deployment and recovery.
Install it for the tool you use with one of the following commands.

```sh
gh skill install sya-ri/crafleet skills/crafleet
```

With the Skills CLI, use this command instead.

```sh
npx skills add sya-ri/crafleet --skill crafleet
```

The skill reads the installed CLI's help to check command availability.
It does not install the server, accept the Minecraft EULA or grant access to a host.
