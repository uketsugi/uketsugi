/** The service and the address checks of `ukt doctor`: how the server is kept running, and what answers where it listens. */
import { localUrl } from "@uketsugi/server";
import type { Finding } from "./doctor.ts";
import type { Home } from "./home.ts";
import { servingOf } from "./program.ts";
import type { Io } from "./report.ts";
import { whoAnswers } from "./server-client.ts";
import { lastWords, linesOf, serves, startFix, type ServiceState } from "./service.ts";

/** The address this data directory's server listens on, as it is told to. */
export async function listensAt(home: Home): Promise<string> {
  const runs = await servingOf(home, {});
  return localUrl(runs.host, Number(runs.port));
}

/** Where something that is not this data directory's server answers, at the address this one would listen on; null where nothing does. */
export async function foreignAnswer(home: Home): Promise<string | null> {
  const origin = await listensAt(home);
  const who = await whoAnswers(home, origin);
  return who === "other" || who === "silent" ? origin : null;
}

/**
 * Whether the server runs as its person's service: installed, enabled and running, with the
 * commands that stop it, start it and show what it printed. For one that is not running, the
 * cause: another program on its port, else the last lines it printed, and a fix that addresses it.
 */
export async function checkService(
  io: Io,
  env: NodeJS.ProcessEnv,
  service: ServiceState,
  home: Home,
  logout: { short: string } | null,
): Promise<Finding> {
  const check = "service";
  const byHand = "the server runs while `ukt serve` does";
  if (!service.manager) return { check, state: "ok", detail: `none: ${service.why}, so ${byHand}` };
  if (service.text === null)
    return { check, state: "warn", detail: `not installed, so ${byHand}`, fix: "ukt setup" };
  if (!serves(service, home))
    return {
      check,
      state: "warn",
      detail: `${service.via.name} serves another data directory, so here ${byHand}`,
      fix: "ukt setup",
    };
  const lines = linesOf(service, home);
  const notes = [
    `stop: ${lines.stop}`,
    `start: ${lines.start}`,
    `log: ${lines.log}`,
    ...(logout === null ? [] : [logout.short]),
  ];
  if (!service.running) {
    const detail = `${service.via.name} is installed and not running: ${service.standing}`;
    const origin = await foreignAnswer(home);
    if (origin !== null)
      return {
        check,
        state: "fail",
        detail: `${detail}. Something that is not this data directory's server answers at ${origin}, which is the service's port`,
        fix: "ukt setup --port <a free port>",
        notes,
      };
    const why = (await lastWords(io, env, home)).trim().split("\n");
    const fix = startFix(service, home);
    return { check, state: "fail", detail, fix, notes: [...notes, ...why] };
  }
  return service.enabled
    ? { check, state: "ok", detail: `${service.via.name} is ${service.via.onAndRunning}`, notes }
    : {
        check,
        state: "warn",
        detail: `${service.via.name} is running, but not enabled: it will not start at your next login`,
        fix: "ukt setup",
        notes,
      };
}
