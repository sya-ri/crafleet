import picomatch from "picomatch";
import { CrafleetError } from "./errors.js";
import {
    DEFAULT_SETTINGS,
    type RuntimeSettings,
    settingLimit,
} from "./settings.js";

export interface ConfigCandidateRule {
    include: boolean;
    mode?: ConfigFileMode;
    root: string;
    maxDirectoryDepth: number;
    matches: (relative: string) => boolean;
}

export type ConfigFileMode = "copy" | "merge" | "exclude";
export type ConfigFilePattern =
    | string
    | { pattern: string; mode: ConfigFileMode };

function invalidPattern(): never {
    throw new CrafleetError(
        "CONFIG_PATTERNS",
        "Configuration candidate rules must be runtime-relative file globs using *, **, ?, or character classes, with optional ! exclusions. Absolute paths, parent traversal, braces and regular expressions are not supported.",
        2,
    );
}

/** Compile ordered rules without allowing discovery outside the runtime tree. */
export function configCandidateRules(
    patterns: readonly ConfigFilePattern[],
    settings: RuntimeSettings = DEFAULT_SETTINGS,
): ConfigCandidateRule[] {
    if (patterns.length > settingLimit(settings, "files.maxPatterns"))
        invalidPattern();
    return patterns.map((entry) => {
        const value = typeof entry === "string" ? entry : entry.pattern;
        if (
            !value ||
            value.length > settingLimit(settings, "files.maxPatternChars") ||
            value.startsWith("!!")
        )
            invalidPattern();
        const mode = typeof entry === "string" ? undefined : entry.mode;
        const negated = value.startsWith("!");
        const include = !negated && mode !== "exclude";
        const pattern = (negated ? value.slice(1) : value)
            .replaceAll("\\", "/")
            .replace(/^\.\//u, "");
        const segments = pattern.split("/");
        if (
            /[:{}()|]/u.test(pattern) ||
            [...pattern].some(
                (character) =>
                    character.charCodeAt(0) < 32 ||
                    character.charCodeAt(0) === 127,
            ) ||
            segments.some((segment) => ["", ".", ".."].includes(segment))
        )
            invalidPattern();
        const magic = segments.findIndex((segment) => /[*?[]/u.test(segment));
        const root = segments
            .slice(0, magic === -1 ? segments.length - 1 : magic)
            .join("/");
        try {
            return {
                include,
                ...(mode === undefined ? {} : { mode }),
                root,
                maxDirectoryDepth: segments.includes("**")
                    ? Number.POSITIVE_INFINITY
                    : segments.length - 1,
                matches: picomatch(pattern, {
                    dot: true,
                    nocase: false,
                    nonegate: true,
                    noextglob: true,
                    nobrace: true,
                    strictBrackets: true,
                    maxLength: settingLimit(settings, "files.maxPatternChars"),
                }),
            };
        } catch {
            return invalidPattern();
        }
    });
}

export function selectConfigCandidate(
    relative: string,
    rules: readonly ConfigCandidateRule[],
    included = false,
): boolean {
    return (
        rules.findLast((rule) => rule.matches(relative))?.include ?? included
    );
}

export function selectCopyCandidate(
    relative: string,
    rules: readonly ConfigCandidateRule[],
): boolean {
    const rule = rules.findLast((candidate) => candidate.matches(relative));
    return rule?.include === true && rule.mode === "copy";
}
