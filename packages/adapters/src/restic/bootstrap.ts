import { createHash } from "node:crypto";
import { writeSync } from "node:fs";
import { chmod, type FileHandle, lstat } from "node:fs/promises";
import path from "node:path";
import {
    type BackupPrepareOptions,
    CrafleetError,
    type PreparedBackupTool,
    progressStep,
} from "@crafleet/core";
import bunzip from "seek-bzip";
import { openPromise } from "yauzl";
import { hashBackupFile } from "../filesystem/backup-files.js";
import {
    assertNoSymlinks,
    atomicWrite,
    exists,
    readBoundedRegularFile,
    readJson,
    withMutex,
    writeJson,
} from "../filesystem/io.js";
import {
    runtimeLimit,
    runtimeTimeoutSignal,
    runtimeValue,
} from "../settings.js";
import { RESTIC_ASSETS, RESTIC_VERSION, type ResticAsset } from "./manifest.js";
import {
    type BackupProcessRunner,
    runBackupProcess,
    sanitizedBackupEnvironment,
} from "./process.js";

export interface ResticBootstrapDependencies {
    fetch?: typeof globalThis.fetch;
    runner?: BackupProcessRunner;
    platform?: string;
    architecture?: string;
}

interface CachedResticReceipt {
    archiveSha256: string;
    binarySha256: string;
    binaryBytes: number;
    version: string;
}

export function verifyResticArchive(
    bytes: Uint8Array,
    asset: ResticAsset,
): void {
    verifyResticDigest(
        {
            bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
        },
        asset,
    );
}

function verifyResticDigest(
    actual: { bytes: number; sha256: string },
    asset: ResticAsset,
): void {
    if (actual.bytes !== asset.size || actual.sha256 !== asset.sha256) {
        throw new CrafleetError(
            "RESTIC_CHECKSUM",
            "The restic archive does not match its pinned official size and SHA256.",
            3,
        );
    }
}

export function decodeVerifiedResticBzip(
    bytes: Uint8Array,
    asset: ResticAsset,
    writeChunk: (chunk: Buffer) => void,
    maximum = runtimeLimit("backup.maxResticBinaryBytes"),
): void {
    verifyResticArchive(bytes, asset);
    if (asset.compression !== "bz2")
        throw new CrafleetError(
            "RESTIC_ARCHIVE",
            "Expected the official bzip2 restic archive.",
            3,
        );
    const limit = maximum === -1 ? Infinity : maximum;
    const output = Buffer.allocUnsafe(
        Math.min(runtimeValue("files.readChunkBytes"), limit),
    );
    let used = 0;
    let offset = 0;
    const deadline = Date.now() + runtimeLimit("backup.resticExtractTimeoutMs");
    try {
        bunzip.decode(
            Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
            {
                writeByte(value: number) {
                    if (offset >= limit)
                        throw new Error("Restic binary size limit");
                    if ((offset & 0xffff) === 0 && Date.now() > deadline)
                        throw new Error("Restic decode time limit");
                    if (used === output.length) {
                        writeChunk(output);
                        used = 0;
                    }
                    output[used++] = value;
                    offset++;
                },
            },
        );
    } catch {
        throw new CrafleetError(
            "RESTIC_ARCHIVE",
            "Could not decode the verified restic archive within its resource limits.",
            3,
        );
    }
    if (offset === 0)
        throw new CrafleetError(
            "RESTIC_ARCHIVE",
            "The restic archive contained an empty executable.",
            3,
        );
    writeChunk(output.subarray(0, used));
}

export async function extractVerifiedResticZip(
    archive: string,
    asset: ResticAsset,
    writeChunk: (chunk: Uint8Array) => Promise<void>,
): Promise<void> {
    verifyResticDigest(await hashBackupFile(archive), asset);
    const zip = await openPromise(archive, {
        lazyEntries: true,
        strictFileNames: true,
        validateEntrySizes: true,
    });
    try {
        let hasExecutable = false;
        let entries = 0;
        const configuredMaxResticArchiveEntries = runtimeLimit(
            "backup.maxResticArchiveEntries",
        );
        const configuredMaxResticBinaryBytes = runtimeLimit(
            "backup.maxResticBinaryBytes",
        );
        for await (const entry of zip.eachEntry()) {
            if (++entries > configuredMaxResticArchiveEntries)
                throw new CrafleetError(
                    "RESTIC_ARCHIVE",
                    "The restic archive contains too many entries.",
                    3,
                );
            if (entry.fileName.endsWith("/")) continue;
            const expected = asset.name.replace(/\.zip$/u, ".exe");
            if (
                entry.fileName !== expected ||
                hasExecutable ||
                entry.uncompressedSize > configuredMaxResticBinaryBytes ||
                entry.uncompressedSize === 0 ||
                (entry.generalPurposeBitFlag & 1) !== 0
            ) {
                throw new CrafleetError(
                    "RESTIC_ARCHIVE",
                    "Unexpected content in the official restic ZIP archive.",
                    3,
                );
            }
            const stream = await zip.openReadStreamPromise(entry);
            let size = 0;
            try {
                for await (const chunk of stream) {
                    size += chunk.length;
                    if (size > configuredMaxResticBinaryBytes)
                        throw new CrafleetError(
                            "RESTIC_ARCHIVE",
                            "Restic executable exceeds its size limit.",
                            3,
                        );
                    await writeChunk(chunk);
                }
            } finally {
                stream.destroy();
            }
            hasExecutable = true;
        }
        if (!hasExecutable)
            throw new CrafleetError(
                "RESTIC_ARCHIVE",
                "The restic archive has no executable.",
                3,
            );
    } finally {
        zip.close();
    }
}

async function installVerifiedResticBinary(
    archive: string,
    destination: string,
    asset: ResticAsset,
    signal?: AbortSignal,
): Promise<void> {
    await atomicWrite(
        destination,
        async (file) => {
            if (asset.compression === "bz2") {
                const failure = () => {
                    throw new CrafleetError(
                        "RESTIC_CHECKSUM",
                        "The cached restic archive could not be read at its pinned size.",
                        3,
                    );
                };
                const cached = await readBoundedRegularFile(archive, {
                    maxBytes: asset.size,
                    failure,
                    ...(signal ? { signal } : {}),
                });
                decodeVerifiedResticBzip(
                    (cached ?? failure()).bytes,
                    asset,
                    (chunk) => {
                        signal?.throwIfAborted();
                        // The bzip2 decoder writes through a synchronous byte sink.
                        for (let offset = 0; offset < chunk.length; ) {
                            const written = writeSync(
                                file.fd,
                                chunk,
                                offset,
                                chunk.length - offset,
                            );
                            if (written === 0)
                                throw new Error("Short restic write");
                            offset += written;
                        }
                    },
                );
            } else {
                await extractVerifiedResticZip(
                    archive,
                    asset,
                    async (chunk) => {
                        signal?.throwIfAborted();
                        await file.writeFile(chunk);
                    },
                );
            }
            signal?.throwIfAborted();
        },
        0o700,
    );
}

export class ResticBootstrap {
    private readonly fetcher: typeof globalThis.fetch;
    private readonly runner: BackupProcessRunner;
    private readonly target: string;

    constructor(
        private readonly home: string,
        dependencies: ResticBootstrapDependencies = {},
    ) {
        this.fetcher = dependencies.fetch ?? globalThis.fetch;
        this.runner = dependencies.runner ?? runBackupProcess;
        this.target = `${dependencies.platform ?? process.platform}-${dependencies.architecture ?? process.arch}`;
    }

    async prepare(
        options: BackupPrepareOptions = {},
    ): Promise<PreparedBackupTool> {
        return progressStep(
            options.onProgress,
            "prepare",
            "Preparing restic",
            async () => {
                options.signal?.throwIfAborted();
                if (options.binaryPath) {
                    if (!path.isAbsolute(options.binaryPath))
                        throw new CrafleetError(
                            "RESTIC_PATH",
                            "An explicit restic executable path must be absolute.",
                            2,
                        );
                    await assertNoSymlinks(options.binaryPath);
                    if (!(await lstat(options.binaryPath)).isFile())
                        throw new CrafleetError(
                            "RESTIC_PATH",
                            "The explicit restic executable is not a regular file.",
                            3,
                        );
                    await this.verifyVersion(
                        options.binaryPath,
                        options.signal,
                    );
                    return {
                        path: options.binaryPath,
                        version: RESTIC_VERSION,
                    };
                }
                const asset = RESTIC_ASSETS[this.target];
                if (!asset) {
                    throw new CrafleetError(
                        "RESTIC_PLATFORM",
                        "There is no pinned official restic binary for this OS/CPU. Restic-backed backup operations are unavailable on this platform in this release.",
                        3,
                    );
                }
                const directory = path.join(
                    this.home,
                    "tools",
                    "restic",
                    RESTIC_VERSION,
                    this.target,
                );
                const executable = path.join(
                    directory,
                    this.target.startsWith("win32-") ? "restic.exe" : "restic",
                );
                const receiptPath = path.join(directory, "receipt.json");
                const archive = path.join(directory, asset.name);
                await assertNoSymlinks(directory);
                await withMutex(
                    path.join(directory, ".prepare-lock"),
                    async () => {
                        if (
                            await this.validCache(
                                executable,
                                receiptPath,
                                asset,
                            )
                        ) {
                            await this.verifyVersion(
                                executable,
                                options.signal,
                            );
                            return;
                        }
                        if (!(await exists(archive))) {
                            if (options.offline)
                                throw new CrafleetError(
                                    "RESTIC_OFFLINE",
                                    "The pinned restic binary is not cached. Run crafleet tools prepare restic while online first.",
                                    3,
                                );
                            await progressStep(
                                options.onProgress,
                                "restic-download",
                                "Downloading restic",
                                () =>
                                    atomicWrite(archive, (file) =>
                                        this.download(
                                            asset,
                                            file,
                                            options.signal,
                                        ),
                                    ),
                            );
                        }
                        options.signal?.throwIfAborted();
                        await progressStep(
                            options.onProgress,
                            "restic-extract",
                            "Verifying and extracting restic",
                            () =>
                                installVerifiedResticBinary(
                                    archive,
                                    executable,
                                    asset,
                                    options.signal,
                                ),
                        );
                        await chmod(executable, 0o700);
                        await this.verifyVersion(executable, options.signal);
                        const binary = await hashBackupFile(executable);
                        await writeJson(receiptPath, {
                            archiveSha256: asset.sha256,
                            binarySha256: binary.sha256,
                            binaryBytes: binary.bytes,
                            version: RESTIC_VERSION,
                        } satisfies CachedResticReceipt);
                    },
                );
                return { path: executable, version: RESTIC_VERSION };
            },
        );
    }

    private async validCache(
        executable: string,
        receiptPath: string,
        asset: ResticAsset,
    ): Promise<boolean> {
        if (!(await exists(executable)) || !(await exists(receiptPath)))
            return false;
        await assertNoSymlinks(receiptPath);
        const receipt = await readJson<Partial<CachedResticReceipt>>(
            receiptPath,
        ).catch(() => undefined);
        if (
            receipt?.version !== RESTIC_VERSION ||
            receipt.archiveSha256 !== asset.sha256
        )
            return false;
        const actual = await hashBackupFile(executable);
        return (
            actual.sha256 === receipt.binarySha256 &&
            actual.bytes === receipt.binaryBytes
        );
    }

    private async verifyVersion(
        executable: string,
        signal?: AbortSignal,
    ): Promise<void> {
        const result = await this.runner({
            executable,
            args: ["version", "--json"],
            env: sanitizedBackupEnvironment(),
            timeoutMs: runtimeValue("backup.probeTimeoutMs"),
            maxOutputBytes: runtimeValue("backup.maxProbeOutputBytes"),
            ...(signal ? { signal } : {}),
        });
        let parsed: unknown;
        try {
            parsed = JSON.parse(result.stdout);
        } catch {
            parsed = undefined;
        }
        if (
            result.exitCode !== 0 ||
            !parsed ||
            typeof parsed !== "object" ||
            !("version" in parsed) ||
            parsed.version !== RESTIC_VERSION
        ) {
            throw new CrafleetError(
                "RESTIC_VERSION",
                `Crafleet requires the pinned restic version ${RESTIC_VERSION}.`,
                3,
            );
        }
    }

    private async download(
        asset: ResticAsset,
        file: FileHandle,
        signal?: AbortSignal,
    ): Promise<void> {
        let url = `https://github.com/restic/restic/releases/download/v${RESTIC_VERSION}/${asset.name}`;
        const abort = runtimeTimeoutSignal(
            "backup.resticDownloadTimeoutMs",
            signal,
        );
        const configuredMaxResticDownloadRedirects = runtimeLimit(
            "backup.maxResticDownloadRedirects",
        );
        for (
            let redirects = 0;
            redirects <= configuredMaxResticDownloadRedirects;
            redirects++
        ) {
            const location = new URL(url);
            if (
                location.protocol !== "https:" ||
                location.username ||
                location.password ||
                ![
                    "github.com",
                    "release-assets.githubusercontent.com",
                    "objects.githubusercontent.com",
                ].includes(location.hostname)
            ) {
                throw new CrafleetError(
                    "RESTIC_DOWNLOAD",
                    "The official restic download redirected to an unapproved origin.",
                    3,
                );
            }
            const response = await this.fetcher(url, {
                redirect: "manual",
                signal: abort,
                headers: {
                    "User-Agent": "crafleet/restic-bootstrap",
                    Accept: "application/octet-stream",
                },
            });
            if ([301, 302, 303, 307, 308].includes(response.status)) {
                const target = response.headers.get("location");
                await response.body?.cancel();
                if (!target)
                    throw new CrafleetError(
                        "RESTIC_DOWNLOAD",
                        "The official restic redirect has no location.",
                        3,
                    );
                url = new URL(target, url).href;
                continue;
            }
            if (!response.ok || !response.body)
                throw new CrafleetError(
                    "RESTIC_DOWNLOAD",
                    `Could not download the pinned restic archive (HTTP ${response.status}).`,
                    3,
                );
            const declared = response.headers.get("content-length");
            if (declared !== null && Number(declared) !== asset.size) {
                await response.body.cancel();
                throw new CrafleetError(
                    "RESTIC_CHECKSUM",
                    "The restic archive has an unexpected declared size.",
                    3,
                );
            }
            const reader = response.body.getReader();
            const hash = createHash("sha256");
            let size = 0;
            try {
                while (true) {
                    const next = await reader.read();
                    if (next.done) break;
                    size += next.value.length;
                    if (size > asset.size)
                        throw new CrafleetError(
                            "RESTIC_CHECKSUM",
                            "The restic archive exceeds its pinned size.",
                            3,
                        );
                    hash.update(next.value);
                    await file.writeFile(next.value);
                }
            } finally {
                await reader.cancel().catch(() => undefined);
                reader.releaseLock();
            }
            verifyResticDigest(
                { bytes: size, sha256: hash.digest("hex") },
                asset,
            );
            return;
        }
        throw new CrafleetError(
            "RESTIC_DOWNLOAD",
            "The official restic download exceeded its redirect limit.",
            3,
        );
    }
}
