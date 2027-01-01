/**
 * `endOnSignal` with a close that never ends: the process stops itself at the bound, says so on
 * its error output and exits with code 0. Run as: node --conditions=@uketsugi/source stop-hung.ts
 */
import { endOnSignal } from "../src/serve.ts";

const stopping = endOnSignal(300);
stopping.storeOpen(() => new Promise<void>(() => undefined));
setInterval(() => undefined, 1000);
process.kill(process.pid, "SIGTERM");
