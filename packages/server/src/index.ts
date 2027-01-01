/** The server package: the one composition function, and the wiring of the server `ukt` runs. */
export { composeServer, listenStarting, localUrl, navigates } from "./compose.ts";
export type {
  ComposeOptions,
  Edition,
  EditionHost,
  Listener,
  PersonApi,
  Listening,
  StartingListener,
  StartingOptions,
  UketsugiServer,
} from "./compose.ts";
export type { Metering, MeteredCall, MeteredRequest, RequestRefused } from "./metering.ts";
export {
  administers,
  codeOf,
  dropEmptySessions,
  erasedSubject,
  hasSessionIn,
  holdPerson,
  holdSubject,
  inStoreNames,
  lastLeftAt,
  countLivePeople,
  livePeople,
  openInvitations,
  organizationsEverIn,
  projectsHeld,
  sessionsBegunSince,
  sessionsHeld,
  askForProbes,
  HOLD_KEY,
  HOLD_PROBES,
  STORE_MIGRATION_TABLE,
  STORE_MIGRATIONS,
  StoreReleaseError,
  turnsWaitingSince,
  wasErased,
  type Database,
  type LivePerson,
  type StoreExtension,
  type Whose,
} from "@uketsugi/store";
export { startingFailure, type Starting } from "./starting.ts";
export type { HarnessRefusals, TokenNeed } from "./errors.ts";
export { OPEN_DASHBOARD_WORDS, type DashboardWords } from "./dashboard-words.ts";
export type { Pending, PendingOptions } from "./pending.ts";
export { hostProof, SESSION_COOKIE_PREFIX, type AuthEnv } from "./auth.ts";
export { DEFAULT_HOST, loopbackOfEvery } from "./guard.ts";
export { connectInfo, withoutToken, word } from "./connect.ts";
export { SERVER_NAME } from "@uketsugi/contracts";
export { openLocalPorts, openPorts, startLocalServer } from "./local.ts";
export type {
  LocalPorts,
  LocalPortsOptions,
  LocalServer,
  LocalServerOptions,
  OpenedPorts,
  PortsOptions,
} from "./local.ts";
export {
  createModelRunner,
  DEFAULT_DAILY_TOKENS,
  MODEL_PROVIDERS,
  modelName,
  modelSpec,
  parseModel,
  PROVIDERS,
  servesOnly,
} from "./model-runner.ts";
export type { ModelConfig, ModelProvider } from "./model-runner.ts";

/** The port `ukt serve` listens on unless it is told another. */
export const DEFAULT_PORT = 7410;
