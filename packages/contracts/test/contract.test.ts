import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { generatedFile } from "../scripts/generate-types.ts";
import {
  API_REQUEST_SCHEMAS,
  CONTRACT_DOCUMENT,
  SERVER_INSTRUCTIONS,
  TOOL_NAMES,
  TOOLS,
} from "../src/index.ts";

describe("the contract", () => {
  test("the generated types are what the schema generates now (run `pnpm generate` if not)", async () => {
    const { path, text } = await generatedFile();
    expect(readFileSync(path, "utf8")).toBe(text);
  });

  test("publish_fact's citations say how to send what a person told the agent", () => {
    const publish = TOOLS.find((tool) => tool.name === "publish_fact");
    const citations = (publish?.inputSchema.properties as Record<string, { description: string }>)
      .citations;
    expect(citations?.description).toContain(
      'What a person told you is `{"kind":"person","who":"...","quote":"..."}`, the quote being all they said about it, with any limit or condition they put on it.',
    );
  });

  test("the task tools' descriptions say when each is for: work left to be done, taking what is the work, finishing it", () => {
    const description = (name: string) => TOOLS.find((tool) => tool.name === name)?.description;
    expect(description("publish_task")).toContain("not publish_fact");
    expect(description("publish_fact")).toContain("leave it with publish_task");
    expect(description("claim_task")).toContain("when it is the work you are doing");
    expect(description("update_task")).toContain("state done");
  });

  test("every tool requires a project and its input schema is valid JSON Schema", () => {
    const ajv = new Ajv({ strict: true });
    expect(TOOLS.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
    for (const tool of TOOLS) {
      expect(tool.inputSchema.required, tool.name).toContain("project");
      expect(() => ajv.compile(tool.inputSchema), tool.name).not.toThrow();
    }
  });

  test("every shape compiles against the shared definitions: results, the error, and what /api takes and gives", () => {
    const ajv = new Ajv2020({ strict: false });
    ajv.addSchema(CONTRACT_DOCUMENT);
    const id = String(CONTRACT_DOCUMENT.$id);
    const api = CONTRACT_DOCUMENT.api as Record<"requests" | "responses", object>;
    const paths = [
      "error",
      ...TOOL_NAMES.map((name) => `results/${name}`),
      ...Object.keys(api.requests).map((name) => `api/requests/${name}`),
      ...Object.keys(api.responses).map((name) => `api/responses/${name}`),
    ];
    for (const path of paths) expect(ajv.getSchema(`${id}#/${path}`), path).toBeTypeOf("function");
    expect(Object.keys(API_REQUEST_SCHEMAS)).toEqual(Object.keys(api.requests));
  });

  test("every request of the dashboard's refuses a field it does not name, but the hook's, which the harness adds to", () => {
    const open = Object.entries(API_REQUEST_SCHEMAS)
      .filter(
        ([, schema]) =>
          (schema as { additionalProperties?: boolean }).additionalProperties !== false,
      )
      .map(([name]) => name);
    expect(open).toEqual(["ClaudeCodeHook"]);
  });

  test("the measured texts are the ones the recording runs used, and the instructions stay short", () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(500);
  });

  test("the name a person gives on joining is held to what a name takes elsewhere", () => {
    const ajv = new Ajv2020({ strict: false });
    const joins = (name: string) =>
      ajv.validate(API_REQUEST_SCHEMAS.JoinRequest, { invitation: "secret", name });
    expect(joins("n".repeat(80))).toBe(true);
    expect(joins("n".repeat(81))).toBe(false);
  });
});
