# Real server fixtures

The fixture builder downloads the locked Paper and Velocity servers and compiles six test plugin JARs.
The build runs without starting a server or accepting the Minecraft EULA.
For package setup and consent before a test run, see [real-server checks](../../docs/development.md#real-servers).

```sh
node tests/fixtures/build.mjs --with-servers --verify-reproducible
```

The builder looks for the JDK pinned in `mise.toml` and `servers.lock.json`.
It checks `CRAFLEET_TEST_JAVA_HOME`, `JAVA_HOME` and `mise where java` in that order and validates both `java` and `javac`.
The JARs and JSON manifest go to `artifacts/fixtures/`, which Git ignores.
With `--offline`, every cached download must match the size and hash in the lock.

## Plugin contract

| Platform | ID / data directory | JARs |
| --- | --- | --- |
| Bukkit | `CrafleetBukkitFixture` | `bukkit-v1.jar`, `bukkit-v2.jar` |
| Paper | `CrafleetPaperFixture` | `paper-v1.jar`, `paper-v2.jar` |
| Velocity | `crafleetvelocityfixture` | `velocity-v1.jar`, `velocity-v2.jar` |

Revisions have descriptor versions `1.0.0` and `2.0.0`. Under `runtime/plugins/<ID>/`:

| File | Evidence |
| --- | --- |
| `enabled-version.txt` | Version loaded by Java, newline-terminated. |
| `saved-version.txt` | Version saved on graceful shutdown, newline-terminated. |
| `config.yml` | Created only on first startup; preserved afterward. |
| `observed-message.txt` | Configuration message read on enable. |
| `player-state.txt` | Persistent data, initially `fixture-player: original`. |
| `observed-player-state.txt` | Persistent value read on enable. |
| `events.log` | Ordered `enable:<version>` / `disable:<version>` events. |

After an update, compare `enabled-version.txt` with the version you expected Java to load.
After a restore, check `observed-player-state.txt` to see which value the plugin actually read.
Normal backups exclude logs.
The world restore test also compares the hash of Paper's modified `world/level.dat` before restarting.
It uses the pinned 26.2 `classic_flat` preset.

For reproducible builds, the builder supplies explicit descriptors, disables annotation processing with `-proc:none` and packages only the fixture classes and descriptors.
ZIP entries are sorted and uncompressed, with fixed timestamps and no manifest or debug data.
`--verify-reproducible` compares the SHA-256 hashes of two independent builds.

## Group and fault fixtures

Set `-Dcrafleet.fixture.sharedDirectory=<isolated-directory>` and `-Dcrafleet.fixture.instance=<unique-name>` for shared-writer tests. Each plugin creates `<name>.running` while enabled and removes it on graceful shutdown. Include the shared directory explicitly in backup patterns; a cold group snapshot must contain no running markers.

Only disposable fault tests enable `-Dcrafleet.fixture.allowFaults=true`. Then `stop-delay-ms.txt` delays shutdown up to ten seconds, and `crash.request` halts that JVM with exit code 17. Normal fixtures ignore both.

Repository-loss tests temporarily rename a test repository during shutdown.
Write-failure tests deny new entries in the stopped runtime root but leave `plugins/` writable.
This lets JAR replacement succeed before configuration fails.
Restore repository paths and permissions in `finally`.

On Windows, the deny rule applies only to the root, with no inheritance and no change to permission-management rights.
The Unix test rejects root because root can bypass the intended failure.

## Run and inspect

Use the [development guide](../../docs/development.md#real-servers) for package setup, EULA consent, and full-suite commands. For Velocity alone after building:

```sh
pnpm exec vitest run --project e2e tests/e2e/real-server.test.ts -t Velocity
```

Tests use fresh homes, projects, ports, and repositories. Confirm Java shutdown before deleting owned data. Paper needs explicitly supplied `CRAFLEET_E2E_EULA=true`; its first bootstrap may need network access. Register `${secret:TEST_MANAGEMENT_SECRET}` through the fixture environment before capturing generated configuration.

Failed runs retain `.test-tmp/real-e2e-*/`; `CRAFLEET_E2E_KEEP=true` also keeps successes. `diagnostics/` contains command outcomes, a bounded redacted log tail, and shutdown status. Upload that directory, not raw runtime or backup data. `CRAFLEET_E2E_PACKAGE` selects the verified tarball for an isolated installation outside the workspace.

## Updating locks

Update locks deliberately from [official Fill API](https://docs.papermc.io/misc/downloads-service/) STABLE builds. Record version, build, URL, size, and SHA-256; verify downloaded bytes. API artifacts come from the [PaperMC Maven repository](https://repo.papermc.io/repository/maven-public/) with published hashes. Pin Velocity snapshots to their timestamped filenames. See [Paper setup](https://docs.papermc.io/paper/dev/project-setup/) and [Velocity setup](https://docs.papermc.io/velocity/dev/creating-your-first-plugin/) when updating fixture dependencies.
