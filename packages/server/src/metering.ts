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

/** What a request is, as a count of it sees it: which road, and how many bytes of body it sends. */
export interface MeteredRequest {
  readonly road: "mcp" | "api" | "hook" | "export";
  /** The body's size: what `Content-Length` says, or what was read of a body that says nothing; 0 where there is none. */
  readonly bytes: number;
}

/** A request turned away: what the person is told, and in how many seconds the same request would be taken. */
export interface RequestRefused {
  readonly failure: ToolFailure;
  readonly seconds: number;
}

export interface Metering {
  /** A refusal the caller is answered with instead of the call's result, or null to let the call run. */
  before(caller: Caller, call: MeteredCall): Promise<ToolFailure | null>;
  /**
   * Asked of every request a signed-in person makes, before the database or the work is asked for:
   * a refusal answers the request in its place, or null lets it through. An edition that counts
   * only tool calls leaves this out.
   */
  request?(caller: Caller, request: MeteredRequest): Promise<RequestRefused | null>;
  /**
   * Asked of a closing note (a `Stop` or `SessionEnd` hook) that the count turned away, and that is
   * small: what a session ends with is what the next one starts from, so an edition may take it from
   * an allowance of its own. A refusal turns it away like anything else; null takes it. An edition
   * that leaves this out takes every such note.
   */
  closing?(caller: Caller): Promise<ToolFailure | null>;
  /**
   * Asked before a person leaves one more thing behind that stays: a hook's event (`SessionStart`,
   * `Stop`, ...) that may begin a session, or `invitation`. A refusal for a hook is told to the
   * harness without an error; null lets it through.
   */
  held?(caller: Caller, what: string): Promise<ToolFailure | null>;
  /** Told what a call that ran answered. A failure here is reported and does not change the answer. */
  after(caller: Caller, call: MeteredCall, result: ToolCallResult): Promise<void>;
}
