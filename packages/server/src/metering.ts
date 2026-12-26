/**
 * What an edition that counts and limits use is asked at each tool call, in the server's own
 * order: before the call runs, which may refuse it, and once it has answered. An edition with no
 * such thing serves every call as it always has.
 */
import type { ToolName } from "@uketsugi/contracts";
import type { Caller, ClientInfo, ToolCallResult, ToolFailure } from "@uketsugi/core";

/** A tool call as metering sees it: what was asked, by which client. Never its arguments. */
export interface MeteredCall {
  readonly tool: ToolName;
  /** Whether the tool changes what its project holds. */
  readonly writes: boolean;
  readonly client: ClientInfo;
}

export interface Metering {
  /** A refusal the caller is answered with instead of the call's result, or null to let the call run. */
  before(caller: Caller, call: MeteredCall): Promise<ToolFailure | null>;
  /** Told what a call that ran answered. A failure here is reported and does not change the answer. */
  after(caller: Caller, call: MeteredCall, result: ToolCallResult): Promise<void>;
}
