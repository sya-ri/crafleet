import { Readable } from "node:stream";
import type { BackupSnapshot } from "@crafleet/core";
import { describe, expect, it } from "vitest";
import {
    compareSnapshotTimes,
    readSnapshotSummaries,
} from "./snapshot-list.js";

describe("snapshot listing projection", () => {
    it("discards a large legacy path array before assembling the listing entry", async () => {
        const id = "a".repeat(64);
        const projectTag = "crafleet-project:demo";
        const tags = [projectTag];
        const time = "2026-12-01T12:00:00Z";
        const paths =
            `${JSON.stringify(`/staging/${"a".repeat(300)}`)},`.repeat(1024);
        function* chunks() {
            yield Buffer.from('[{"paths":[');
            for (let block = 0; block < 64; block++) yield Buffer.from(paths);
            yield Buffer.from(
                `"/last"],"id":"${id}","time":"${time}","tags":["${projectTag}"]}]`,
            );
        }
        expect(Buffer.byteLength(paths) * 64).toBeGreaterThan(16 * 1024 * 1024);
        const history: BackupSnapshot[] = [];
        await readSnapshotSummaries(
            Readable.from(chunks()),
            [id],
            projectTag,
            false,
            (snapshot) => history.push(snapshot),
        );
        expect(history).toEqual([{ id, shortId: id.slice(0, 8), time, tags }]);
    });

    it("orders restic times within the same millisecond", () => {
        expect(
            compareSnapshotTimes(
                "2026-12-01T12:00:00.0011Z",
                "2026-12-01T21:00:00.001100001+09:00",
            ),
        ).toBeLessThan(0);
    });

    it("rejects truncated or unexpected batch output", async () => {
        const id = "a".repeat(64);
        await expect(
            readSnapshotSummaries(
                Readable.from(['[{"id":']),
                [id],
                "scope",
                false,
                () => undefined,
            ),
        ).rejects.toMatchObject({ code: "BACKUP_JSON" });
        await expect(
            readSnapshotSummaries(
                Readable.from([
                    JSON.stringify([
                        {
                            id: "b".repeat(64),
                            time: "2026-12-01T12:00:00Z",
                        },
                    ]),
                ]),
                [id],
                "scope",
                false,
                () => undefined,
            ),
        ).rejects.toMatchObject({ code: "BACKUP_JSON" });
    });
});
