import { expect, test } from "vitest";
import { startFakeProvider } from "../src/index.ts";

test("a body that is not JSON is answered with an error at once, and is not kept as a request", async () => {
  const provider = await startFakeProvider();
  try {
    const response = await fetch(`${provider.url}/v1/chat`, { method: "POST", body: "not json" });
    expect(response.status).toBe(400);
    expect(provider.received).toEqual([]);
  } finally {
    await provider.close();
  }
});
