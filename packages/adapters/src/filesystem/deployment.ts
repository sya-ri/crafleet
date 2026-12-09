import { randomUUID } from "node:crypto";
import {
    chmod,
    copyFile,
    lstat,
    mkdir,
    readdir,
    rename,
    rm,
} from "node:fs/promises";
import path from "node:path";
import {
    type ArtifactStore,
    assertRuntimeAccess,
    assertStopped,
    type BackupService,
    CrafleetError,
    coldBackup,
    diagnosticsFailed,
    LIVE_DEPLOY_WARNING,
    type LifecyclePorts,
    type LiveOperationOptions,
    progressScope,
    progressStep,
    restartServer,
    snapshotEqual,
    stableStringify,
    startServer,
} from "@crafleet/core";
import { NodeServerController } from "../runtime/controller.js";
import { readRuntimeIntent, writeRuntimeIntent } from "../runtime/intent.js";
import { inspectJava } from "../runtime/java.js";
import {
    captureRuntimeSettings,
    runtimeLimit,
    withRuntimeSettings,
    withSettingsMethods,
} from "../settings.js";
import { checkBackupSpace } from "./backup-files.js";
import { NodeConfigManager } from "./config.js";
import {
    ensureRuntimeEulaConsent,
    hasAcceptedEula,
    type OwnedEulaOperationJournal,
} from "./eula.js";
import type { RequestEulaConsent } from "./eula-consent.js";
import { fileSha256 } from "./file-hash.js";
import { artifactContext } from "./installations.js";
import {
    assertNoSymlinks,
    exists,
    listFiles,
    readJson,
    withMutex,
    writeJson,
} from "./io.js";
import { ensurePrivateDirectory } from "./private.js";
import {
    hasRecoveryJournal,
    type ProjectContext,
    recoveryJournalPaths,
} from "./projects.js";
import { prepareManagementServerSecret } from "./secrets.js";
import {
    type Installation,
    installationJars as jars,
    readState,
    saveState,
    validateInstallation,
} from "./state.js";

export interface DeployJournal {
    schemaVersion: 1;
    phase: "applying" | "applied";
    previous: Installation | null;
    next: Installation;
    createdJars: string[];
    live?: { paths: string[]; operationId: string };
}

function livePaths(
    previous: Installation | null,
    next: Installation,
): string[] {
    const unsupported = () => {
        throw new CrafleetError(
            "LIVE_DEPLOY_UNSUPPORTED",
            "Running deployment requires an active installation with unchanged JARs and launch settings, and only YAML, JSON, TOML or properties file changes.",
            3,
            "Use crafleet restart to apply this pending installation after shutdown.",
        );
    };
    if (
        !previous ||
        stableStringify(previous.manifest.server) !==
            stableStringify(next.manifest.server) ||
        stableStringify(previous.manifest.java ?? null) !==
            stableStringify(next.manifest.java ?? null) ||
        previous.config.mode !== next.config.mode
    )
        unsupported();
    const before = jars(previous);
    const after = jars(next);
    if (
        before.size !== after.size ||
        [...after].some(
            ([relative, artifact]) =>
                before.get(relative)?.sha256 !== artifact.sha256,
        )
    )
        unsupported();
    const changed = next.config.files.filter(
        (file) => !snapshotEqual(file.content, file.runtime),
    );
    if (
        changed.some(
            (file) =>
                !["yaml", "json", "toml", "properties"].includes(file.format) ||
                [file.runtime, file.content].some(
                    (value) => value !== null && typeof value !== "string",
                ),
        )
    )
        unsupported();
    return changed.map((file) => file.relative);
}
interface JarProbe {
    hashes: Map<string, string | null>;
    createdJars: string[];
}

export class NodeDeploymentManager {
    readonly controller: NodeServerController;
    constructor(
        readonly context: ProjectContext,
        readonly artifacts: ArtifactStore,
        readonly backupService?: BackupService,
        runnerEntry?: string,
        readonly checkpoint?: (stage: string) => Promise<void>,
        readonly options: LiveOperationOptions & {
            offline?: boolean;
            signal?: AbortSignal;
            onProgress?: import("@crafleet/core").ProgressObserver;
            requestEulaConsent?: RequestEulaConsent;
        } = {},
    ) {
        const settings = context.settings ?? captureRuntimeSettings();
        this.controller = withRuntimeSettings(
            settings,
            () =>
                new NodeServerController(
                    context.dir,
                    context.home,
                    runnerEntry,
                    this.options.signal,
                    this.options.onProgress,
                ),
        );
        withSettingsMethods(this, settings);
    }

    private get feedback() {
        return {
            ...(this.options.signal ? { signal: this.options.signal } : {}),
            ...(this.options.onProgress
                ? { onProgress: this.options.onProgress }
                : {}),
        };
    }
    private config(installation?: Installation): NodeConfigManager {
        const manifest = installation?.manifest ?? this.context.manifest;
        return new NodeConfigManager(
            this.context.dir,
            manifest.secrets,
            manifest.files ? "files" : "config",
            this.checkpoint,
            this.options.onProgress,
            { patterns: manifest.files?.patterns },
        );
    }
    private get journalFile(): string {
        return path.join(this.context.dir, ".crafleet/deploy.json");
    }
    private async prepareEula(
        candidate: Installation,
        applyPending: boolean,
        materialize: boolean,
        ownedJournal?: OwnedEulaOperationJournal,
    ): Promise<void> {
        if (candidate.manifest.server.type !== "paper") return;
        if (!materialize && applyPending) {
            const staged = candidate.config.files.find(
                (file) => file.relative === "eula.txt",
            );
            if (staged !== undefined) {
                if (
                    typeof staged.content !== "string" ||
                    !hasAcceptedEula(staged.content)
                )
                    throw new CrafleetError(
                        "EULA_MANAGED",
                        "The pending eula.txt does not record acceptance, so it cannot be changed implicitly during launch.",
                        3,
                        `Update ${candidate.manifest.files ? "files" : "config"}/eula.txt explicitly and run crafleet install, or remove that managed file and rebuild pending.`,
                    );
                return;
            }
        }
        await ensureRuntimeEulaConsent(
            { ...this.context, manifest: candidate.manifest },
            this.options.requestEulaConsent,
            this.options.signal,
            materialize,
            ownedJournal,
        );
    }
    async plan() {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "plan",
            "Inspecting deployment",
            async () => {
                const state = await readState(this.context.dir);
                const status = await this.controller.status();
                return {
                    status: {
                        ...status,
                        intent:
                            (await readRuntimeIntent(this.context.dir))
                                ?.desired ?? null,
                    },
                    active: state.active?.id ?? null,
                    pending: state.pending?.id ?? null,
                    plugins: state.pending
                        ? Object.keys(state.pending.lock.plugins)
                        : [],
                    configuration:
                        state.pending?.config.files.map(
                            (file) => file.relative,
                        ) ?? [],
                    recoveryRequired: await exists(this.journalFile),
                    ...(status.status === "running" &&
                    state.active &&
                    status.activeId !== state.active.id
                        ? { activation: "unconfirmed" as const }
                        : {}),
                };
            },
        );
    }
    private async needsBackup(
        active: Installation | undefined,
    ): Promise<boolean> {
        if (active) return true;
        return (await listFiles(path.join(this.context.dir, "runtime"))).some(
            (file) => file !== "eula.txt",
        );
    }
    async preflight(applyPending: boolean, launch = true): Promise<void> {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "preflight",
            "Checking deployment prerequisites",
            async () => {
                this.options.signal?.throwIfAborted();
                if (await hasRecoveryJournal(this.context))
                    throw new CrafleetError(
                        "RECOVERY_REQUIRED",
                        "An interrupted operation must be recovered first.",
                        4,
                    );
                const state = await readState(this.context.dir);
                const candidate = applyPending ? state.pending : state.active;
                if (!candidate)
                    throw new CrafleetError(
                        "NOT_INSTALLED",
                        "No prepared installation. Run crafleet install first.",
                        3,
                    );
                await this.probeJars(
                    candidate,
                    applyPending ? (state.active ?? null) : candidate,
                );
                await assertNoSymlinks(this.context.dir, "runtime/plugins");
                if (applyPending) {
                    const bytes = (installation: Installation | null) =>
                        (installation?.config.files.reduce(
                            (total, file) =>
                                total +
                                (typeof file.content === "object" &&
                                file.content !== null
                                    ? file.content.size
                                    : typeof file.content === "string"
                                      ? Buffer.byteLength(file.content)
                                      : 0),
                            0,
                        ) ?? 0) +
                        [...jars(installation).values()].reduce(
                            (total, artifact) => total + artifact.size,
                            0,
                        );
                    const required = Math.max(
                        bytes(candidate),
                        bytes(state.active ?? null),
                    );
                    if (!Number.isSafeInteger(required))
                        throw new CrafleetError(
                            "RUNTIME_SPACE",
                            "The prepared JAR set exceeds safely measurable runtime capacity.",
                            3,
                        );
                    try {
                        // Runtime may be on a different volume from the cache and restic
                        // staging directory. Allow a conservative full copy plus margin.
                        await checkBackupSpace(
                            await assertNoSymlinks(this.context.dir, "runtime"),
                            required,
                        );
                    } catch (error) {
                        if (
                            error instanceof CrafleetError &&
                            error.code === "BACKUP_SPACE"
                        )
                            throw new CrafleetError(
                                "RUNTIME_SPACE",
                                "Insufficient free space on the runtime volume for JAR staging and rollback copies.",
                                3,
                            );
                        throw error;
                    }
                }
                const java = await inspectJava(candidate.manifest);
                if (diagnosticsFailed(java.diagnostics))
                    throw new CrafleetError(
                        "JAVA_UNSUITABLE",
                        "Java is unavailable or incompatible. Run crafleet doctor.",
                        3,
                    );
                if (
                    applyPending &&
                    this.backupService &&
                    (await this.needsBackup(state.active))
                ) {
                    await this.backupService.prepare(this.options);
                    await this.backupService.preflight(this.feedback);
                }
                const context = artifactContext(
                    { ...this.context, manifest: candidate.manifest },
                    this.options,
                );
                for (const artifact of [
                    candidate.lock.server,
                    ...Object.values(candidate.lock.plugins),
                ])
                    await this.artifacts.ensure(artifact, context);
                if (launch)
                    await this.prepareEula(candidate, applyPending, false);
            },
        );
    }
    async backupActive(): Promise<unknown> {
        if (!this.backupService) return undefined;
        const backup = this.backupService;
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "backupActive",
            "Backing up active installation",
            async () => {
                const state = await readState(this.context.dir);
                if (!(await this.needsBackup(state.active))) return undefined;
                assertStopped((await this.controller.status()).status);
                return backup.create(
                    { installation: state.active ?? null },
                    this.feedback,
                );
            },
        );
    }
    private async runtimeJar(relative: string): Promise<string | null> {
        const file = await assertNoSymlinks(
            path.join(this.context.dir, "runtime"),
            relative,
        );
        if (!(await exists(file))) return null;
        if (!(await lstat(file)).isFile())
            throw new CrafleetError(
                "JAR_TYPE",
                "A managed JAR target is not a regular file.",
                3,
            );
        return fileSha256(file);
    }

    /** Read every target before the journal or any runtime mutation is created. */
    private async probeJars(
        installation: Installation,
        previous: Installation | null,
        recovering = false,
    ): Promise<JarProbe> {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "probeJars",
            "Verifying runtime artifacts",
            async () => {
                const runtime = path.join(this.context.dir, "runtime");
                await assertNoSymlinks(runtime, "plugins");
                const next = jars(installation);
                const old = jars(previous);
                const targets = [...new Set([...next.keys(), ...old.keys()])];
                if (
                    new Set(targets.map((relative) => relative.toLowerCase()))
                        .size !== targets.length
                )
                    throw new CrafleetError(
                        "JAR_PATH",
                        "Installation changes a JAR filename only by letter case; import it explicitly before deploying.",
                        3,
                    );
                if (await exists(path.join(runtime, "plugins"))) {
                    for (const entry of await readdir(
                        path.join(runtime, "plugins"),
                    )) {
                        if (
                            entry.toLowerCase().endsWith(".jar") &&
                            !next.has(`plugins/${entry}`) &&
                            !old.has(`plugins/${entry}`)
                        )
                            throw new CrafleetError(
                                "UNMANAGED_JAR",
                                "An unmanaged plugin JAR exists; import it before applying.",
                                3,
                            );
                    }
                }
                const hashes = new Map<string, string | null>();
                const createdJars: string[] = [];
                for (const relative of targets) {
                    const current = await this.runtimeJar(relative);
                    hashes.set(relative, current);
                    const before = old.get(relative);
                    const after = next.get(relative);
                    if (recovering) {
                        if (
                            current !== null &&
                            current !== before?.sha256 &&
                            current !== after?.sha256
                        )
                            throw new CrafleetError(
                                "JAR_DRIFT",
                                "Runtime JARs changed outside the interrupted deployment; recovery requires review.",
                                4,
                            );
                    } else if (before) {
                        if (current !== before.sha256)
                            throw new CrafleetError(
                                "JAR_DRIFT",
                                "An active JAR is missing or changed outside Crafleet; import or restore it before deploying.",
                                3,
                            );
                    } else if (
                        current !== null &&
                        (previous !== null || current !== after?.sha256)
                    ) {
                        throw new CrafleetError(
                            "UNMANAGED_JAR",
                            "An existing JAR has the target filename but different content; import it before applying.",
                            3,
                        );
                    }
                    if (after && current === null) createdJars.push(relative);
                }
                return { hashes, createdJars };
            },
        );
    }

    private async replaceJars(
        installation: Installation,
        remove: Installation | null,
        expected: ReadonlyMap<string, string | null>,
    ): Promise<void> {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "replaceJars",
            "Applying runtime artifacts",
            async () => {
                const runtime = path.join(this.context.dir, "runtime");
                await assertNoSymlinks(runtime, "plugins");
                await mkdir(path.join(runtime, "plugins"), { recursive: true });
                const next = jars(installation);
                const previous = jars(remove);
                for (const [relative, artifact] of next) {
                    this.options.signal?.throwIfAborted();
                    const current = await this.runtimeJar(relative);
                    if (current !== expected.get(relative))
                        throw new CrafleetError(
                            "JAR_DRIFT",
                            "Runtime JARs changed after deployment preflight.",
                            3,
                        );
                    if (current !== artifact.sha256) {
                        const source = await this.artifacts.ensure(
                            artifact,
                            artifactContext(
                                {
                                    ...this.context,
                                    manifest: installation.manifest,
                                },
                                {
                                    offline: true,
                                    ...this.feedback,
                                },
                            ),
                        );
                        const target = await assertNoSymlinks(
                            runtime,
                            relative,
                        );
                        const temporary = path.join(
                            path.dirname(target),
                            `.crafleet-${randomUUID()}.tmp`,
                        );
                        try {
                            await copyFile(source, temporary);
                            await chmod(temporary, 0o600);
                            if (
                                (await fileSha256(temporary)) !==
                                artifact.sha256
                            )
                                throw new CrafleetError(
                                    "ARTIFACT_HASH",
                                    "The staged JAR does not match its locked checksum.",
                                    3,
                                );
                            if ((await this.runtimeJar(relative)) !== current)
                                throw new CrafleetError(
                                    "JAR_DRIFT",
                                    "Runtime JARs changed before replacement.",
                                    3,
                                );
                            await rename(temporary, target);
                        } finally {
                            await rm(temporary, { force: true });
                        }
                    }
                    await this.checkpoint?.(`jar:${relative}`);
                }
                for (const relative of previous.keys())
                    if (!next.has(relative)) {
                        if (
                            (await this.runtimeJar(relative)) !==
                            expected.get(relative)
                        )
                            throw new CrafleetError(
                                "JAR_DRIFT",
                                "A removed JAR changed after deployment preflight.",
                                3,
                            );
                        await rm(await assertNoSymlinks(runtime, relative), {
                            force: true,
                        });
                    }
            },
        );
    }
    async applyPrepared(): Promise<void> {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "applyPrepared",
            "Applying prepared installation",
            async () => {
                this.options.signal?.throwIfAborted();
                assertStopped((await this.controller.status()).status);
                const state = await readState(this.context.dir);
                if (!state.pending) return;
                if (await exists(this.journalFile))
                    throw new CrafleetError(
                        "RECOVERY_REQUIRED",
                        "Recover the interrupted deployment before applying another one.",
                        4,
                    );
                await this.config(state.pending).assertUnchanged(
                    state.pending.config,
                );
                const probe = await this.probeJars(
                    state.pending,
                    state.active ?? null,
                );
                const journal: DeployJournal = {
                    schemaVersion: 1,
                    phase: "applying",
                    previous: state.active ?? null,
                    next: state.pending,
                    createdJars: probe.createdJars,
                };
                await assertNoSymlinks(
                    this.context.dir,
                    ".crafleet/deploy.json",
                );
                await writeJson(this.journalFile, journal);
                try {
                    await this.replaceJars(
                        state.pending,
                        state.active ?? null,
                        probe.hashes,
                    );
                    await this.config(state.pending).apply(
                        state.pending.config,
                    );
                    await this.checkpoint?.("configuration");
                    await saveState(this.context.dir, {
                        schemaVersion: 1,
                        active: state.pending,
                    });
                    await writeJson(this.journalFile, {
                        ...journal,
                        phase: "applied",
                    });
                    await rm(this.journalFile);
                } catch {
                    throw new CrafleetError(
                        "DEPLOY_INTERRUPTED",
                        "Deployment interrupted. The server was not started. Run crafleet recover.",
                        4,
                    );
                }
            },
        );
    }
    private ports(prepared: () => void = () => {}): LifecyclePorts {
        return {
            status: () => this.controller.status(),
            hasPending: async () =>
                Boolean((await readState(this.context.dir)).pending),
            preflight: async (pending) => {
                await this.preflight(pending);
                await writeRuntimeIntent(this.context.dir, "stopped");
                prepared();
            },
            stop: () => this.controller.stop(),
            verifyConfig: async () => {
                const pending = (await readState(this.context.dir)).pending;
                if (pending)
                    await this.config(pending).assertUnchanged(pending.config);
            },
            backup: () => this.backupActive(),
            apply: () => this.applyPrepared(),
            spawn: () => this.spawnActive(),
        };
    }
    /**
     * The caller must hold the project or workspace operation lock.
     * An expected ID prevents recovery paths from starting a different active installation.
     */
    async spawnActive(
        expectedActiveId?: string,
        ownedJournal?: OwnedEulaOperationJournal,
    ) {
        const active = (await readState(this.context.dir)).active;
        if (
            !active ||
            (expectedActiveId !== undefined && active.id !== expectedActiveId)
        )
            throw new CrafleetError(
                "ACTIVE_MISSING",
                expectedActiveId
                    ? "The expected active installation is no longer active."
                    : "No active installation.",
                3,
            );
        const activeId = expectedActiveId ?? active.id;
        const status = await this.controller.status();
        // A matching running process is already the requested outcome; never touch its runtime files.
        if (status.status === "running") {
            if (status.activeId !== activeId)
                throw new CrafleetError(
                    "ACTIVE_MISMATCH",
                    "A different active installation is already running.",
                    3,
                );
            return status;
        }
        assertStopped(status.status);
        await this.prepareEula(active, false, true, ownedJournal);
        await prepareManagementServerSecret(
            this.context.dir,
            active.manifest.server,
            active.manifest.secrets,
        );
        return this.controller.start(activeId);
    }
    private operate<T>(operation: () => Promise<T>): Promise<T> {
        return withMutex(
            path.join(this.context.lockRoot, ".crafleet/operation.lock"),
            operation,
        );
    }
    start(activeOnly = false) {
        return this.launch(startServer, activeOnly);
    }
    restart(activeOnly = false) {
        return this.launch(restartServer, activeOnly);
    }
    private launch(operation: typeof startServer, activeOnly: boolean) {
        return this.operate(async () => {
            let prepared = false;
            try {
                const result = await operation(
                    this.ports(() => {
                        prepared = true;
                    }),
                    activeOnly,
                );
                await writeRuntimeIntent(this.context.dir, "running");
                return result;
            } catch (error) {
                if (prepared) await this.stopAfterFailure();
                throw error;
            }
        });
    }
    private async stopAfterFailure(): Promise<void> {
        await writeRuntimeIntent(this.context.dir, "stopped");
        const status = await this.controller.status();
        if (["running", "starting", "stopping"].includes(status.status))
            await this.controller.stop();
    }
    stop(force = false) {
        return this.operate(async () => {
            await writeRuntimeIntent(this.context.dir, "stopped");
            return this.controller.stop(force);
        });
    }
    /** Read-only preflight; the caller owns the lifecycle lock for a real operation. */
    async prepareLiveDeployment(
        dryRun = false,
    ): Promise<DeployJournal | undefined> {
        assertRuntimeAccess((await this.controller.status()).status, {
            ...this.options,
            force: true,
            dryRun,
        });
        if (await hasRecoveryJournal(this.context))
            throw new CrafleetError(
                "RECOVERY_REQUIRED",
                "Recover the interrupted operation before deploying settings.",
                4,
            );
        const state = await readState(this.context.dir);
        if (!state.pending) return undefined;
        const paths = livePaths(state.active ?? null, state.pending);
        await this.probeJars(state.pending, state.active ?? null);
        await this.config(state.pending).assertUnchanged(
            state.pending.config,
            paths,
        );
        return {
            schemaVersion: 1,
            phase: "applying",
            previous: state.active ?? null,
            next: state.pending,
            createdJars: [],
            live: { paths, operationId: randomUUID() },
        };
    }
    private liveBackupPath(journal: DeployJournal): string {
        return path.join(
            this.context.dir,
            ".crafleet/live-deploy",
            `${journal.live?.operationId}.json`,
        );
    }
    /** Persist all preimages before changing any runtime file. */
    async stageLiveDeployment(journal: DeployJournal): Promise<void> {
        if (!journal.live) throw new Error("Missing live deployment selection");
        await ensurePrivateDirectory(
            await assertNoSymlinks(this.context.dir, ".crafleet/live-deploy"),
        );
        await writeJson(this.liveBackupPath(journal), {
            schemaVersion: 1,
            activeId: journal.previous?.id,
            nextId: journal.next.id,
            config: {
                ...journal.next.config,
                files: journal.next.config.files.filter((file) =>
                    journal.live?.paths.includes(file.relative),
                ),
            },
        });
        await writeJson(
            await assertNoSymlinks(this.context.dir, ".crafleet/deploy.json"),
            journal,
        );
        await this.checkpoint?.("live:prepared");
    }
    async commitLiveDeployment(
        journal: DeployJournal,
        retainJournal = false,
    ): Promise<void> {
        if (!journal.live) throw new Error("Missing live deployment selection");
        try {
            this.options.signal?.throwIfAborted();
            assertRuntimeAccess((await this.controller.status()).status, {
                force: true,
            });
            const state = await readState(this.context.dir);
            if (
                stableStringify(state.active ?? null) !==
                    stableStringify(journal.previous) ||
                stableStringify(state.pending ?? null) !==
                    stableStringify(journal.next)
            )
                throw new CrafleetError(
                    "CONFIG_STALE",
                    "Installation metadata changed after live deployment preflight.",
                    3,
                );
            await this.probeJars(journal.next, journal.previous);
            await this.config(journal.next).apply(
                journal.next.config,
                journal.live.paths,
            );
            await this.checkpoint?.("live:configuration");
            if (
                stableStringify(await readState(this.context.dir)) !==
                stableStringify(state)
            )
                throw new CrafleetError(
                    "CONFIG_STALE",
                    "Installation metadata changed during live deployment.",
                    3,
                );
            await saveState(this.context.dir, {
                schemaVersion: 1,
                active: journal.next,
            });
            await writeJson(this.journalFile, { ...journal, phase: "applied" });
            await this.checkpoint?.("live:applied");
            if (!retainJournal) await rm(this.journalFile);
        } catch {
            if (
                !retainJournal &&
                !this.options.signal?.aborted &&
                (await this.rollbackFailedLiveDeployment(journal))
            )
                throw new CrafleetError(
                    "LIVE_DEPLOY_ROLLED_BACK",
                    "Settings deployment failed and its changes were rolled back. Java and runtime intent were unchanged.",
                    3,
                    "Inspect crafleet files diff, then prepare the settings again before retrying.",
                );
            throw new CrafleetError(
                "DEPLOY_INTERRUPTED",
                "Settings deployment interrupted; Java and runtime intent were not changed.",
                4,
                retainJournal
                    ? "Stop the recovery group, then run crafleet recover."
                    : "Stop the server and run crafleet recover to roll back, or review the settings and use crafleet recover --keep-runtime to retain them.",
            );
        }
    }

    private async rollbackFailedLiveDeployment(
        journal: DeployJournal,
    ): Promise<boolean> {
        if (!journal.live) return false;
        try {
            assertRuntimeAccess((await this.controller.status()).status, {
                force: true,
            });
            const before = {
                schemaVersion: 1,
                active: journal.previous,
                pending: journal.next,
            };
            if (
                stableStringify(await readState(this.context.dir)) !==
                stableStringify(before)
            )
                return false;
            await this.probeJars(journal.next, journal.previous);
            await this.config(journal.next).restore(
                journal.next.config,
                journal.live.paths,
            );
            await rm(this.journalFile);
            return true;
        } catch {
            // Retain the journal if an external edit or an I/O failure makes rollback unsafe.
            return false;
        }
    }

    async liveDeploymentResult(journal: DeployJournal | undefined) {
        return {
            ...(await this.plan()),
            ...(journal?.live
                ? {
                      live: {
                          files: journal.live.paths,
                          activation: "unconfirmed" as const,
                          backupPath: this.liveBackupPath(journal),
                      },
                  }
                : {}),
        };
    }
    async apply(dryRun = false, force = false): Promise<unknown> {
        if (dryRun) {
            const status = (await this.controller.status()).status;
            if (status === "running") {
                assertRuntimeAccess(
                    status,
                    { ...this.options, force, dryRun },
                    {
                        ...LIVE_DEPLOY_WARNING,
                        target: this.context.manifest.name,
                    },
                );
                if (!force) return this.plan();
                const journal = await this.prepareLiveDeployment(true);
                return {
                    ...(await this.plan()),
                    live: {
                        files: journal?.live?.paths ?? [],
                        activation: "unconfirmed",
                        forceRequired: true,
                    },
                };
            }
            return this.plan();
        }
        return this.operate(async () => {
            const running = assertRuntimeAccess(
                (await this.controller.status()).status,
                { ...this.options, force },
                { ...LIVE_DEPLOY_WARNING, target: this.context.manifest.name },
            );
            if (running) {
                const journal = await this.prepareLiveDeployment();
                if (journal) {
                    await this.stageLiveDeployment(journal);
                    await this.commitLiveDeployment(journal);
                }
                return this.liveDeploymentResult(journal);
            }
            await writeRuntimeIntent(this.context.dir, "stopped");
            if (!(await readState(this.context.dir)).pending)
                return this.plan();
            await this.preflight(true, false);
            const pending = (await readState(this.context.dir)).pending;
            if (pending)
                await this.config(pending).assertUnchanged(pending.config);
            await this.backupActive();
            await this.applyPrepared();
            return this.plan();
        });
    }
    async discard(dryRun = false): Promise<void> {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "discard",
            "Discarding pending installation",
            async () => {
                if (dryRun) return;
                await this.operate(async () => {
                    if (await exists(this.journalFile))
                        throw new CrafleetError(
                            "RECOVERY_REQUIRED",
                            "Recover deployment before discarding pending.",
                            4,
                        );
                    const state = await readState(this.context.dir);
                    delete state.pending;
                    await saveState(this.context.dir, state);
                });
            },
        );
    }
    async createBackup(leaveStopped = false): Promise<unknown> {
        if (!this.backupService)
            throw new CrafleetError(
                "BACKUP_REQUIRED",
                "Configure a backup repository first.",
                3,
            );
        const backup = this.backupService;
        return this.operate(async () => {
            let prepared = false;
            try {
                const result = await coldBackup(
                    {
                        ...this.ports(),
                        preflight: async () => {
                            await backup.prepare(this.options);
                            await backup.preflight(
                                this.options.signal
                                    ? { signal: this.options.signal }
                                    : {},
                            );
                            await writeRuntimeIntent(
                                this.context.dir,
                                "stopped",
                            );
                            prepared = true;
                        },
                        create: async () =>
                            backup.create(
                                {
                                    installation:
                                        (await readState(this.context.dir))
                                            .active ?? null,
                                },
                                this.options.signal
                                    ? { signal: this.options.signal }
                                    : {},
                            ),
                    },
                    leaveStopped,
                );
                if (result.resumed)
                    await writeRuntimeIntent(this.context.dir, "running");
                return result;
            } catch (error) {
                if (prepared) await this.stopAfterFailure();
                throw error;
            }
        });
    }
    private async keepLiveRuntime(
        journal: DeployJournal,
        dryRun: boolean,
    ): Promise<{ recovered: boolean; archivedJournal: string }> {
        const { live, previous, next } = journal;
        const project = this.context;
        if (
            !live ||
            !previous ||
            previous.manifest.backup?.group ||
            next.manifest.backup?.group
        )
            throw new CrafleetError(
                "KEEP_RUNTIME_UNSUPPORTED",
                "Keeping runtime requires a standalone settings-only deployment journal.",
                3,
            );
        const state = await readState(project.dir);
        const before = { schemaVersion: 1, active: previous, pending: next };
        const abandoned = { schemaVersion: 1 as const, active: previous };
        const committed = { schemaVersion: 1, active: next };
        const fingerprint = stableStringify(state);
        const dropPending =
            journal.phase === "applying" &&
            fingerprint === stableStringify(before);
        if (
            !dropPending &&
            fingerprint !== stableStringify(committed) &&
            (journal.phase !== "applying" ||
                fingerprint !== stableStringify(abandoned))
        )
            throw new CrafleetError(
                "CONFIG_RECOVERY_REQUIRED",
                "Installation metadata changed outside the live deployment; recovery requires review.",
                4,
            );
        await this.probeJars(next, previous);
        const archiveDir = await assertNoSymlinks(
            project.dir,
            ".crafleet/live-deploy",
        );
        const archivedJournal = await assertNoSymlinks(
            archiveDir,
            `${live.operationId}.abandoned-journal.json`,
        );
        if (await exists(archivedJournal))
            throw new CrafleetError(
                "JOURNAL_ARCHIVE_EXISTS",
                "A journal archive already exists at the destination; nothing was replaced.",
                4,
            );
        if (!dryRun) {
            await ensurePrivateDirectory(archiveDir);
            // Keep the journal until pending is discarded. A retry accepts the exact
            // state with the pending entry already removed.
            if (dropPending) await saveState(project.dir, abandoned);
            await rename(this.journalFile, archivedJournal);
        }
        return { recovered: true, archivedJournal };
    }

    async recover(
        dryRun = false,
        rollbackApplied = false,
        mode?: "keep-runtime",
    ): Promise<{ recovered: boolean; archivedJournal?: string }> {
        return progressStep(
            progressScope(this.options.onProgress, this.context.manifest.name),
            "recover",
            "Recovering deployment",
            async () => {
                const operation = async () => {
                    const { status } = await this.controller.status();
                    if (mode !== "keep-runtime" || status !== "running")
                        assertStopped(status);
                    if (mode === "keep-runtime") {
                        if (this.context.manifest.backup?.group)
                            throw new CrafleetError(
                                "KEEP_RUNTIME_UNSUPPORTED",
                                "Keeping runtime is a standalone project operation.",
                                3,
                            );
                        for (const file of recoveryJournalPaths(this.context)) {
                            if (
                                file !== this.journalFile &&
                                (await exists(file))
                            )
                                throw new CrafleetError(
                                    "RECOVERY_REQUIRED",
                                    "Resolve the other interrupted operation before keeping runtime.",
                                    4,
                                );
                        }
                    }
                    await assertNoSymlinks(
                        this.context.dir,
                        ".crafleet/deploy.json",
                    );
                    if (!(await exists(this.journalFile)))
                        return { recovered: false };
                    if (
                        (await lstat(this.journalFile)).size >
                        runtimeLimit("state.maxDeployJournalBytes")
                    )
                        throw new CrafleetError(
                            "JOURNAL_INVALID",
                            "Deployment journal exceeds its size limit.",
                            4,
                        );
                    let raw: DeployJournal;
                    try {
                        const value = await readJson<Partial<DeployJournal>>(
                            this.journalFile,
                        );
                        if (
                            value?.schemaVersion !== 1 ||
                            !["applying", "applied"].includes(
                                value.phase ?? "",
                            ) ||
                            !Array.isArray(value.createdJars) ||
                            value.createdJars.some(
                                (relative) => typeof relative !== "string",
                            ) ||
                            Object.keys(value).some(
                                (key) =>
                                    ![
                                        "schemaVersion",
                                        "phase",
                                        "previous",
                                        "next",
                                        "createdJars",
                                        "live",
                                    ].includes(key),
                            )
                        )
                            throw new Error("Invalid journal");
                        raw = {
                            schemaVersion: 1,
                            phase: value.phase as DeployJournal["phase"],
                            previous:
                                value.previous === null
                                    ? null
                                    : validateInstallation(value.previous),
                            next: validateInstallation(value.next),
                            createdJars: value.createdJars,
                            ...(value.live !== undefined
                                ? { live: value.live }
                                : {}),
                        };
                        if (
                            raw.live !== undefined &&
                            (raw.live === null ||
                                typeof raw.live !== "object" ||
                                typeof raw.live.operationId !== "string" ||
                                !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(
                                    raw.live.operationId,
                                ) ||
                                Object.keys(raw.live).some(
                                    (key) =>
                                        !["operationId", "paths"].includes(key),
                                ) ||
                                !Array.isArray(raw.live.paths) ||
                                stableStringify(raw.live.paths) !==
                                    stableStringify(
                                        livePaths(raw.previous, raw.next),
                                    ) ||
                                raw.createdJars.length !== 0)
                        )
                            throw new Error("Invalid live selection");
                    } catch {
                        throw new CrafleetError(
                            "JOURNAL_INVALID",
                            "Invalid deployment journal; input values are omitted.",
                            4,
                        );
                    }
                    if (mode === "keep-runtime")
                        return this.keepLiveRuntime(raw, dryRun);
                    const next = raw.next;
                    const previous = raw.previous;
                    if (raw.live) {
                        const state = await readState(this.context.dir);
                        const before = {
                            schemaVersion: 1,
                            active: previous,
                            pending: next,
                        };
                        const after = { schemaVersion: 1, active: next };
                        if (
                            ![
                                stableStringify(before),
                                stableStringify(after),
                            ].includes(stableStringify(state))
                        )
                            throw new CrafleetError(
                                "CONFIG_RECOVERY_REQUIRED",
                                "Installation metadata changed outside the live deployment; recovery requires review.",
                                4,
                            );
                    }
                    const nextJars = jars(next);
                    const oldJars = jars(previous);
                    if (
                        new Set(raw.createdJars).size !==
                            raw.createdJars.length ||
                        raw.createdJars.some(
                            (relative) =>
                                !nextJars.has(relative) ||
                                oldJars.has(relative),
                        )
                    )
                        throw new CrafleetError(
                            "JOURNAL_INVALID",
                            "Deployment journal contains invalid created JAR paths.",
                            4,
                        );
                    const probe = await this.probeJars(
                        next,
                        raw.phase === "applied" ? next : previous,
                        raw.phase !== "applied",
                    );
                    if (
                        previous === null &&
                        [...nextJars.keys()].some(
                            (relative) =>
                                !raw.createdJars.includes(relative) &&
                                probe.hashes.get(relative) === null,
                        )
                    )
                        throw new CrafleetError(
                            "JAR_DRIFT",
                            "A pre-existing adopted JAR disappeared after deployment; recover it explicitly.",
                            4,
                        );
                    await this.config(next).assertRestorable(
                        next.config,
                        raw.live?.paths,
                    );
                    if (dryRun) return { recovered: true };
                    if (
                        raw.phase === "applied" &&
                        !(raw.live && rollbackApplied)
                    )
                        await saveState(this.context.dir, {
                            schemaVersion: 1,
                            active: next,
                        });
                    else {
                        if (previous && !raw.live)
                            await this.replaceJars(
                                previous,
                                next,
                                probe.hashes,
                            );
                        else
                            for (const relative of raw.createdJars) {
                                if (
                                    (await this.runtimeJar(relative)) !==
                                    probe.hashes.get(relative)
                                )
                                    throw new CrafleetError(
                                        "JAR_DRIFT",
                                        "Runtime JARs changed during recovery.",
                                        4,
                                    );
                                await rm(
                                    await assertNoSymlinks(
                                        path.join(this.context.dir, "runtime"),
                                        relative,
                                    ),
                                    { force: true },
                                );
                            }
                        await this.config(next).restore(
                            next.config,
                            raw.live?.paths,
                        );
                        await saveState(this.context.dir, {
                            schemaVersion: 1,
                            ...(previous ? { active: previous } : {}),
                            pending: next,
                        });
                    }
                    await rm(this.journalFile);
                    return { recovered: true };
                };
                return dryRun ? operation() : this.operate(operation);
            },
        );
    }
}
