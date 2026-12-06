import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { type BackupSnapshot, CrafleetError } from "@crafleet/core";
import { filter } from "stream-json/filters/filter.js";
import { streamArray } from "stream-json/streamers/stream-array.js";
import { backupRecord as record } from "./metadata.js";

// Supported restic versions retain every decoded snapshot in one invocation.
export const snapshotReadBatchSize = 4;

function invalidListing(): CrafleetError {
    return new CrafleetError(
        "BACKUP_JSON",
        "Restic returned incomplete or invalid snapshot metadata. If the repository changed during listing, retry.",
        3,
    );
}

export async function readSnapshotIds(
    stream: Readable,
    ids: string[],
): Promise<void> {
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of lines) {
        if (!/^[a-f0-9]{64}$/u.test(line)) throw invalidListing();
        ids.push(line);
    }
}

export async function readSnapshotSummaries(
    stream: Readable,
    ids: string[],
    projectTag: string,
    includePaths: boolean,
    onSnapshot: (snapshot: BackupSnapshot) => void,
): Promise<void> {
    const fields = new Set(["id", "time", "hostname", "tags"]);
    if (includePaths) fields.add("paths");
    const remaining = new Set(ids);
    try {
        await pipeline(
            stream,
            filter.withParserAsStream({
                acceptObjects: true,
                filter: (stack) =>
                    stack.length === 2 &&
                    typeof stack[0] === "number" &&
                    typeof stack[1] === "string" &&
                    fields.has(stack[1]),
            }),
            streamArray.asStream(),
            async (items) => {
                for await (const {
                    value,
                } of items as AsyncIterable<streamArray.StreamArrayItem>) {
                    if (
                        !record(value) ||
                        typeof value.id !== "string" ||
                        !remaining.delete(value.id) ||
                        typeof value.time !== "string" ||
                        !Number.isFinite(Date.parse(value.time)) ||
                        (value.tags !== undefined && !Array.isArray(value.tags))
                    )
                        throw invalidListing();

                    const tags = (value.tags ?? []).filter(
                        (tag: unknown): tag is string =>
                            typeof tag === "string",
                    );
                    if (!tags.includes(projectTag)) continue;
                    onSnapshot({
                        id: value.id,
                        shortId: value.id.slice(0, 8),
                        time: value.time,
                        tags,
                        ...(typeof value.hostname === "string"
                            ? { hostname: value.hostname }
                            : {}),
                        ...(includePaths
                            ? {
                                  paths: Array.isArray(value.paths)
                                      ? value.paths.filter(
                                            (item): item is string =>
                                                typeof item === "string",
                                        )
                                      : [],
                              }
                            : {}),
                    });
                }
            },
        );
    } catch (error) {
        if (error instanceof CrafleetError) throw error;
        throw invalidListing();
    }
    if (remaining.size > 0) throw invalidListing();
}

export function compareSnapshotTimes(a: string, b: string): number {
    const milliseconds = Date.parse(a) - Date.parse(b);
    if (milliseconds !== 0) return milliseconds;
    // Date.parse rounds restic's RFC 3339 timestamps down to milliseconds.
    const remainder = (time: string) =>
        Number(
            (/\.[0-9]{3}([0-9]{1,6})/u.exec(time)?.[1] ?? "").padEnd(6, "0"),
        );
    return remainder(a) - remainder(b);
}
