import { createHash, randomUUID } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import {
    type FileHandle,
    lstat,
    mkdir,
    open,
    rename,
    rm,
} from "node:fs/promises";
import path from "node:path";
import {
    type ConfigSnapshot,
    CrafleetError,
    type FileObject,
    snapshotEqual,
} from "@crafleet/core";
import { mergeConfigDocuments } from "../formats/config.js";
import { runtimeLimit, runtimeValue } from "../settings.js";
import { checkBackupSpace } from "./backup-files.js";
import {
    assertNoSymlinks,
    atomicWrite,
    exists,
    readBoundedRegularFile,
} from "./io.js";
import { ensurePrivateDirectory } from "./private.js";
import { type ConfigSecrets, loadConfigSecrets } from "./secrets.js";

function changed(): never {
    throw new CrafleetError(
        "FILES_CHANGED",
        "A managed file changed or cannot be accessed safely; no replacement was committed.",
        3,
    );
}

const secretMarker = "${secret:";
const secretMarkerBytes = Buffer.from(secretMarker);

function copySecret(): never {
    throw new CrafleetError(
        "FILES_COPY_SECRET",
        "A file selected in copy mode contains a secret placeholder. Use merge mode or a string pattern to manage it as a secret template.",
        3,
    );
}
function same(left: BigIntStats, right: BigIntStats): boolean {
    return (
        left.dev === right.dev &&
        left.ino === right.ino &&
        left.size === right.size &&
        left.mtimeNs === right.mtimeNs &&
        left.ctimeNs === right.ctimeNs &&
        left.nlink === right.nlink
    );
}

/** Hash and optionally copy through one checked descriptor, with bounded memory. */
export async function streamFile(
    source: string,
    destination?: string,
    checkCopy = false,
): Promise<FileObject> {
    await assertNoSymlinks(source);
    const before = await lstat(source, { bigint: true });
    if (
        !before.isFile() ||
        before.nlink !== 1n ||
        before.size > BigInt(Number.MAX_SAFE_INTEGER)
    )
        changed();
    let input: FileHandle | undefined;
    let output: FileHandle | undefined;
    try {
        input = await open(
            source,
            constants.O_RDONLY |
                (process.platform === "win32"
                    ? 0
                    : constants.O_NOFOLLOW | constants.O_NONBLOCK),
        );
        if (!same(before, await input.stat({ bigint: true }))) changed();
        if (destination) output = await open(destination, "wx", 0o600);
        const hash = createHash("sha256");
        const buffer = Buffer.alloc(runtimeValue("files.hashChunkBytes"));
        let tail = Buffer.alloc(0);
        let size = 0;
        for (;;) {
            const { bytesRead } = await input.read(
                buffer,
                0,
                buffer.length,
                size,
            );
            if (!bytesRead) break;
            size += bytesRead;
            if (BigInt(size) > before.size) changed();
            const chunk = buffer.subarray(0, bytesRead);
            if (checkCopy) {
                const overlap = secretMarkerBytes.length - 1;
                const boundary = Buffer.concat([
                    tail,
                    chunk.subarray(0, overlap),
                ]);
                if (
                    chunk.includes(secretMarkerBytes) ||
                    boundary.includes(secretMarkerBytes)
                )
                    copySecret();
                tail = Buffer.from(
                    (chunk.length >= overlap ? chunk : boundary).subarray(
                        -overlap,
                    ),
                );
            }
            hash.update(chunk);
            if (output) {
                let offset = 0;
                while (offset < bytesRead) {
                    const result = await output.write(
                        buffer,
                        offset,
                        bytesRead - offset,
                    );
                    if (!result.bytesWritten) changed();
                    offset += result.bytesWritten;
                }
            }
        }
        await assertNoSymlinks(source);
        if (
            BigInt(size) !== before.size ||
            !same(before, await input.stat({ bigint: true })) ||
            !same(before, await lstat(source, { bigint: true }))
        )
            changed();
        await output?.sync();
        return { kind: "binary", sha256: hash.digest("hex"), size };
    } finally {
        await input?.close();
        await output?.close();
    }
}

export function objectPath(projectDir: string, object: FileObject): string {
    if (!/^[a-f0-9]{64}$/.test(object.sha256)) changed();
    return path.join(projectDir, ".crafleet", "file-objects", object.sha256);
}

const preparedDirectories = new Map<string, Promise<void>>();
export async function retainObject(
    projectDir: string,
    source: string,
    expected: FileObject,
    verifyExisting = true,
): Promise<void> {
    const target = objectPath(projectDir, expected);
    await assertNoSymlinks(target);
    if (await exists(target)) {
        if (
            verifyExisting &&
            !snapshotEqual(await streamFile(target), expected)
        )
            changed();
        return;
    }
    const directory = path.dirname(target);
    if (!(await exists(directory))) preparedDirectories.delete(directory);
    if (!preparedDirectories.has(directory))
        preparedDirectories.set(directory, ensurePrivateDirectory(directory));
    await preparedDirectories.get(directory);
    await checkBackupSpace(directory, expected.size);
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
        if (!snapshotEqual(await streamFile(source, temporary), expected))
            changed();
        await assertNoSymlinks(target);
        await rename(temporary, target);
    } finally {
        await rm(temporary, { force: true });
    }
}

export async function readFileContent(
    root: string,
    relative: string,
    copy = false,
): Promise<ConfigSnapshot> {
    const source = await assertNoSymlinks(root, relative);
    if (!(await exists(source))) return null;
    const snapshot = await streamFile(source, undefined, copy);
    if (copy) return snapshot;
    const structured = /\.(?:ya?ml|json|properties|toml)$/i.test(relative);
    if (snapshot.size <= runtimeLimit("files.maxManagedTextBytes")) {
        const bounded = await readBoundedRegularFile(source, {
            // Allocate only the verified size for small text files.
            maxBytes: snapshot.size,
            failure: changed,
        });
        if (!bounded) changed();
        const bytes = bounded.bytes;
        if (
            createHash("sha256").update(bytes).digest("hex") !== snapshot.sha256
        )
            changed();
        try {
            const text = new TextDecoder("utf-8", { fatal: true }).decode(
                bytes,
            );
            if (structured || !text.includes("\0")) return text;
        } catch {
            /* Non-text files are compared by hash. */
        }
    }
    if (structured)
        throw new CrafleetError(
            "FILES_UNSUPPORTED",
            `Structured configuration must be valid UTF-8 within files.maxManagedTextBytes (${runtimeValue("files.maxManagedTextBytes")} bytes).`,
            3,
        );
    return snapshot;
}

export async function writeFileContent(
    projectDir: string,
    root: string,
    relative: string,
    content: ConfigSnapshot,
): Promise<void> {
    const target = await assertNoSymlinks(root, relative);
    if (content === null) {
        if (await exists(target)) {
            if (!(await lstat(target)).isFile()) changed();
            await rm(target);
        }
    } else if (typeof content === "string") {
        await atomicWrite(target, content);
    } else {
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        const temporary = `${target}.${randomUUID()}.tmp`;
        try {
            if (
                !snapshotEqual(
                    await streamFile(
                        objectPath(projectDir, content),
                        temporary,
                    ),
                    content,
                )
            )
                changed();
            await assertNoSymlinks(root, relative);
            await rename(temporary, target);
        } finally {
            await rm(temporary, { force: true });
        }
    }
}

export function mergeFileContent(
    relative: string,
    previous: ConfigSnapshot,
    base: ConfigSnapshot,
    runtime: ConfigSnapshot,
    copy = false,
): { content: ConfigSnapshot; conflicts: string[] } {
    if (
        !copy &&
        ![previous, base, runtime].some(
            (value) => typeof value === "object" && value !== null,
        )
    )
        return mergeConfigDocuments(
            relative,
            previous as string | null,
            base as string | null,
            runtime as string | null,
        );
    if (sameFileBytes(base, runtime))
        return { content: copy ? runtime : base, conflicts: [] };
    if (sameFileBytes(base, previous))
        return { content: runtime, conflicts: [] };
    if (sameFileBytes(runtime, previous))
        return { content: base, conflicts: [] };
    return { content: base, conflicts: ["/"] };
}

// A change in file mode can pair a saved text observation with a new byte snapshot.
export function sameFileBytes(
    left: ConfigSnapshot,
    right: ConfigSnapshot,
): boolean {
    if (typeof left === "string" && right !== null && typeof right === "object")
        return (
            Buffer.byteLength(left) === right.size &&
            createHash("sha256").update(left).digest("hex") === right.sha256
        );
    if (typeof right === "string" && left !== null && typeof left === "object")
        return sameFileBytes(right, left);
    return snapshotEqual(left, right);
}

/** Binary values are never interpreted as secret templates or printed as file content. */
export class FileSecrets {
    // Reuse validation only within this operation's fixed secret set; file reads stay fresh.
    private readonly validated = new Set<string>();
    private readonly tokenized = new Map<string, string>();
    private tokenizedBytes = 0;
    constructor(
        private readonly text: ConfigSecrets,
        private readonly copyFile: (relative: string) => boolean = () => false,
    ) {}
    private validationKey(relative: string, content: string): string {
        return `${relative}\0${createHash("sha256").update(content).digest("hex")}`;
    }
    assertTemplate(relative: string, content: ConfigSnapshot): void {
        if (typeof content === "string") {
            if (this.copyFile(relative)) {
                if (content.includes(secretMarker)) copySecret();
                return;
            }
            const key = this.validationKey(relative, content);
            if (this.validated.has(key)) return;
            this.text.assertTemplate(relative, content);
            if (
                this.validated.size <
                runtimeLimit("files.maxValidatedCacheEntries")
            )
                this.validated.add(key);
        }
    }
    tokenize(
        relative: string,
        content: ConfigSnapshot,
        templates?: string[],
    ): ConfigSnapshot {
        if (typeof content !== "string") return content;
        if (this.copyFile(relative)) {
            this.assertTemplate(relative, content);
            return content;
        }
        if (
            !content.includes("${secret:") &&
            this.validated.has(this.validationKey(relative, content))
        ) {
            // Successful validation also rejects encoded/non-scalar placeholders.
            // Reuse it only when no allowed template protects a token location.
            for (const template of templates ?? [])
                this.assertTemplate(relative, template);
            if (
                templates?.every(
                    (template) => !template.includes("${secret:"),
                ) ??
                true
            )
                return content;
        }
        if (!this.text.hasSecrets) {
            // With no secret values, validated text needs no substitution.
            // Keep credential and unknown-token validation before this shortcut.
            this.assertTemplate(relative, content);
            for (const template of templates ?? [])
                this.assertTemplate(relative, template);
            return content;
        }
        // A later check still reads the file again. Reuse only a successful
        // interpretation of identical bytes, path and allowed token locations.
        const key = createHash("sha256")
            .update(JSON.stringify([relative, content, templates ?? null]))
            .digest("hex");
        const cached = this.tokenized.get(key);
        if (cached !== undefined) return cached;
        const result = this.text.tokenize(relative, content, templates);
        const bytes = Buffer.byteLength(result, "utf8");
        if (
            this.tokenized.size <
                runtimeLimit("files.maxTokenizedCacheEntries") &&
            this.tokenizedBytes + bytes <=
                runtimeLimit("files.maxTokenizedCacheBytes")
        ) {
            this.tokenized.set(key, result);
            this.tokenizedBytes += bytes;
        }
        return result;
    }
    inject(relative: string, content: ConfigSnapshot): ConfigSnapshot {
        if (typeof content !== "string") return content;
        if (this.copyFile(relative)) {
            this.assertTemplate(relative, content);
            return content;
        }
        if (
            relative !== "server.properties" &&
            (!this.text.hasSecrets || !content.includes("${secret:"))
        ) {
            this.assertTemplate(relative, content);
            return content;
        }
        return this.text.inject(relative, content);
    }
    persist(): Promise<void> {
        return this.text.persist();
    }
    redact(value: string): string {
        return this.text.redact(value);
    }
}
export async function loadFileSecrets(
    projectDir: string,
    references: Parameters<typeof loadConfigSecrets>[1],
    copyFile?: (relative: string) => boolean,
): Promise<FileSecrets> {
    return new FileSecrets(
        await loadConfigSecrets(projectDir, references),
        copyFile,
    );
}
