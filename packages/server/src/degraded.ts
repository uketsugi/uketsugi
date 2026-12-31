import type { AppPorts } from "@uketsugi/core";
import { embeddingState } from "./embedding.ts";

/**
 * What an embedding model's state leaves incomplete: `no_model`, `embedder_unavailable` (it did not
 * load), `embedder_loading`, and `embedder_not_the_stores`: the store's vectors were made by
 * another model (a server of another model took it later), so this server's vector search is off.
 */
export async function degradedBy(ports: Pick<AppPorts, "embedder" | "store">): Promise<string[]> {
  const state = embeddingState(ports.embedder);
  const left = { none: "no_model", failed: "embedder_unavailable", loading: "embedder_loading" };
  if (state !== "loaded") return [left[state]];
  const recorded = await ports.store.jobs.embeddingModel();
  return recorded !== null && recorded !== ports.embedder?.model ? ["embedder_not_the_stores"] : [];
}
