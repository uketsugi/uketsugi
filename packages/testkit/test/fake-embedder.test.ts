/** The fake embedder every test stands on keeps the promises the real one is held to. */
import { describeEmbedderConformance } from "../src/conformance/embedder.ts";
import { FakeEmbedder } from "../src/fakes.ts";

describeEmbedderConformance("the fake embedder", () => new FakeEmbedder());
