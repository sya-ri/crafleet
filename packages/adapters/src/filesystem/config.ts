import { createHash } from "node:crypto";
import { lstat, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import {
    COPY_RESTRICTED_PATHS,
    type ConfigBundle,
    type ConfigBundleFile,
    type ConfigCandidate,
    type ConfigCaptureOptions,
    type ConfigCaptureResult,
    type ConfigDiff,
    type ConfigFileInfo,
    type ConfigFilePattern,
    type ConfigSnapshot,
    type ConfigState,
    CrafleetError,
    configFormat,
    DEFAULT_SETTINGS,
    type FileObject,
    fileDefaultEntries,
    progressScope,
    progressStep,
    type SecretReference,
    selectConfigCandidate,
    selectCopyCandidate,
    snapshotEqual,
} from "@crafleet/core";
import { parseDocument } from "yaml";
import {
    captureRuntimeSettings,
    runtimeLimit,
    withSettingsMethods,
} from "../settings.js";
import {
    configCandidateRules,
    validateConfigBundle,
    validateConfigState,
    validateProject,
} from "../settings-validation.js";
import { mapConcurrentReads } from "./concurrent.js";
import {
    type FileSecrets as ConfigSecrets,
    loadFileSecrets,
    mergeFileContent as mergeConfigDocuments,
    objectPath,
    readFileContent,
    retainObject,
    sameFileBytes,
    streamFile,
    writeFileContent,
} from "./file-content.js";
import {
    assertNoSymlinks,
    atomicWrite,
    exists,
    listFiles,
    withMutex,
} from "./io.js";

export const MAX_FILES_JOURNAL_BYTES =
    DEFAULT_SETTINGS["files.maxOperationJournalBytes"];

export function assertFilesJournalCapacity(text: string): void {
    if (
        Buffer.byteLength(text) > runtimeLimit("files.maxOperationJournalBytes")
    )
        throw new CrafleetError(
            "FILES_JOURNAL_LIMIT",
            "The file operation exceeds the recoverable journal size. Capture fewer files per operation before retrying.",
            3,
        );
}

export function normalizeConfigRelative(relative: string): string {
    const normalized = relative.replaceAll("\\", "/");
    const parts = normalized.split("/");
    if (
        normalized.length === 0 ||
        normalized.includes(":") ||
        [...normalized].some((character) => character.charCodeAt(0) < 32) ||
        parts.some(
            (part) =>
                !part ||
                part === "." ||
                part === ".." ||
                /[. ]$/.test(part) ||
                /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
        ) ||
        /\.jar$/i.test(normalized)
    ) {
        throw new CrafleetError(
            "CONFIG_PATH",
            "Configuration paths must be portable relative file paths without links, traversal, or JAR files.",
            3,
        );
    }
    return normalized;
}

function fingerprint(state: ConfigState): string {
    const files = Object.fromEntries(
        Object.entries(state.files).sort(([left], [right]) =>
            left.localeCompare(right, "en"),
        ),
    );
    return createHash("sha256")
        .update(JSON.stringify({ schemaVersion: 1, files }))
        .digest("hex");
}

function cloneState(state: ConfigState): ConfigState {
    return {
        schemaVersion: 1,
        files: Object.assign(
            Object.create(null),
            Object.fromEntries(
                Object.entries(state.files).map(([relative, entry]) => [
                    relative,
                    { ...entry },
                ]),
            ),
        ),
    };
}

function stale(): never {
    throw new CrafleetError(
        "CONFIG_CHANGED",
        "Configuration changed after it was inspected. Recreate the pending configuration after reviewing the changes.",
        3,
    );
}

async function readManagedText(
    root: string,
    relative: string,
    maximum = runtimeLimit("files.maxManagedTextBytes"),
): Promise<string | null> {
    const file = await assertNoSymlinks(root, relative);
    if (!(await exists(file))) return null;
    try {
        const stat = await lstat(file);
        if (!stat.isFile() || stat.size > maximum)
            throw new CrafleetError(
                "CONFIG_UNSUPPORTED",
                "A managed configuration is not a bounded regular text file.",
                3,
            );
        const data = await readFile(file);
        if (data.length > maximum)
            throw new CrafleetError(
                "CONFIG_UNSUPPORTED",
                "A managed configuration exceeds the supported size.",
                3,
            );
        return new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch (error) {
        if (error instanceof CrafleetError) throw error;
        throw new CrafleetError(
            "CONFIG_UNREADABLE",
            "A managed configuration cannot be read safely.",
            3,
        );
    }
}

async function writeManagedText(
    root: string,
    relative: string,
    text: string | null,
): Promise<void> {
    const file = await assertNoSymlinks(root, relative);
    if (text === null) {
        if (await exists(file)) {
            if (!(await lstat(file)).isFile())
                throw new CrafleetError(
                    "CONFIG_PATH",
                    "Refusing to remove a configuration directory or non-file.",
                    3,
                );
            await rm(file);
        }
    } else {
        const key =
            path.basename(root) === ".crafleet" &&
            relative.endsWith("-state.json")
                ? "files.maxTrackingStateBytes"
                : "files.maxManagedTextBytes";
        if (Buffer.byteLength(text) > runtimeLimit(key))
            throw new CrafleetError(
                "CONFIG_SIZE",
                `Content exceeds ${key} (${runtimeLimit(key)} bytes); raise the setting before saving.`,
                3,
            );
        await atomicWrite(file, text);
    }
}

/** Store observed runtime separately from the saved base so undeployed edits survive capture. */
export class NodeConfigManager {
    private readonly baseOverrides: ReadonlyMap<string, string>;
    private readonly copyRules: ReturnType<typeof configCandidateRules>;
    readonly projectDir: string;
    private readonly baseDir: string;
    private readonly runtimeDir: string;
    private readonly stateDir: string;
    private readonly projectId: string;

    constructor(
        projectDir: string,
        private readonly references: Readonly<
            Record<string, SecretReference>
        > = {},
        readonly mode: "config" | "files" = "config",
        private readonly checkpoint?: (stage: string) => Promise<void>,
        readonly onProgress?: import("@crafleet/core").ProgressObserver,
        options: {
            baseOverrides?: ReadonlyMap<string, string>;
            patterns?: readonly ConfigFilePattern[] | undefined;
        } = {},
    ) {
        this.projectDir = path.resolve(projectDir);
        this.baseOverrides = options.baseOverrides ?? new Map();
        const patterns = options.patterns ?? [];
        this.copyRules = patterns.some(
            (entry) => typeof entry !== "string" && entry.mode === "copy",
        )
            ? configCandidateRules(patterns)
            : [];
        this.baseDir = path.join(this.projectDir, this.mode);
        this.runtimeDir = path.join(this.projectDir, "runtime");
        this.stateDir = path.join(this.projectDir, ".crafleet");
        this.projectId = createHash("sha256")
            .update(
                process.platform === "win32"
                    ? this.projectDir.toLowerCase()
                    : this.projectDir,
            )
            .digest("hex");
        if (new.target === NodeConfigManager)
            withSettingsMethods(this, captureRuntimeSettings());
    }

    private isCopy(relative: string): boolean {
        if (
            this.mode !== "files" ||
            !selectCopyCandidate(relative, this.copyRules)
        )
            return false;
        if (COPY_RESTRICTED_PATHS.includes(relative.toLowerCase()))
            throw new CrafleetError(
                "FILES_COPY_PATH",
                "This file requires configuration checks and cannot use copy mode.",
                2,
            );
        return true;
    }

    private loadSecrets(): Promise<ConfigSecrets> {
        return loadFileSecrets(this.projectDir, this.references, (relative) =>
            this.isCopy(relative),
        );
    }

    private read(root: string, relative: string): Promise<ConfigSnapshot> {
        const override =
            root === this.baseDir
                ? this.baseOverrides.get(relative)
                : undefined;
        if (override !== undefined) return Promise.resolve(override);
        return this.mode === "files"
            ? readFileContent(root, relative, this.isCopy(relative))
            : readManagedText(root, relative);
    }
    private write(
        root: string,
        relative: string,
        content: ConfigSnapshot,
    ): Promise<void> {
        if (this.mode === "files")
            return writeFileContent(this.projectDir, root, relative, content);
        if (typeof content === "object" && content !== null)
            throw new CrafleetError(
                "CONFIG_UNSUPPORTED",
                "Use files for binary content.",
                3,
            );
        return writeManagedText(root, relative, content);
    }
    private format(relative: string, ...values: ConfigSnapshot[]) {
        return this.isCopy(relative) ||
            values.some((value) => typeof value === "object" && value !== null)
            ? ("binary" as const)
            : configFormat(relative);
    }
    private size(value: ConfigSnapshot): number | null {
        return value === null
            ? null
            : typeof value === "string"
              ? Buffer.byteLength(value)
              : value.size;
    }
    private merge(
        secrets: ConfigSecrets,
        relative: string,
        previous: ConfigSnapshot,
        base: ConfigSnapshot,
        runtime: ConfigSnapshot,
    ): { content: ConfigSnapshot; conflicts: string[] } {
        if (snapshotEqual(base, runtime)) {
            // Equal sides need no structural merge, but every input must still
            // pass the operation's path-, content- and secret-scoped validation.
            secrets.assertTemplate(relative, previous);
            secrets.assertTemplate(relative, base);
            return { content: base, conflicts: [] };
        }
        return mergeConfigDocuments(
            relative,
            previous,
            base,
            runtime,
            this.isCopy(relative),
        );
    }
    private async retain(
        files: readonly {
            relative: string;
            base: ConfigSnapshot;
            runtime: ConfigSnapshot;
        }[],
        verifyExisting = true,
    ): Promise<void> {
        const seen = new Set<string>();
        for (const file of files) {
            for (const [root, content] of [
                [this.baseDir, file.base],
                [this.runtimeDir, file.runtime],
            ] as const) {
                if (
                    typeof content === "object" &&
                    content !== null &&
                    !seen.has(content.sha256)
                ) {
                    await retainObject(
                        this.projectDir,
                        await assertNoSymlinks(root, file.relative),
                        content,
                        verifyExisting,
                    );
                    seen.add(content.sha256);
                }
            }
        }
    }
    private async assertObjects(bundle: ConfigBundle): Promise<void> {
        const values = [
            ...bundle.files.flatMap((file) => [
                file.base,
                file.observed,
                file.runtime,
                file.content,
            ]),
            ...Object.values(bundle.state.files).flatMap((entry) => [
                entry.observed,
                entry.appliedBase ?? null,
            ]),
        ];
        const seen = new Set<string>();
        const objects = values.filter((value): value is FileObject => {
            if (
                typeof value === "object" &&
                value !== null &&
                !seen.has(value.sha256)
            ) {
                seen.add(value.sha256);
                return true;
            }
            return false;
        });
        await mapConcurrentReads(objects, async (value) => {
            if (
                !snapshotEqual(
                    await streamFile(objectPath(this.projectDir, value)),
                    value,
                )
            )
                stale();
        });
    }

    private async mutate<T>(action: () => Promise<T>): Promise<T> {
        await assertNoSymlinks(this.stateDir);
        return withMutex(
            path.join(this.stateDir, `${this.mode}-mutex`),
            async () => {
                const declaration = await readManagedText(
                    this.projectDir,
                    "crafleet.yaml",
                );
                if (declaration !== null) {
                    const manifest = validateProject(
                        parseDocument(declaration).toJS(),
                    );
                    if (
                        (manifest.files !== undefined) !==
                        (this.mode === "files")
                    )
                        throw new CrafleetError(
                            "FILES_LAYOUT_CHANGED",
                            "The file management layout changed. Reload the project and use files commands after migration.",
                            3,
                        );
                }
                if (
                    this.mode === "config" &&
                    (await exists(
                        path.join(this.stateDir, "files-migration.json"),
                    ))
                )
                    throw new CrafleetError(
                        "RECOVERY_REQUIRED",
                        "Complete or roll back files migrate before managing configuration.",
                        3,
                    );
                return action();
            },
        );
    }

    private async state(): Promise<ConfigState> {
        const raw = await readManagedText(
            this.stateDir,
            `${this.mode}-state.json`,
            runtimeLimit("files.maxTrackingStateBytes"),
        );
        if (raw === null)
            return { schemaVersion: 1, files: Object.create(null) };
        let input: unknown;
        try {
            input = JSON.parse(raw);
        } catch {
            throw new CrafleetError(
                "CONFIG_STATE_INVALID",
                "Configuration observation state cannot be parsed safely.",
                3,
            );
        }
        const state = validateConfigState(input);
        for (const relative of Object.keys(state.files))
            if (normalizeConfigRelative(relative) !== relative)
                throw new CrafleetError(
                    "CONFIG_STATE_INVALID",
                    "Configuration state contains a non-canonical path.",
                    3,
                );
        return state;
    }

    private async writeState(state: ConfigState): Promise<void> {
        await writeManagedText(
            this.stateDir,
            `${this.mode}-state.json`,
            `${JSON.stringify(state, null, 2)}\n`,
        );
    }

    private async tracked(
        state: ConfigState,
        extra: readonly string[] = [],
    ): Promise<string[]> {
        await assertNoSymlinks(this.baseDir);
        const examples = await this.exampleSources();
        if (
            extra.some((relative) =>
                examples.has(normalizeConfigRelative(relative).toLowerCase()),
            )
        )
            throw this.exampleError();
        const paths = [
            ...new Set(
                [
                    ...(await listFiles(this.baseDir)),
                    ...Object.keys(state.files),
                    ...extra,
                    ...this.baseOverrides.keys(),
                ].map(normalizeConfigRelative),
            ),
        ]
            .filter((relative) => !examples.has(relative.toLowerCase()))
            .sort();
        if (
            paths.length > runtimeLimit("files.maxManagedPaths") ||
            new Set(paths.map((relative) => relative.toLowerCase())).size !==
                paths.length
        )
            throw new CrafleetError(
                "CONFIG_PATH",
                "Configuration paths collide across platforms or exceed the supported file count.",
                3,
            );
        return paths;
    }

    private exampleError(): CrafleetError {
        return new CrafleetError(
            "FILES_DEFAULTS_SOURCE",
            "Default examples are source files, not deployable or capturable configuration.",
            3,
        );
    }

    private async exampleSources(): Promise<Set<string>> {
        if (this.mode !== "files") return new Set();
        const text = await readManagedText(this.projectDir, "crafleet.yaml");
        if (text === null) return new Set();
        const manifest = validateProject(parseDocument(text).toJS());
        return new Set(
            fileDefaultEntries(manifest.files?.defaults)
                .filter(({ source }) =>
                    source.toLowerCase().startsWith("files/"),
                )
                .map(({ source }) =>
                    source.slice("files/".length).toLowerCase(),
                ),
        );
    }

    private async assertNotExample(relative: string): Promise<void> {
        if ((await this.exampleSources()).has(relative.toLowerCase()))
            throw this.exampleError();
    }

    private async snapshot(
        state: ConfigState,
        secrets: ConfigSecrets,
        extra: readonly string[] = [],
        initial: ReadonlySet<string> = new Set(),
        select: (relative: string) => boolean = () => true,
        onItem?: (item: ConfigDiff) => void,
    ): Promise<ConfigDiff[]> {
        const paths = (await this.tracked(state, extra)).filter(select);
        return mapConcurrentReads(
            paths,
            async (relative): Promise<ConfigDiff> => {
                const base = await this.read(this.baseDir, relative);
                const raw = await this.read(this.runtimeDir, relative);
                // Keep parsing synchronous within each file so reads for other files
                // cannot evict its most recently parsed secret document mid-validation.
                const entry = state.files[relative];
                const observed = entry?.observed ?? null;
                const appliedBase =
                    entry && Object.hasOwn(entry, "appliedBase")
                        ? (entry.appliedBase ?? null)
                        : undefined;
                if (base !== null) secrets.assertTemplate(relative, base);
                if (observed !== null)
                    secrets.assertTemplate(relative, observed);
                if (appliedBase !== undefined && appliedBase !== null)
                    secrets.assertTemplate(relative, appliedBase);
                const templates = [base, observed].filter(
                    (content): content is string => typeof content === "string",
                );
                const runtime =
                    raw === null
                        ? null
                        : secrets.tokenize(
                              relative,
                              raw,
                              initial.has(relative) ? undefined : templates,
                          );
                // A deployment can retain uncaptured runtime edits without writing the Git base.
                // Project only subsequent base edits onto that deployed observation first.
                const projected =
                    appliedBase === undefined
                        ? { content: base, conflicts: [] }
                        : this.merge(
                              secrets,
                              relative,
                              appliedBase,
                              base,
                              observed,
                          );
                const merged =
                    projected.conflicts.length > 0
                        ? projected
                        : this.merge(
                              secrets,
                              relative,
                              observed,
                              projected.content,
                              runtime,
                          );
                const item: ConfigDiff = {
                    relative,
                    format: this.format(relative, base, raw, observed),
                    base,
                    observed,
                    runtime,
                    content: merged.content,
                    baseChanged: !sameFileBytes(
                        base,
                        appliedBase === undefined ? observed : appliedBase,
                    ),
                    runtimeChanged: !sameFileBytes(runtime, observed),
                    ...(this.mode === "files"
                        ? {
                              sizes: {
                                  base: this.size(base),
                                  observed: this.size(observed),
                                  runtime: this.size(runtime),
                                  delta:
                                      runtime === null || observed === null
                                          ? null
                                          : (this.size(runtime) ?? 0) -
                                            (this.size(observed) ?? 0),
                              },
                          }
                        : {}),
                    conflicts: merged.conflicts.map((pointer) =>
                        secrets.redact(pointer),
                    ),
                };
                try {
                    onItem?.(item);
                } catch {
                    /* Display only. */
                }
                return item;
            },
        );
    }

    async list(
        onItem?: (item: ConfigFileInfo) => void,
    ): Promise<ConfigFileInfo[]> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "list",
            "Listing managed files",
            async () => {
                const state = await this.state();
                return mapConcurrentReads(
                    await this.tracked(state),
                    async (relative) => {
                        const base = await this.read(this.baseDir, relative);
                        const runtime = await this.read(
                            this.runtimeDir,
                            relative,
                        );
                        const item: ConfigFileInfo = {
                            relative,
                            format: this.format(relative, base, runtime),
                            baseExists: base !== null,
                            runtimeExists: runtime !== null,
                            observed: Object.hasOwn(state.files, relative),
                        };
                        try {
                            onItem?.(item);
                        } catch {
                            /* Display only. */
                        }
                        return item;
                    },
                );
            },
        );
    }

    async track(input: string): Promise<ConfigFileInfo> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "track",
            "Tracking managed file",
            async () => {
                const relative = normalizeConfigRelative(input);
                await this.assertNotExample(relative);
                return this.mutate(async () => {
                    const state = await this.state();
                    const secrets = await this.loadSecrets();
                    const base = await this.read(this.baseDir, relative);
                    const raw = await this.read(this.runtimeDir, relative);
                    if (base === null && raw === null)
                        throw new CrafleetError(
                            "CONFIG_NOT_FOUND",
                            "The configuration does not exist in the base or runtime tree.",
                            3,
                        );
                    if (base !== null) secrets.assertTemplate(relative, base);
                    if (Object.hasOwn(state.files, relative))
                        return {
                            relative,
                            format: this.format(relative, base, raw),
                            baseExists: base !== null,
                            runtimeExists: raw !== null,
                            observed: true,
                        };
                    await this.tracked(state, [relative]);
                    const runtime =
                        raw === null ? null : secrets.tokenize(relative, raw);
                    if (this.mode === "files") {
                        await this.captureCommit(
                            state,
                            [
                                {
                                    relative,
                                    format: this.format(relative, base, raw),
                                    base,
                                    runtime,
                                    observed: null,
                                    content: base ?? runtime,
                                    baseChanged: false,
                                    runtimeChanged: false,
                                    conflicts: [],
                                },
                            ],
                            secrets,
                        );
                    } else {
                        await this.retain([{ relative, base, runtime }]);
                        await secrets.persist();
                        if (base === null)
                            await this.write(this.baseDir, relative, runtime);
                        state.files[relative] = { observed: runtime };
                        await this.writeState(state);
                    }
                    return {
                        relative,
                        format: this.format(relative, base, raw),
                        baseExists: base !== null || runtime !== null,
                        runtimeExists: runtime !== null,
                        observed: true,
                    };
                });
            },
        );
    }

    async untrack(input: string): Promise<void> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "untrack",
            "Untracking managed file",
            async () => {
                const relative = normalizeConfigRelative(input);
                await this.assertNotExample(relative);
                await this.mutate(async () => {
                    const state = await this.state();
                    const base = await this.read(this.baseDir, relative);
                    if (base === null && !Object.hasOwn(state.files, relative))
                        throw new CrafleetError(
                            "CONFIG_NOT_TRACKED",
                            "The configuration is not tracked.",
                            3,
                        );
                    // Remove observations first: a leftover tombstone could delete runtime after a crash.
                    const next = cloneState(state);
                    delete next.files[relative];
                    await this.writeState(next);
                    try {
                        await this.write(this.baseDir, relative, null);
                    } catch (error) {
                        if (
                            fingerprint(await this.state()) ===
                            fingerprint(next)
                        )
                            await this.writeState(state);
                        throw error;
                    }
                });
            },
        );
    }

    async diff(onItem?: (item: ConfigDiff) => void): Promise<ConfigDiff[]> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "diff",
            "Comparing managed files",
            async () => {
                const state = await this.state();
                return this.snapshot(
                    state,
                    await this.loadSecrets(),
                    [],
                    new Set(),
                    () => true,
                    onItem,
                );
            },
        );
    }

    private bundle(
        state: ConfigState,
        files: readonly ConfigBundleFile[],
    ): ConfigBundle {
        return {
            schemaVersion: 1,
            ...(this.mode === "files" ? { mode: "files" as const } : {}),
            projectId: this.projectId,
            stateFingerprint: fingerprint(state),
            state: cloneState(state),
            files: files.map(
                ({ relative, format, base, observed, runtime, content }) => ({
                    relative,
                    format,
                    base,
                    observed,
                    runtime,
                    content,
                }),
            ),
        };
    }

    private checkedBundle(
        input: ConfigBundle,
        secrets: ConfigSecrets,
    ): ConfigBundle {
        const bundle = validateConfigBundle(input);
        if (
            (bundle.mode ?? "config") !== this.mode ||
            bundle.projectId !== this.projectId ||
            bundle.stateFingerprint !== fingerprint(bundle.state)
        )
            throw new CrafleetError(
                "CONFIG_BUNDLE_INVALID",
                "Pending configuration belongs to another project or has inconsistent observations.",
                3,
            );
        const names = new Set<string>();
        for (const [relative, entry] of Object.entries(bundle.state.files)) {
            if (normalizeConfigRelative(relative) !== relative)
                throw new CrafleetError(
                    "CONFIG_BUNDLE_INVALID",
                    "Pending configuration has an invalid observation path.",
                    3,
                );
            if (entry.observed !== null)
                secrets.assertTemplate(relative, entry.observed);
            if (entry.appliedBase !== undefined && entry.appliedBase !== null)
                secrets.assertTemplate(relative, entry.appliedBase);
        }
        for (const file of bundle.files) {
            if (
                normalizeConfigRelative(file.relative) !== file.relative ||
                names.has(file.relative.toLowerCase()) ||
                file.format !==
                    this.format(
                        file.relative,
                        file.base,
                        file.runtime,
                        file.observed,
                        file.content,
                    ) ||
                !snapshotEqual(
                    file.observed,
                    bundle.state.files[file.relative]?.observed ?? null,
                )
            )
                throw new CrafleetError(
                    "CONFIG_BUNDLE_INVALID",
                    "Pending configuration contains duplicate, invalid, or inconsistent paths.",
                    3,
                );
            names.add(file.relative.toLowerCase());
            for (const content of [
                file.base,
                file.observed,
                file.runtime,
                file.content,
            ])
                if (content !== null)
                    secrets.assertTemplate(file.relative, content);
            const entry = bundle.state.files[file.relative];
            const projected =
                entry && Object.hasOwn(entry, "appliedBase")
                    ? this.merge(
                          secrets,
                          file.relative,
                          entry.appliedBase ?? null,
                          file.base,
                          file.observed,
                      )
                    : { content: file.base, conflicts: [] };
            const expected =
                projected.conflicts.length > 0
                    ? projected
                    : this.merge(
                          secrets,
                          file.relative,
                          file.observed,
                          projected.content,
                          file.runtime,
                      );
            if (
                expected.conflicts.length > 0 ||
                !snapshotEqual(expected.content, file.content)
            )
                throw new CrafleetError(
                    "CONFIG_BUNDLE_INVALID",
                    "Pending configuration does not match its source snapshots.",
                    3,
                );
        }
        return bundle;
    }

    private async unchanged(
        bundle: ConfigBundle,
        secrets: ConfigSecrets,
        paths?: readonly string[],
    ): Promise<void> {
        const state = await this.state();
        if (fingerprint(state) !== bundle.stateFingerprint) stale();
        const selected = paths ? new Set(paths) : undefined;
        const tracked = new Set(await this.tracked(state));
        if (
            tracked.size !== bundle.files.length ||
            bundle.files.some((file) => !tracked.has(file.relative))
        )
            stale();
        const current = await this.snapshot(
            state,
            secrets,
            [],
            new Set(),
            (relative) => !selected || selected.has(relative),
        );
        const byPath = new Map(current.map((file) => [file.relative, file]));
        for (const file of bundle.files) {
            if (selected && !selected.has(file.relative)) {
                if (
                    !snapshotEqual(
                        await this.read(this.baseDir, file.relative),
                        file.base,
                    )
                )
                    stale();
                continue;
            }
            const found = byPath.get(file.relative);
            if (
                !found ||
                !snapshotEqual(found.base, file.base) ||
                !snapshotEqual(found.runtime, file.runtime) ||
                !snapshotEqual(found.observed, file.observed)
            )
                stale();
        }
    }

    async prepare(options: { persist?: boolean } = {}): Promise<ConfigBundle> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "prepare",
            "Preparing managed files",
            async () => {
                const state = await this.state();
                const secrets = await this.loadSecrets();
                const files = await this.snapshot(state, secrets);
                if (files.some((file) => file.conflicts.length > 0))
                    throw new CrafleetError(
                        "CONFIG_CONFLICT",
                        `Configuration has unresolved changes. Review ${this.mode} diff and resolve the affected files before preparing a deployment.`,
                        3,
                    );
                if (options.persist !== false) {
                    await this.retain(files);
                    await secrets.persist();
                }
                const bundle = this.bundle(state, files);
                this.checkedBundle(bundle, secrets);
                await this.unchanged(bundle, secrets);
                return bundle;
            },
        );
    }

    async assertUnchanged(
        input: ConfigBundle,
        paths?: readonly string[],
    ): Promise<void> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "assertUnchanged",
            "Verifying managed files have not changed",
            async () => {
                const secrets = await this.loadSecrets();
                await this.unchanged(
                    this.checkedBundle(input, secrets),
                    secrets,
                    paths,
                );
            },
        );
    }
    async retainPrepared(input: ConfigBundle): Promise<void> {
        const secrets = await this.loadSecrets();
        const bundle = this.checkedBundle(input, secrets);
        await this.unchanged(bundle, secrets);
        // The complete bundle's object hashes are checked together below.
        await this.retain(bundle.files, false);
        await this.assertObjects(bundle);
        await secrets.persist();
    }
    /** Re-establish comparison observations after a verified cold backup restore. */
    async observeRestored(input: ConfigBundle): Promise<void> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "observeRestored",
            "Saving restored file state",
            async () => {
                if (this.mode !== "files") return;
                await this.mutate(async () => {
                    const secrets = await this.loadSecrets();
                    const bundle = this.checkedBundle(input, secrets);
                    const next = cloneState(bundle.state);
                    for (const file of bundle.files) {
                        const raw = await this.read(
                            this.runtimeDir,
                            file.relative,
                        );
                        const templates = [
                            file.base,
                            file.content,
                            file.observed,
                        ].filter(
                            (value): value is string =>
                                typeof value === "string",
                        );
                        const observed = secrets.tokenize(
                            file.relative,
                            raw,
                            templates,
                        );
                        await this.retain([
                            {
                                relative: file.relative,
                                base: null,
                                runtime: observed,
                            },
                        ]);
                        next.files[file.relative] = {
                            observed,
                            appliedBase: file.base,
                        };
                    }
                    await secrets.persist();
                    await this.writeState(next);
                });
            },
        );
    }

    /** Caller must verify the persistent project identity before allowing a backup to move hosts. */
    async prepareRestoredBundle(
        input: ConfigBundle,
        rebindProject = false,
    ): Promise<ConfigBundle> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "prepareRestoredBundle",
            "Preparing restored files",
            async () => {
                const secrets = await this.loadSecrets();
                const bundle = validateConfigBundle(input);
                return this.checkedBundle(
                    rebindProject
                        ? { ...bundle, projectId: this.projectId }
                        : bundle,
                    secrets,
                );
            },
        );
    }

    private async captureCommit(
        state: ConfigState,
        files: ConfigDiff[],
        secrets: ConfigSecrets,
    ): Promise<void> {
        // Check all inputs again after retaining objects, before committing any base file.
        const assertInputs = async (written: readonly ConfigDiff[] = []) => {
            if (fingerprint(await this.state()) !== fingerprint(state)) stale();
            for (const file of files) {
                if (
                    !snapshotEqual(
                        await this.read(this.baseDir, file.relative),
                        written.includes(file) ? file.content : file.base,
                    )
                )
                    stale();
                const raw = await this.read(this.runtimeDir, file.relative);
                if (
                    !snapshotEqual(
                        raw === null
                            ? null
                            : secrets.tokenize(file.relative, raw),
                        file.runtime,
                    )
                )
                    stale();
            }
        };
        await assertInputs();
        await secrets.persist();
        await this.retain(files);
        const next = cloneState(state);
        for (const file of files)
            next.files[file.relative] = { observed: file.runtime };
        const captureJournal = path.join(this.stateDir, "files-capture.json");
        if (this.mode === "files") {
            await assertNoSymlinks(captureJournal);
            if (await exists(captureJournal))
                throw new CrafleetError(
                    "RECOVERY_REQUIRED",
                    "Run crafleet recover before capturing files.",
                    3,
                );
            const journalText = `${JSON.stringify({ before: this.bundle(state, files), after: next })}\n`;
            assertFilesJournalCapacity(journalText);
            await atomicWrite(captureJournal, journalText);
            await this.checkpoint?.("capture:journal");
        }
        const written: ConfigDiff[] = [];
        try {
            await assertInputs();
            for (const file of files) {
                if (
                    !snapshotEqual(
                        await this.read(this.baseDir, file.relative),
                        file.base,
                    )
                )
                    stale();
                if (!snapshotEqual(file.content, file.base)) {
                    if (file.content !== null)
                        secrets.assertTemplate(file.relative, file.content);
                    await this.write(this.baseDir, file.relative, file.content);
                    written.push(file);
                    await this.checkpoint?.(`capture:file:${file.relative}`);
                }
                next.files[file.relative] = { observed: file.runtime };
            }
            await assertInputs(written);
            if (fingerprint(next) !== fingerprint(state))
                await this.writeState(next);
            if (this.mode === "files") {
                await this.checkpoint?.("capture:state");
                await rm(captureJournal);
            }
        } catch {
            for (const file of written.reverse()) {
                if (
                    !snapshotEqual(
                        await this.read(this.baseDir, file.relative),
                        file.content,
                    )
                )
                    throw new CrafleetError(
                        "CONFIG_RECOVERY_REQUIRED",
                        "Configuration changed while capture was being recovered. Review the base files before retrying.",
                        3,
                    );
                await this.write(this.baseDir, file.relative, file.base);
            }
            const currentState = fingerprint(await this.state());
            if (
                currentState === fingerprint(next) &&
                currentState !== fingerprint(state)
            )
                await this.writeState(state);
            else if (currentState !== fingerprint(state))
                throw new CrafleetError(
                    "CONFIG_RECOVERY_REQUIRED",
                    "Configuration observations changed while capture was being recovered.",
                    3,
                );
            if (this.mode === "files")
                await rm(captureJournal, { force: true });
            throw new CrafleetError(
                "CONFIG_CAPTURE_FAILED",
                "Configuration capture failed; completed base writes were reverted.",
                3,
            );
        }
    }

    async recoverCapture(
        dryRun = false,
    ): Promise<{ recovered: boolean; action?: string }> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "recoverCapture",
            "Recovering file capture",
            async () => {
                if (this.mode !== "files") return { recovered: false };
                const operation = async () => {
                    const journalFile = path.join(
                        this.stateDir,
                        "files-capture.json",
                    );
                    const raw = await readManagedText(
                        this.stateDir,
                        "files-capture.json",
                        runtimeLimit("files.maxOperationJournalBytes"),
                    );
                    if (raw === null) return { recovered: false };
                    let input: { before: ConfigBundle; after: ConfigState };
                    try {
                        input = JSON.parse(raw);
                    } catch {
                        stale();
                    }
                    if (input === null || typeof input !== "object") stale();
                    const before = validateConfigBundle(input.before);
                    const after = validateConfigState(input.after);
                    if (
                        before.mode !== "files" ||
                        before.projectId !== this.projectId ||
                        before.stateFingerprint !== fingerprint(before.state)
                    )
                        stale();
                    const expected = cloneState(before.state);
                    const names = new Set<string>();
                    const secrets = await this.loadSecrets();
                    let complete = true;
                    const inspected = new Map<string, ConfigSnapshot>();
                    for (const file of before.files) {
                        if (
                            normalizeConfigRelative(file.relative) !==
                                file.relative ||
                            names.has(file.relative.toLowerCase())
                        )
                            stale();
                        names.add(file.relative.toLowerCase());
                        secrets.assertTemplate(file.relative, file.base);
                        secrets.assertTemplate(file.relative, file.content);
                        expected.files[file.relative] = {
                            observed: file.runtime,
                        };
                        const current = await this.read(
                            this.baseDir,
                            file.relative,
                        );
                        inspected.set(file.relative, current);
                        if (
                            !snapshotEqual(current, file.base) &&
                            !snapshotEqual(current, file.content)
                        )
                            stale();
                        if (!snapshotEqual(current, file.content))
                            complete = false;
                    }
                    if (fingerprint(expected) !== fingerprint(after)) stale();
                    const currentState = fingerprint(await this.state());
                    if (
                        ![before.stateFingerprint, fingerprint(after)].includes(
                            currentState,
                        )
                    )
                        stale();
                    complete &&= currentState === fingerprint(after);
                    await this.assertObjects(before);
                    if (!dryRun) {
                        if (
                            fingerprint(await this.state()) !== currentState ||
                            (await readManagedText(
                                this.stateDir,
                                "files-capture.json",
                                runtimeLimit("files.maxOperationJournalBytes"),
                            )) !== raw
                        )
                            stale();
                        for (const file of before.files)
                            if (
                                !snapshotEqual(
                                    await this.read(
                                        this.baseDir,
                                        file.relative,
                                    ),
                                    inspected.get(file.relative) ?? null,
                                )
                            )
                                stale();
                        if (!complete) {
                            for (const file of before.files) {
                                if (
                                    !snapshotEqual(
                                        await this.read(
                                            this.baseDir,
                                            file.relative,
                                        ),
                                        inspected.get(file.relative) ?? null,
                                    )
                                )
                                    stale();
                                await this.write(
                                    this.baseDir,
                                    file.relative,
                                    file.base,
                                );
                            }
                            if (
                                fingerprint(await this.state()) !== currentState
                            )
                                stale();
                            await this.writeState(before.state);
                        }
                        await rm(journalFile);
                    }
                    return {
                        recovered: true,
                        action: complete
                            ? "finish-capture"
                            : "rollback-capture",
                    };
                };
                return dryRun ? operation() : this.mutate(operation);
            },
        );
    }

    async capture(
        options: ConfigCaptureOptions = {},
    ): Promise<ConfigCaptureResult> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "capture",
            "Capturing managed files",
            async () => {
                const operation = async () => {
                    const state = await this.state();
                    const secrets = await this.loadSecrets();
                    const initial = new Set<string>();
                    const examples = await this.exampleSources();
                    const declaredCandidates =
                        options.candidates === undefined
                            ? undefined
                            : configCandidateRules(options.candidates);
                    if (options.initial) {
                        if (!options.kind)
                            throw new CrafleetError(
                                "CONFIG_KIND",
                                "Initial configuration discovery requires the server kind.",
                                2,
                            );
                        for (const candidate of await discoverConfigCandidates(
                            this.runtimeDir,
                            options.kind,
                            options.include ?? options.candidates,
                            this.mode === "files",
                        )) {
                            if (examples.has(candidate.relative.toLowerCase()))
                                continue;
                            if (
                                declaredCandidates &&
                                !selectConfigCandidate(
                                    candidate.relative,
                                    declaredCandidates,
                                )
                            )
                                continue;
                            if (
                                candidate.selectedByDefault ||
                                (options.includeBans &&
                                    candidate.category === "ban-list")
                            )
                                initial.add(candidate.relative);
                        }
                    }
                    const selected = options.paths
                        ? new Set(options.paths.map(normalizeConfigRelative))
                        : undefined;
                    const include = options.include
                        ? configCandidateRules(options.include)
                        : undefined;
                    const all = await this.snapshot(
                        state,
                        secrets,
                        [...initial, ...(selected ?? [])],
                        initial,
                        (relative) =>
                            (!selected || selected.has(relative)) &&
                            (!include ||
                                selectConfigCandidate(relative, include)),
                    );
                    const files = all.filter(
                        (file) =>
                            (!selected || selected.has(file.relative)) &&
                            (!include ||
                                selectConfigCandidate(
                                    file.relative,
                                    include,
                                )) &&
                            !(options.keepMissing && file.runtime === null),
                    );
                    for (const file of files)
                        if (
                            !Object.hasOwn(state.files, file.relative) &&
                            file.base === null &&
                            file.runtime === null
                        )
                            throw new CrafleetError(
                                "CONFIG_NOT_FOUND",
                                "A selected configuration does not exist.",
                                3,
                            );
                    const result: ConfigCaptureResult = {
                        captured: files
                            .filter(
                                (file) =>
                                    !snapshotEqual(file.content, file.base),
                            )
                            .map((file) => file.relative),
                        unchanged: files
                            .filter((file) =>
                                snapshotEqual(file.content, file.base),
                            )
                            .map((file) => file.relative),
                        conflicts: files
                            .filter((file) => file.conflicts.length > 0)
                            .map((file) => ({
                                relative: file.relative,
                                paths: file.conflicts,
                            })),
                    };
                    if (!options.dryRun && result.conflicts.length === 0)
                        await this.captureCommit(state, files, secrets);
                    if (result.conflicts.length > 0) result.captured = [];
                    return result;
                };
                return options.dryRun ? operation() : this.mutate(operation);
            },
        );
    }

    async resolve(input: string, choice: "base" | "runtime"): Promise<void> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "resolve",
            "Resolving managed file conflict",
            async () => {
                const relative = normalizeConfigRelative(input);
                await this.assertNotExample(relative);
                if (choice !== "base" && choice !== "runtime")
                    throw new CrafleetError(
                        "CONFIG_RESOLUTION",
                        "Select base or runtime for a conflict resolution.",
                        2,
                    );
                await this.mutate(async () => {
                    const state = await this.state();
                    if (!(await this.tracked(state)).includes(relative))
                        throw new CrafleetError(
                            "CONFIG_NOT_TRACKED",
                            "The configuration is not tracked.",
                            3,
                        );
                    const secrets = await this.loadSecrets();
                    const file = (await this.snapshot(state, secrets)).find(
                        (entry) => entry.relative === relative,
                    );
                    if (!file)
                        throw new CrafleetError(
                            "CONFIG_NOT_FOUND",
                            "The configuration does not exist.",
                            3,
                        );
                    await this.captureCommit(
                        state,
                        [
                            {
                                ...file,
                                content:
                                    choice === "base"
                                        ? file.base
                                        : file.runtime,
                                conflicts: [],
                            },
                        ],
                        secrets,
                    );
                });
            },
        );
    }

    /** Caller holds the lifecycle lock and proves stopped or validates the live file selection. */
    async apply(input: ConfigBundle, paths?: readonly string[]): Promise<void> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "apply",
            "Applying managed files",
            async () => {
                await this.mutate(async () => {
                    const secrets = await this.loadSecrets();
                    const bundle = this.checkedBundle(input, secrets);
                    await this.assertObjects(bundle);
                    await this.unchanged(bundle, secrets, paths);
                    // Resolve all values before touching runtime. Plaintext stays in memory/runtime.
                    const emitted = bundle.files
                        .filter(
                            (file) => !paths || paths.includes(file.relative),
                        )
                        .map((file) => ({
                            file,
                            raw:
                                file.content === null
                                    ? null
                                    : secrets.inject(
                                          file.relative,
                                          file.content,
                                      ),
                        }));
                    await secrets.persist();
                    const next = cloneState(bundle.state);
                    for (const { file, raw } of emitted) {
                        const current = await this.read(
                            this.runtimeDir,
                            file.relative,
                        );
                        if (
                            paths &&
                            !snapshotEqual(
                                current,
                                file.runtime === null
                                    ? null
                                    : secrets.inject(
                                          file.relative,
                                          file.runtime,
                                      ),
                            )
                        )
                            stale();
                        if (!snapshotEqual(current, raw))
                            await this.write(
                                this.runtimeDir,
                                file.relative,
                                raw,
                            );
                        if (paths)
                            await this.checkpoint?.(
                                `live:file:${file.relative}`,
                            );
                        next.files[file.relative] = {
                            observed:
                                raw === null
                                    ? null
                                    : secrets.tokenize(
                                          file.relative,
                                          raw,
                                          typeof file.content === "string"
                                              ? [file.content]
                                              : [],
                                      ),
                            appliedBase: file.base,
                        };
                    }
                    if (paths) {
                        if (
                            fingerprint(await this.state()) !==
                            bundle.stateFingerprint
                        )
                            stale();
                        for (const { file, raw } of emitted)
                            if (
                                !snapshotEqual(
                                    await this.read(
                                        this.runtimeDir,
                                        file.relative,
                                    ),
                                    raw,
                                )
                            )
                                stale();
                        for (const file of bundle.files)
                            if (
                                !snapshotEqual(
                                    await this.read(
                                        this.baseDir,
                                        file.relative,
                                    ),
                                    file.base,
                                )
                            )
                                stale();
                    }
                    if (fingerprint(next) !== bundle.stateFingerprint)
                        await this.writeState(next);
                });
            },
        );
    }

    private async restorePlan(input: ConfigBundle, paths?: readonly string[]) {
        const secrets = await this.loadSecrets();
        const bundle = this.checkedBundle(input, secrets);
        await this.assertObjects(bundle);
        const oldState = cloneState(bundle.state);
        const appliedState = cloneState(bundle.state);
        const restore: {
            relative: string;
            raw: ConfigSnapshot;
            current: ConfigSnapshot;
        }[] = [];
        for (const file of bundle.files) {
            if (paths && !paths.includes(file.relative)) continue;
            const oldRaw =
                file.runtime === null
                    ? null
                    : secrets.inject(file.relative, file.runtime);
            const newRaw =
                file.content === null
                    ? null
                    : secrets.inject(file.relative, file.content);
            const templates = [file.runtime, file.content].filter(
                (text): text is string => typeof text === "string",
            );
            const oldToken =
                oldRaw === null
                    ? null
                    : secrets.tokenize(file.relative, oldRaw, templates);
            const newToken =
                newRaw === null
                    ? null
                    : secrets.tokenize(file.relative, newRaw, templates);
            appliedState.files[file.relative] = {
                observed: newToken,
                appliedBase: file.base,
            };
            const current = await this.read(this.runtimeDir, file.relative);
            const currentToken =
                current === null
                    ? null
                    : secrets.tokenize(file.relative, current, templates);
            if (
                !snapshotEqual(currentToken, file.runtime) &&
                !snapshotEqual(currentToken, oldToken) &&
                !snapshotEqual(currentToken, newToken)
            )
                throw new CrafleetError(
                    "CONFIG_RECOVERY_REQUIRED",
                    "Runtime configuration changed outside the pending deployment; refusing to overwrite it during recovery.",
                    3,
                );
            restore.push({ relative: file.relative, raw: oldRaw, current });
        }
        const currentState = fingerprint(await this.state());
        if (
            currentState !== fingerprint(oldState) &&
            currentState !== fingerprint(appliedState)
        )
            throw new CrafleetError(
                "CONFIG_RECOVERY_REQUIRED",
                "Configuration observations changed outside the pending deployment; recovery requires review.",
                3,
            );
        return {
            files: restore,
            secrets,
            state: oldState,
            stateChanged: currentState !== fingerprint(oldState),
        };
    }

    /** Read-only validation for lifecycle recovery before any JAR is restored. */
    async assertRestorable(
        input: ConfigBundle,
        paths?: readonly string[],
    ): Promise<void> {
        await this.restorePlan(input, paths);
    }

    /** Recovery is allowed only before a replacement JVM has been spawned. */
    async restore(
        input: ConfigBundle,
        paths?: readonly string[],
    ): Promise<void> {
        return progressStep(
            progressScope(this.onProgress, path.basename(this.projectDir)),
            "restore",
            "Restoring managed files",
            async () => {
                await this.mutate(async () => {
                    const plan = await this.restorePlan(input, paths);
                    await plan.secrets.persist();
                    for (const file of plan.files) {
                        if (
                            !snapshotEqual(
                                await this.read(this.runtimeDir, file.relative),
                                file.current,
                            )
                        )
                            throw new CrafleetError(
                                "CONFIG_RECOVERY_REQUIRED",
                                "Runtime configuration changed during recovery; refusing to overwrite it.",
                                3,
                            );
                        if (!snapshotEqual(file.raw, file.current))
                            await this.write(
                                this.runtimeDir,
                                file.relative,
                                file.raw,
                            );
                    }
                    if (plan.stateChanged) await this.writeState(plan.state);
                });
            },
        );
    }
}

/** Explicit rules replace the built-in candidates; omission retains existing defaults. */
export async function discoverConfigCandidates(
    runtimeDir: string,
    kind: "paper" | "velocity",
    patterns?: readonly ConfigFilePattern[],
    rejectLinks = false,
): Promise<ConfigCandidate[]> {
    const rules = configCandidateRules(patterns ?? []);
    const maxDiscoveryEntries = runtimeLimit("files.maxDiscoveryEntries");
    const maxDiscoveryDepth = runtimeLimit("files.maxDiscoveryDepth");
    await assertNoSymlinks(runtimeDir);
    const candidates: ConfigCandidate[] = [];
    const add = async (
        relative: string,
        category: ConfigCandidate["category"] = "configuration",
        selectedByDefault = true,
    ) => {
        const file = await assertNoSymlinks(runtimeDir, relative);
        if ((await exists(file)) && (await lstat(file)).isFile())
            candidates.push({ relative, category, selectedByDefault });
    };
    if (patterns === undefined && kind === "velocity") {
        await add("velocity.toml");
    } else if (patterns === undefined) {
        for (const relative of [
            "server.properties",
            "bukkit.yml",
            "spigot.yml",
            "commands.yml",
            "permissions.yml",
            "help.yml",
            "config/paper-global.yml",
            "config/paper-world-defaults.yml",
            "paper.yml",
        ])
            await add(relative);
        for (const relative of ["ops.json", "whitelist.json"])
            await add(relative, "access-list");
        for (const relative of ["banned-players.json", "banned-ips.json"])
            await add(relative, "ban-list", false);
        let directories = 0;
        const excluded = new Set([
            "plugins",
            "libraries",
            "versions",
            "cache",
            "logs",
            "crash-reports",
            ".git",
            ".crafleet",
        ]);
        async function discoverWorld(
            directory: string,
            prefix: string,
            depth: number,
        ): Promise<void> {
            if (
                ++directories > maxDiscoveryEntries ||
                depth > maxDiscoveryDepth
            )
                throw new CrafleetError(
                    "CONFIG_DISCOVERY_LIMIT",
                    "World configuration discovery exceeded its bound; track additional files explicitly.",
                    3,
                );
            for (const entry of await readdir(directory, {
                withFileTypes: true,
            })) {
                if (entry.isSymbolicLink()) continue;
                const relative = prefix
                    ? `${prefix}/${entry.name}`
                    : entry.name;
                if (entry.isFile() && entry.name === "paper-world.yml")
                    await add(relative, "world");
                else if (entry.isDirectory() && !excluded.has(entry.name))
                    await discoverWorld(
                        path.join(directory, entry.name),
                        relative,
                        depth + 1,
                    );
            }
        }
        if (await exists(runtimeDir)) await discoverWorld(runtimeDir, "", 0);
    }
    const found = new Map(
        candidates.map((candidate) => [candidate.relative, candidate]),
    );
    const roots = [
        ...new Set(
            rules.filter((rule) => rule.include).map((rule) => rule.root),
        ),
    ].filter(
        (root, _, all) =>
            !all.some(
                (other) =>
                    other !== root && (!other || root.startsWith(`${other}/`)),
            ),
    );
    let visited = 0;
    async function discoverConfigured(
        prefix: string,
        depth: number,
    ): Promise<void> {
        if (++visited > maxDiscoveryEntries || depth > maxDiscoveryDepth)
            throw new CrafleetError(
                "CONFIG_DISCOVERY_LIMIT",
                "Configuration candidate discovery exceeded its bound; use narrower patterns.",
                3,
            );
        let directory: string;
        try {
            directory = await assertNoSymlinks(runtimeDir, prefix);
            if (
                !(await exists(directory)) ||
                !(await lstat(directory)).isDirectory()
            )
                return;
        } catch (error) {
            // POSIX reports ENOTDIR for roots beneath a regular file.
            if ((error as NodeJS.ErrnoException).code === "ENOTDIR") return;
            throw error;
        }
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            if (++visited > maxDiscoveryEntries)
                throw new CrafleetError(
                    "CONFIG_DISCOVERY_LIMIT",
                    "Configuration candidate discovery exceeded its bound; use narrower patterns.",
                    3,
                );
            if (entry.isSymbolicLink()) {
                if (rejectLinks)
                    throw new CrafleetError(
                        "FILES_PATH",
                        "File discovery encountered a symbolic link; no files were captured.",
                        3,
                    );
                continue;
            }
            const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (
                entry.isDirectory() &&
                rules.some(
                    (rule) =>
                        rule.include &&
                        relative.split("/").length <= rule.maxDirectoryDepth &&
                        (!rule.root ||
                            relative === rule.root ||
                            relative.startsWith(`${rule.root}/`) ||
                            rule.root.startsWith(`${relative}/`)),
                )
            )
                await discoverConfigured(relative, depth + 1);
            else if (
                entry.isFile() &&
                !/\.jar$/iu.test(relative) &&
                selectConfigCandidate(relative, rules)
            ) {
                normalizeConfigRelative(relative);
                await assertNoSymlinks(runtimeDir, relative);
                if (!found.has(relative)) {
                    const category = [
                        "banned-players.json",
                        "banned-ips.json",
                    ].includes(relative)
                        ? "ban-list"
                        : ["ops.json", "whitelist.json"].includes(relative)
                          ? "access-list"
                          : relative.endsWith("/paper-world.yml")
                            ? "world"
                            : "configuration";
                    found.set(relative, {
                        relative,
                        category,
                        selectedByDefault: category !== "ban-list",
                    });
                }
            }
        }
    }
    for (const root of roots) await discoverConfigured(root, 0);
    return [...found.values()]
        .filter((candidate) =>
            selectConfigCandidate(candidate.relative, rules, true),
        )
        .sort((left, right) =>
            left.relative.localeCompare(right.relative, "en"),
        );
}
