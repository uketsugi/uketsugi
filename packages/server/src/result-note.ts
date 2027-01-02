import type { ToolCallResult } from "@uketsugi/core";

/** A tool's answer with one more sentence the server has for the agent: in its structured form under `field`, and at the end of its text after `gap`. */
export function withNote(
  result: ToolCallResult,
  field: string,
  note: string,
  gap: string,
): ToolCallResult {
  return {
    ...result,
    structuredContent: { ...result.structuredContent, [field]: note },
    content: result.content.map((part) => ({ ...part, text: `${part.text}${gap}${note}` })),
  };
}
