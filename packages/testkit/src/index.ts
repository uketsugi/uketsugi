/** Test support: fakes for the ports that read the world, an MCP client, a tool caller, a test database, and the conformance suites a port's adapter must pass. */
export {
  everyoneOf,
  FakeClock,
  FakeEmbedder,
  FakeIdGen,
  FakeRunner,
  fakeUuid,
  lcg,
} from "./fakes.ts";
export { browserOn, cookieOf, type Ask } from "./browser.ts";
export { startFakeServer, type Answer, type FakeServer, type Heard } from "./fake-server.ts";
export { closedAfterEach } from "./closing.ts";
export { eventually } from "./eventually.ts";
export { waitingOnHeldUnit } from "./held-unit.ts";
export { joinedBy } from "./joining.ts";
export { HANG_GUARD_MS } from "./guard.ts";
export { connectMcp } from "./mcp-client.ts";
export type { McpCallResult, McpConnectOptions, McpTestClient } from "./mcp-client.ts";
export { toolCaller, type Called, type ToolCaller } from "./tool-caller.ts";
export {
  chatAsked,
  chatCompletion,
  startFakeProvider,
  type FakeProvider,
  type ProviderRequest,
} from "./provider.ts";
export {
  createTestDatabase,
  onTestServer,
  sessionsOn,
  TEST_POSTGRES_URL,
  type TestDatabase,
} from "./postgres.ts";
export { describeModelStepConformance } from "./conformance/model-step.ts";
export { describeEmbedderConformance } from "./conformance/embedder.ts";
export { describeGroupConformance } from "./conformance/groups.ts";
export { describeMoveConformance } from "./conformance/moves.ts";
export { describeStoreConformance } from "./conformance/store.ts";
export { describeTaskStoreConformance } from "./conformance/tasks.ts";
export {
  content as sampleFactContent,
  event as sampleEvent,
  PROJECT as SAMPLE_PROJECT,
  targetOf,
  type StoreHarness,
} from "./conformance/support.ts";
