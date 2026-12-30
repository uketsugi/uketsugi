/**
 * What `deploy/macos-check.sh` asks of a server it set up: a fact is stored and found again by its
 * meaning, in words that share none with it. Run with this workspace's sources:
 *
 *   node --conditions=@uketsugi/source packages/cli/test/fact-check.ts <mcp url> <token> [--find]
 *
 * Prints what the server answered, and ends with a failure where the fact was not found. With
 * `--find` the fact is not stored first: it must be there already, which is how a check shows that
 * an upgrade or a rollback kept the store.
 */
import { connectMcp } from "@uketsugi/testkit";

const [url, token, mode] = process.argv.slice(2);
if (url === undefined || token === undefined)
  throw new Error("usage: fact-check.ts <mcp url> <token>");
const project = "github.com/acme/billing-service";

const client = await connectMcp({ url, token });
const published =
  mode === "--find"
    ? undefined
    : await client.callTool("publish_fact", {
        project,
        claim: "Invoice webhooks retry five times with exponential backoff",
        citations: ["src/webhooks/retry.ts:10-42"],
      });
// No word of the question is in the claim: only what the words mean can find it.
const found = await client.callTool("search_facts", {
  project,
  query: "how often is a failed delivery to a customer's endpoint attempted again",
});
await client.close();
console.log(
  JSON.stringify({
    published: published === undefined ? null : published.isError === false,
    found: found.structuredContent,
    text: found.text,
  }),
);
const matched = (found.structuredContent as { matched?: number } | undefined)?.matched ?? 0;
process.exit((published === undefined || published.isError === false) && matched > 0 ? 0 : 1);
