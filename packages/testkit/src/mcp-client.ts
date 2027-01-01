import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { McpRevision } from "@uketsugi/contracts";

/** A tool call's result as a client receives it. */
export interface McpCallResult {
  readonly text: string;
  readonly structuredContent: Record<string, unknown> | undefined;
  readonly isError: boolean;
}

export interface McpTool {
  readonly name: string;
  readonly description?: string | undefined;
  readonly inputSchema: unknown;
}

/** A connected MCP client that talks to a real server over HTTP. */
export interface McpTestClient {
  readonly protocol: McpRevision;
  instructions(): string | undefined;
  listTools(): Promise<McpTool[]>;
  /** Calls a tool; `meta` is what the client says beside the call (`_meta`), as a harness that numbers its calls does. */
  callTool(
    name: string,
    args: Record<string, unknown>,
    meta?: Record<string, unknown>,
    /** How long to wait for the reply, in milliseconds. */
    timeout?: number,
    /** Answers to questions the server never asked, as a client that forges them sends: the call carries them as its own. */
    inputResponses?: Record<string, unknown>,
  ): Promise<McpCallResult>;
  listPrompts(): Promise<{ name: string; description?: string | undefined }[]>;
  getPrompt(name: string): Promise<string>;
  close(): Promise<void>;
}

export interface McpConnectOptions {
  /** What the client says of itself in the `User-Agent` header; left out, the SDK's own. */
  readonly userAgent?: string;
  /** The server's `/mcp` URL. */
  readonly url: string;
  /** The bearer token; left out, the client sends none. */
  readonly token?: string;
  /** The revision to speak. The older one opens with the `initialize` handshake. */
  readonly protocol?: McpRevision;
  /** How the client names itself; sessions are inferred from it. */
  readonly client?: { name: string; version: string };
  /**
   * Makes the client one that shows a person a question the server asks and sends back their
   * answer: `answer` is given the question's text and returns what the person pressed. Left out,
   * the client says it cannot show one.
   */
  readonly person?: (question: string) => { action: "accept"; show: string } | { action: "cancel" };
}

function textOf(content: readonly { type: string; text?: string }[]): string {
  return content.map((block) => (block.type === "text" ? (block.text ?? "") : "")).join("\n");
}

/** Connects the MCP SDK's client to a server, as a harness added by URL would. */
export async function connectMcp(options: McpConnectOptions): Promise<McpTestClient> {
  const protocol = options.protocol ?? "2026-07-28";
  const { person } = options;
  const client = new Client(options.client ?? { name: "uketsugi-testkit", version: "0.0.0" }, {
    versionNegotiation: { mode: protocol === "2026-07-28" ? { pin: protocol } : "legacy" },
    ...(person === undefined ? {} : { capabilities: { elicitation: { form: {} } } }),
  });
  if (person !== undefined) {
    client.setRequestHandler("elicitation/create", (request) => {
      const said = person(request.params.message);
      return said.action === "accept"
        ? { action: "accept" as const, content: { show: said.show } }
        : { action: "cancel" as const };
    });
  }
  const headers: Record<string, string> = {
    ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
    ...(options.userAgent === undefined ? {} : { "user-agent": options.userAgent }),
  };
  await client.connect(
    new StreamableHTTPClientTransport(new URL(options.url), { requestInit: { headers } }),
  );
  return {
    protocol,
    instructions: () => client.getInstructions(),
    listTools: async () => (await client.listTools()).tools,
    async callTool(name, args, meta, timeout, inputResponses) {
      const said = meta === undefined ? {} : { _meta: meta };
      const forged = inputResponses === undefined ? {} : { inputResponses };
      const result = await client.callTool(
        { name, arguments: args, ...said, ...forged },
        timeout === undefined ? {} : { timeout },
      );
      const content = Array.isArray(result.content) ? result.content : [];
      return {
        text: textOf(content),
        structuredContent: result.structuredContent as Record<string, unknown> | undefined,
        isError: result.isError === true,
      };
    },
    listPrompts: async () => (await client.listPrompts()).prompts,
    async getPrompt(name) {
      const result = await client.getPrompt({ name });
      return result.messages
        .map((m) => (m.content.type === "text" ? m.content.text : ""))
        .join("\n");
    },
    close: () => client.close(),
  };
}
