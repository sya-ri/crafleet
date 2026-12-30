import { DEFAULT_SETTINGS } from "@crafleet/core";
export const RESTIC_VERSION = "0.20.0";

export interface ResticAsset {
    name: string;
    size: number;
    sha256: string;
    compression: "zip" | "bz2";
}

// Verified against the official restic release assets on 2026-12-29.
// Pins are updated deliberately with the supported restic release, never at runtime.
export const RESTIC_ASSETS: Readonly<Record<string, ResticAsset>> = {
    "darwin-x64": {
        name: `restic_${RESTIC_VERSION}_darwin_amd64.bz2`,
        size: 13119441,
        sha256: "21f0070ef2bc6f3da2e33c070628e3e026e5237ba5fcddb1f9e0e8cabdd809d5",
        compression: "bz2",
    },
    "darwin-arm64": {
        name: `restic_${RESTIC_VERSION}_darwin_arm64.bz2`,
        size: 12147949,
        sha256: "0962c515acd9fb6937a658e9d8505200f72a6a0c6a2d334c0290b8002377dfb7",
        compression: "bz2",
    },
    "linux-x64": {
        name: `restic_${RESTIC_VERSION}_linux_amd64.bz2`,
        size: 12639573,
        sha256: "0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7",
        compression: "bz2",
    },
    "linux-arm64": {
        name: `restic_${RESTIC_VERSION}_linux_arm64.bz2`,
        size: 11274882,
        sha256: "1188daded239bccb5952a01d2ad33e77a0d3dc34f9d9fc1e7fdda618d44938ef",
        compression: "bz2",
    },
    "win32-x64": {
        name: `restic_${RESTIC_VERSION}_windows_amd64.zip`,
        size: 13944434,
        sha256: "bba9061c3dce081701ab353ec8cb73a78be73b71a538aad560f2d1067602b7fe",
        compression: "zip",
    },
};

export const MAX_RESTIC_BINARY_BYTES =
    DEFAULT_SETTINGS["backup.maxResticBinaryBytes"];
