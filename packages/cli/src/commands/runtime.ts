import path from "node:path";
import {
    connectServerConsole,
    followServerLogsFrom,
    NodeFilesManager,
    readConsoleHistory,
    readOlderServerLogs,
    readRecentServerLogs,
    readRuntimeIntent,
    readYaml,
    recoverBackupRestore,
    recoverGroupBackupRestore,
    recoverManifests,
    recoverProcessLocks,
    runtimeValue,
    saveConsoleCommand,
    stopWithIntent,
    superviseProject,
} from "@crafleet/adapters";
import { CrafleetError } from "@crafleet/core";
import type { Command } from "commander";
import { openInteractiveConsole } from "../presentation/console.js";
import { openJsonConsole } from "../presentation/json-console.js";
import {
    formatRuntimeLogChunk,
    RuntimeLogFormatter,
} from "../presentation/log-format.js";
import { offerConsoleAddon } from "./addons.js";
import type { CommandContext } from "./context.js";
import { batchFailureUnit } from "./failures.js";

function withoutFinalLogTerminator(text: string): string {
    return text.endsWith("\n") ? text.slice(0, -1) : text;
}

export function registerRuntimeCommands(
    program: Command,
    context: CommandContext,
): void {
    const operate = async (
        command: Command,
        action: "start" | "restart" | "stop",
    ) => {
        const dryRun = context.globals(command).dryRun ?? false;
        if (action !== "stop") {
            const batches = await context.batches(command, true);
            const active = Boolean(command.opts().active);
            const results: unknown[] = [];
            for (const batch of batches) {
                try {
                    if (batch.group)
                        context.append(results, {
                            group: batch.group,
                            result: await context
                                .group(batch, true)
                                .operate(action, active, dryRun),
                        });
                    else {
                        const project = batch.projects[0];
                        if (!project)
                            throw new CrafleetError(
                                "EMPTY_SELECTION",
                                "No project selected.",
                                2,
                            );
                        const deployment = await context.deployment(
                            project,
                            undefined,
                            true,
                        );
                        context.append(results, {
                            project: project.manifest.name,
                            result: dryRun
                                ? await deployment.plan()
                                : await deployment[action](active),
                        });
                    }
                } catch (error) {
                    context.append(
                        results,
                        context.partialFailure(
                            error,
                            batches.length,
                            batchFailureUnit(batch),
                            "Operation failed; inspect this recovery unit's doctor and logs.",
                        ),
                    );
                }
            }
            return results;
        }
        const projects = await context.projects(command);
        const results: unknown[] = [];
        for (const project of projects) {
            try {
                const deployment = await context.deployment(project);
                const value = dryRun
                    ? { action, ...(await deployment.plan()) }
                    : await deployment.stop(Boolean(command.opts().force));
                context.append(results, {
                    project: project.manifest.name,
                    ok: true,
                    result: value,
                });
            } catch (error) {
                context.append(
                    results,
                    context.partialFailure(
                        error,
                        projects.length,
                        { project: project.manifest.name },
                        "Operation failed; inspect this project's doctor and logs.",
                    ),
                );
            }
        }
        return results;
    };
    for (const action of ["start", "restart"] as const)
        context.action(
            program
                .command(action)
                .description(
                    `${action === "start" ? "Start" : "Gracefully restart"} the server, applying verified pending with a cold backup when configured.`,
                )
                .option(
                    "--active",
                    "start the current active installation; do not apply pending",
                ),
            async (_, command) => operate(command, action),
        );
    context.action(
        program
            .command("stop")
            .description(
                "Gracefully stop and verify Java has exited; never apply pending.",
            )
            .option(
                "--force",
                "explicitly kill only this runner's authenticated Java child",
            ),
        async (_, command) => {
            const globals = context.globals(command);
            const force = Boolean(command.opts().force);
            if (force && !globals.dryRun)
                await context.ask(
                    command,
                    "Force termination can lose server data. Terminate this owned Java process?",
                );
            // Broken YAML must not prevent stopping the current owned process.
            if (!globals.recursive && !globals.filter?.length) {
                const controller = await context.controller(command);
                return globals.dryRun
                    ? controller.status()
                    : stopWithIntent(controller, force);
            }
            return operate(command, "stop");
        },
    );
    context.action(
        program
            .command("status")
            .description(
                "Query the authenticated runner; ambiguous or unreachable processes are unknown.",
            ),
        async (_, command) => {
            const globals = context.globals(command);
            if (!globals.recursive && !globals.filter?.length) {
                const controller = await context.controller(command);
                const status = {
                    ...(await controller.status()),
                    intent:
                        (await readRuntimeIntent(controller.projectDir))
                            ?.desired ?? null,
                };
                if (globals.json) return status;

                // A broken declaration must still allow process inspection.
                const declaration = (await readYaml(
                    path.join(controller.projectDir, "crafleet.yaml"),
                ).catch(() => undefined)) as { name?: unknown } | undefined;
                const name = declaration?.name;
                return {
                    ...status,
                    project:
                        typeof name === "string" && name.trim()
                            ? name
                            : path.basename(controller.projectDir),
                };
            }
            return context.collect(
                await context.projects(command),
                async (project) => ({
                    project: project.manifest.name,
                    ...(await (
                        await context.deployment(project)
                    ).controller.status()),
                    intent:
                        (await readRuntimeIntent(project.dir))?.desired ?? null,
                }),
            );
        },
    );
    context.action(
        program
            .command("command <text>")
            .description(
                "Send one console command to the authenticated runner.",
            ),
        async ([text], command) => {
            const dryRun = context.globals(command).dryRun ?? false;
            if (!dryRun)
                await (await context.controller(command)).command(String(text));
            return { sent: !dryRun };
        },
    );
    const streamLogs = async (command: Command, stopOnInterrupt = false) => {
        const dir = await context.runtimeDir(command);
        const json = context.globals(command).json ?? false;
        const controller = await context.controller(command);
        const abort = new AbortController();
        const formatter = new RuntimeLogFormatter();
        const output = (chunk: string) => {
            if (chunk)
                process.stdout.write(
                    formatRuntimeLogChunk(chunk, json, formatter),
                );
        };
        const onAbort = () => {
            abort.abort();
        };
        context.abort.signal.addEventListener("abort", onAbort, {
            once: true,
        });
        if (context.abort.signal.aborted) abort.abort();
        const poll = stopOnInterrupt
            ? setInterval(() => {
                  void controller
                      .status()
                      .then((status) => {
                          if (status.status === "stopped") abort.abort();
                      })
                      .catch(() => abort.abort());
              }, runtimeValue("runtime.statusPollMs"))
            : undefined;
        let resume: (() => void) | undefined;
        try {
            const lines = Number(command.opts().lines ?? 100);
            let snapshot = await context.step(
                "Loading recent server logs",
                () => readRecentServerLogs(dir, lines),
            );
            context.onProgress({
                id: "log-follow",
                message: "Following server logs",
                state: "complete",
            });
            resume = context.pauseOutput();
            output(snapshot.text);
            while (!abort.signal.aborted) {
                let reset = false;
                for await (const event of followServerLogsFrom(
                    dir,
                    snapshot.follow,
                    abort.signal,
                )) {
                    if (event.kind === "append") output(event.text);
                    else {
                        reset = true;
                        break;
                    }
                }
                if (!reset || abort.signal.aborted) break;
                formatter.reset();
                snapshot = await readRecentServerLogs(dir, lines);
                output(snapshot.text);
            }
        } finally {
            resume?.();
            if (poll) clearInterval(poll);
            context.abort.signal.removeEventListener("abort", onAbort);
            if (
                stopOnInterrupt &&
                (await controller.status()).status === "running"
            )
                await stopWithIntent(controller);
        }
        return {
            detached: !stopOnInterrupt,
            status: await controller.status(),
        };
    };
    context.action(
        program
            .command("logs")
            .description(
                "Read redacted runner logs; Ctrl-C detaches without stopping the server.",
            )
            .option("-n, --lines <number>", "number of tail lines", "100")
            .option("-f, --follow", "continue following the log"),
        async (_, command) => {
            if (command.opts().follow && !context.globals(command).dryRun)
                return streamLogs(command);
            const snapshot = await readRecentServerLogs(
                await context.runtimeDir(command),
                Number(command.opts().lines),
            );
            return withoutFinalLogTerminator(snapshot.text);
        },
    );
    context.action(
        program
            .command("run")
            .description(
                "Start and follow the server in this terminal; Ctrl-C requests graceful stop.",
            )
            .option("--active", "leave pending untouched"),
        async (_, command) => {
            const project = await context.one(command);
            await context.batches(command, true);
            const deployment = await context.deployment(
                project,
                undefined,
                true,
            );
            if (context.globals(command).dryRun) return deployment.plan();
            try {
                await deployment.start(Boolean(command.opts().active));
            } catch (error) {
                if (context.abort.signal.aborted) {
                    const status = await deployment.controller.status();
                    if (
                        ["starting", "running", "stopping"].includes(
                            status.status,
                        )
                    )
                        await stopWithIntent(deployment.controller);
                }
                throw error;
            }
            return streamLogs(command, true);
        },
    );
    context.action(
        program
            .command("supervise")
            .description(
                "Watch one project's durable runtime intent; restart only active, offline installations. Host shutdown preserves intent.",
            ),
        async (_, command) => {
            const project = await context.one(command);
            if (context.globals(command).dryRun)
                return {
                    project: project.manifest.name,
                    intent:
                        (await readRuntimeIntent(project.dir))?.desired ?? null,
                    activeOnly: true,
                    offline: true,
                };
            await superviseProject(
                project,
                context.store,
                context.runnerEntry,
                context.abort.signal,
            );
            return { project: project.manifest.name, supervisorStopped: true };
        },
    );
    context.action(
        program
            .command("console")
            .option(
                "--ask-addon",
                "Ask about tab completion once, even when the question was dismissed for this server",
            )
            .description(
                "Open a console; --json accepts id/command NDJSON without a TTY. Ctrl-C or EOF detaches.",
            ),
        async (_, command) => {
            if (command.opts().askAddon && context.globals(command).yes)
                throw new CrafleetError(
                    "CLI_USAGE",
                    "--ask-addon cannot be combined with --yes.",
                    2,
                );
            const controller = await context.controller(command);
            if (context.globals(command).dryRun) return controller.status();
            if (context.globals(command).json) {
                const connection = await connectServerConsole(
                    await controller.record(),
                    context.abort.signal,
                );
                const dir = await context.runtimeDir(command);
                const result = await openJsonConsole({
                    ...connection,
                    input: process.stdin,
                    output: process.stdout,
                    loadRecent: () => readRecentServerLogs(dir),
                    follow: (checkpoint, signal) =>
                        followServerLogsFrom(dir, checkpoint, signal),
                    signal: context.abort.signal,
                });
                process.exitCode = result.exitCode;
                return result;
            }
            if (!process.stdin.isTTY || !process.stdout.isTTY)
                throw new CrafleetError(
                    "CONSOLE_TTY",
                    "console requires a terminal. Use console --json or command <text> for scripts.",
                    2,
                );
            if ((await controller.status()).status !== "running")
                throw new CrafleetError(
                    "SERVER_NOT_RUNNING",
                    "Start the server before attaching its console.",
                    3,
                );
            const dir = await context.runtimeDir(command);
            const project = await context.one(command);
            let initialMessage = await offerConsoleAddon(
                project,
                context,
                command,
            );
            if ((await controller.capabilities()).requiresAddonUpdate)
                initialMessage =
                    "Update the console addon and restart the server to apply the configured console limits.";
            let history: string[] = [];
            try {
                history = await readConsoleHistory(dir);
            } catch {
                initialMessage =
                    "Could not read saved command history; session history remains available.";
            }
            if ((await controller.status()).status !== "running")
                throw new CrafleetError(
                    "SERVER_NOT_RUNNING",
                    "The server stopped before the console could attach.",
                    3,
                );
            context.onProgress({
                id: "console-ready",
                message: "Opening server console",
                state: "complete",
            });
            await context.interaction(() =>
                openInteractiveConsole({
                    history,
                    saveCommand: (text) => saveConsoleCommand(dir, text),
                    ...(initialMessage ? { initialMessage } : {}),
                    completeCommand: async (request, signal) =>
                        (await controller.capabilities()).completion
                            ? controller.completeCommand(request, signal)
                            : [],
                    loadRecent: () => readRecentServerLogs(dir),
                    loadOlder: (cursor) => readOlderServerLogs(dir, cursor),
                    follow: (checkpoint, signal) =>
                        followServerLogsFrom(dir, checkpoint, signal),
                    sendCommand: (text) => controller.command(text),
                    signal: context.abort.signal,
                }),
            );
            return { detached: true, serverStopped: false };
        },
    );
    const deploy = program
        .command("deploy")
        .description("Inspect and apply prepared installations.");
    context.action(
        deploy
            .command("plan")
            .description("Show pending application without modifying files."),
        async (_, command) =>
            context.collect(
                await context.projects(command),
                async (project) => ({
                    project: project.manifest.name,
                    ...(await (await context.deployment(project)).plan()),
                }),
            ),
    );
    context.action(
        deploy
            .command("apply")
            .description(
                "Apply pending while stopped with a cold backup when configured; --force permits running settings-only deployment. Do not start Java.",
            )
            .option(
                "--force",
                "allow running settings-only deployment without a cold backup; text may contain save data; restart or supported reload is required, and server writes may overwrite changes",
            ),
        async (_, command) => {
            const results: unknown[] = [];
            const batches = await context.batches(command, true);
            const dryRun = context.globals(command).dryRun ?? false;
            for (const batch of batches) {
                try {
                    if (batch.group)
                        context.append(results, {
                            group: batch.group,
                            result: await context
                                .group(batch)
                                .operate(
                                    "apply",
                                    false,
                                    dryRun,
                                    Boolean(command.opts().force),
                                ),
                        });
                    else
                        for (const project of batch.projects)
                            context.append(results, {
                                project: project.manifest.name,
                                result: await (
                                    await context.deployment(project)
                                ).apply(dryRun, Boolean(command.opts().force)),
                            });
                } catch (error) {
                    context.append(
                        results,
                        context.partialFailure(
                            error,
                            batches.length,
                            batchFailureUnit(batch),
                            "Deployment application failed; inspect this recovery unit with crafleet doctor and crafleet deploy plan.",
                        ),
                    );
                }
            }
            return results;
        },
    );
    context.action(
        deploy
            .command("discard")
            .description(
                "Remove pending only; leave YAML, lock and active untouched.",
            ),
        async (_, command) => {
            const projects = await context.projects(command);
            const dryRun = context.globals(command).dryRun ?? false;
            if (!dryRun)
                await context.ask(
                    command,
                    "Discard prepared pending installations? Desired YAML and lock remain unchanged.",
                );
            const unitKeys = new Set(
                projects.map((project) =>
                    project.manifest.backup?.group
                        ? `group:${project.manifest.backup.group}`
                        : `project:${project.dir}`,
                ),
            );
            const failedGroups = new Set<string>();
            const discarded: string[] = [];
            const failures: ReturnType<CommandContext["partialFailure"]>[] = [];
            for (const project of projects) {
                const recoveryGroup = project.manifest.backup?.group;
                if (recoveryGroup && failedGroups.has(recoveryGroup)) continue;
                try {
                    await (await context.deployment(project)).discard(dryRun);
                    discarded.push(project.manifest.name);
                } catch (error) {
                    failures.push(
                        context.partialFailure(
                            error,
                            unitKeys.size,
                            recoveryGroup
                                ? { group: recoveryGroup }
                                : { project: project.manifest.name },
                            "Pending installation discard failed; inspect this recovery unit with crafleet doctor and crafleet deploy plan.",
                        ),
                    );
                    if (recoveryGroup) failedGroups.add(recoveryGroup);
                }
            }
            const result = { discarded };
            return failures.length ? [result, ...failures] : result;
        },
    );
    context.action(
        program
            .command("recover")
            .description(
                "Recover an interrupted declaration or pre-start deployment; never revert a running new version.",
            )
            .option(
                "--unlock",
                "remove only locks whose recorded owner has exited",
            )
            .option(
                "--keep-runtime",
                "archive an interrupted settings-only deployment and retain runtime files",
            ),
        async (_, command) => {
            const batches = await context.batches(command, true);
            const globals = context.globals(command);
            const dryRun = globals.dryRun ?? false;
            if (command.opts().keepRuntime) {
                const [batch] = batches;
                const project = batch?.projects[0];
                if (
                    batches.length !== 1 ||
                    !project ||
                    batch.group ||
                    batch.projects.length !== 1 ||
                    command.opts().unlock
                )
                    throw new CrafleetError(
                        "KEEP_RUNTIME_UNSUPPORTED",
                        "Select one standalone project and omit --unlock when keeping runtime.",
                        2,
                    );
                if (!dryRun)
                    await context.ask(
                        command,
                        "Keep runtime files, archive the interrupted live deployment, and discard its pending entry?",
                    );
                const deployment = await context.deployment(project);
                return [
                    {
                        project: project.manifest.name,
                        ...(await deployment.recover(
                            dryRun,
                            false,
                            "keep-runtime",
                        )),
                    },
                ];
            }
            const projectResults = [];
            const groupResults = [];
            for (const batch of batches) {
                const unitProjectResults = [];
                try {
                    for (const project of batch.projects) {
                        if (command.opts().unlock)
                            await recoverProcessLocks(project, dryRun);
                        const declarations = await recoverManifests(
                            project.lockRoot,
                            dryRun,
                        );
                        const files = project.manifest.files
                            ? await new NodeFilesManager(
                                  project.dir,
                                  project.manifest.secrets,
                                  {
                                      home: project.home,
                                      lockRoot: project.lockRoot,
                                      patterns:
                                          project.manifest.files?.patterns,
                                  },
                              ).recoverCapture(dryRun)
                            : { recovered: false };
                        const restored =
                            batch.backup && !batch.group
                                ? await recoverBackupRestore(
                                      project,
                                      context.store,
                                      batch.backup,
                                      dryRun,
                                  )
                                : false;
                        const deployment = batch.group
                            ? { recovered: false }
                            : await (await context.deployment(project)).recover(
                                  dryRun,
                              );
                        unitProjectResults.push({
                            project: project.manifest.name,
                            declarations,
                            files,
                            restore: restored,
                            ...deployment,
                        });
                    }
                    if (batch.group) {
                        const restored = await recoverGroupBackupRestore(
                            batch,
                            context.store,
                            {
                                dryRun,
                                offline: globals.offline ?? false,
                                signal: context.abort.signal,
                            },
                        );
                        groupResults.push({
                            group: batch.group,
                            restore: restored,
                            recovered:
                                restored ||
                                (await context.group(batch).recover(dryRun)),
                        });
                    }
                    projectResults.push(...unitProjectResults);
                } catch (error) {
                    const failure = context.partialFailure(
                        error,
                        batches.length,
                        batchFailureUnit(batch),
                        "Recovery failed; inspect this recovery unit with crafleet doctor before retrying.",
                    );
                    if (batch.group) groupResults.push(failure);
                    else projectResults.push(failure);
                }
            }
            return [...projectResults, ...groupResults];
        },
    );
}
