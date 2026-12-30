# Official addon development

Each addon has its own source, dependency lock and server tests.
All addons use the same build commands and the `Addons` CI job.
The [console addon](console/README.md) includes a [protocol description](console/implementation.md#development-and-protocol) and a [list of supported servers](../docs/console.md#support).

To enable Tab completion on a running server project, follow the [installation guide](../docs/console.md#installation).

## Commands

Use the repository's pinned toolchain, including JDK 25.0.5.1:

```sh
pnpm format:java
pnpm check:java
pnpm build:addons
node addons/build.mjs --offline --verify-reproducible
node tests/support/test-addon-tooling.mjs
```

`pnpm format`, `pnpm check:fix` and `pnpm check` also cover the Java sources in addons and server fixtures.
The scripts run [google-java-format](https://github.com/google/google-java-format) in AOSP mode with four-space indentation.
Use `--cleanup=false` to match the scripts when running the formatter directly.
[Checkstyle](https://checkstyle.org/) enforces braces, one statement per line, separate variable declarations, explicit imports and basic correctness checks.
After `pnpm check:fix`, fix any remaining lint violations by hand.

The first run downloads the tools to `.tools/java/`.
Every run verifies their sizes and SHA-256 hashes against [the tool lock](../scripts/java-tools.lock.json).
The lock also records versions and download URLs.
The lint rules live in [checkstyle.xml](../scripts/checkstyle.xml).

To require cached tools, use `node scripts/java-quality.mjs check --offline` or `node scripts/java-quality.mjs format --offline`.
The tools look for a JDK in `CRAFLEET_TEST_JAVA_HOME`, then `JAVA_HOME`, then `mise where java`.
The server can use a different Java version.

## Project layout

Each direct child directory of `addons/` is a project with:

- `addon.json`: build targets, their Java `release`, and compile-time dependency names.
- `dependencies.lock.json`: dependency URLs, sizes, and SHA-256 hashes. An optional mirror is used when the primary returns HTTP 429 or a server error, with the same size and checksum checks.
- `common/`: optional Java sources shared by the project's targets.
- `<target>/`: target-specific Java sources.
- `resources/<target>/`: optional files copied into that target's JAR. JSON/YAML descriptors replace `@VERSION@` with the CLI version and normalize line endings; other resources retain their bytes.
- `test-servers.mjs`: the project's server compatibility and behavior tests.

Use the `dev.s7a.crafleet.<addon>` Java package namespace and matching source directories. Keep platform descriptors' entrypoint class names in sync with that namespace.

[The builder](build.mjs) discovers projects through [projects.mjs](projects.mjs) and compiles each target with `--release`.
Each JAR contains only the project's classes, resources and license.
Compile-time dependencies stay outside it.
Look for `crafleet-<addon>-<target>.jar`, `SHA256SUMS` and `manifest.json` in `artifacts/<addon>/`.
With `--verify-reproducible`, the builder compares the JAR hashes with a second clean build using cached dependencies.

Rebuild the CLI after an addon changes because the CLI embeds each artifact's hash.
A new addon also needs an entry in the CLI catalog, compatibility rules and release assets.
The shared builder and CI job pick it up from its directory.

## Runtime verification and CI

The console addon runs on four Temurin builds in the [Addons job](../.github/workflows/ci.yml).
To run the same builds locally, install the extra JDKs from the repository root and point the test runner at each Java home.
The build JDK comes from [mise.toml](../mise.toml).

```sh
java8=java@temurin-8.0.514+1
java17=java@temurin-17.0.21.1+2
java21=java@temurin-21.0.13.1+2.0.LTS
mise install "$java8" "$java17" "$java21"
export CRAFLEET_JAVA8="$(mise where "$java8")"
export CRAFLEET_JAVA17="$(mise where "$java17")"
export CRAFLEET_JAVA21="$(mise where "$java21")"
export CRAFLEET_JAVA25="$(mise where java)"
```

The version strings differ because `actions/setup-java` encodes the fourth version component in the build metadata.
For example, mise's `17.0.21.1+2` is `17.0.21+100000002` in CI.

After building the addons, set `CRAFLEET_E2E_EULA=true` for Paper tests only if you have accepted the [Minecraft EULA](https://www.minecraft.net/eula).
Run the server tests in the same shell.

```sh
pnpm test:addons
```

[The test runner](test-servers.mjs) discovers the same projects, passes arguments such as `--prepare` to each test script and stops at the first failure.
Each project defines its own server matrix and behavior checks.
Results go to `artifacts/<addon>/runtime-verification.json` and logs to `.test-tmp/addon-*/addon-*.log`.

The `Addons` CI job checks Java, tests the tooling, builds each addon twice and runs the server tests.
`All supported environments` requires this job to pass.
Its artifacts include test results and diagnostics for every addon.

To check the build tools without launching Minecraft, run `node tests/support/test-addon-tooling.mjs` after `pnpm check:java`.
It uses temporary projects and the cached Java tools to check project discovery, bytecode targets, resources and failure handling.
