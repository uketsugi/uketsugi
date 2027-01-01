/**
 * What the scanner takes out of a text and what a fact keeps, for every kind of secret and
 * contact the scanner knows, by where the text goes. A fact keeps a person's contacts (their
 * phone numbers and e-mail addresses) in its claim, detail and quotes, where `heldBack` keeps
 * them from everyone else until their person shows them; every other place a text goes loses them
 * as it always did, and a secret is taken out of every place.
 */
import { describe, expect, test } from "vitest";
import type { Citation } from "../src/domain.ts";
import { RULES } from "../src/scan/rules.ts";
import { hasContact, scanFields, scanMaterial, scanText } from "../src/scan/scanner.ts";
import { holdsContact, parseCitation } from "../src/facts/citations.ts";
import { scanCitations, scanWords } from "../src/usecases/facts/write.ts";

/** Built at run time so that no secret-shaped literal sits in the repository. */
const GITHUB = `ghp_${"a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"}`;
const STRIPE = `sk_live_${"4eC39HqLyjWDarjtT1zdp7dc"}`;
const SENDGRID = `SG.${"aB3dE6gH9jK2mN5pQ8sT1v"}.${"Zx4cV7bN0mQ3wE6rT9yU2iO5pA8sD1fG4hJ7kL0zXcV"}`;
const AWS = `AKIA${"Q3Z7XK2P2LM4TW6R"}`;
const ANTHROPIC = `sk-ant-api03-${"aB3dE6gH9jK2mN5pQ8sT1vZx4cV7bN0mQ3wE6rT9yU2i"}`;
const OPENAI = `sk-proj-${"aB3dE6gH9jK2mN5pQ8sT1vZx4cV7bN0mQ3wE6rT9yU2i"}`;
const GOOGLE = `AIza${"SyA1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q"}`;
const SLACK = `xoxb-${"1234567890-abcdefghijkl"}`;
const JWT = `eyJ${"hbGciOiJIUzI1NiJ9"}.eyJ${"zdWIiOiIxMjM0NTY3ODkwIn0"}.${"dBjftJeZ4CVPmB92K27uhbUJU1p1r"}`;
const PRIVATE_KEY = `-----BEGIN RSA PRIVATE KEY-----\n${"MIIEowIBAAKCAQEA7vbqajDw4o6gJy06"}\n-----END RSA PRIVATE KEY-----`;

/** One kind, how it is written, and the rule that names it when it is replaced. */
const KINDS: readonly { rule: string; text: string; secret: boolean }[] = [
  { rule: "aws-access-key", text: `deploy key ${AWS}`, secret: true },
  {
    rule: "aws-secret-key",
    text: `aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/${"bPxRfiCYEXAMPLEKEY"}`,
    secret: true,
  },
  { rule: "github-token", text: `token ${GITHUB}`, secret: true },
  { rule: "slack-token", text: `bot ${SLACK}`, secret: true },
  { rule: "stripe-key", text: `billing ${STRIPE}`, secret: true },
  { rule: "openai-key", text: `model ${OPENAI}`, secret: true },
  { rule: "anthropic-key", text: `model ${ANTHROPIC}`, secret: true },
  { rule: "google-api-key", text: `maps ${GOOGLE}`, secret: true },
  { rule: "private-key", text: `the key is ${PRIVATE_KEY}`, secret: true },
  { rule: "jwt", text: `session ${JWT}`, secret: true },
  {
    rule: "url-credentials",
    text: "DSN postgres://app:s3cr3tP4ss@db.internal:5432/prod",
    secret: true,
  },
  { rule: "generic-assignment", text: "password = Tr0ub4dor&3xyz in config.yml", secret: true },
  { rule: "sendgrid-api-token", text: `SENDGRID_API_KEY=${SENDGRID}`, secret: true },
  { rule: "credit-card", text: "Card 4111 1111 1111 1111 was charged", secret: true },
  { rule: "us-ssn", text: "SSN 536-90-4399 is on file", secret: true },
  { rule: "email", text: "Ask alice.smith@corp.io first", secret: false },
  { rule: "phone", text: "Call +1 415 555 2671 at night", secret: false },
];

const replaced = (text: string, rule: string) => text.includes(`[redacted:${rule}]`);
const repository = { kind: "repository" as const, key: "github.com/acme/api" };
const cited = (quote: string): Citation => {
  const [only] = scanCitations([
    parseCitation({ kind: "person", who: "Ann", quote }, repository, 0),
  ]).citations;
  if (only === undefined) throw new Error("a citation was sent");
  return only;
};

describe("what is kept where, for each kind of secret and contact", () => {
  test("the table has a row for every rule the scanner has", () => {
    const named = new Set(KINDS.map((kind) => kind.rule));
    for (const rule of RULES) expect(named.has(rule.id), rule.id).toBe(true);
    expect(RULES.filter((rule) => rule.personal === true).map((rule) => rule.id)).toEqual([
      "email",
      "phone",
    ]);
  });

  describe.each(KINDS)("$rule", ({ rule, text, secret }) => {
    test("in a fact's claim, detail and quote", () => {
      const words = scanWords({ claim: text, detail: text }).fields;
      const quote = cited(text);
      const quoted = quote.kind === "person" ? (quote.quote ?? "") : "";
      for (const kept of [words.claim ?? "", words.detail ?? "", quoted]) {
        expect(replaced(kept, rule)).toBe(secret);
        expect(kept === text).toBe(!secret);
      }
    });

    test("in a fact's question, a citation's other texts, a task, a note and what a model is given", () => {
      expect(replaced(scanWords({ question: text }).fields.question ?? "", rule)).toBe(true);
      expect(replaced(scanFields({ text }).fields.text ?? "", rule)).toBe(true);
      expect(replaced(scanText(text).text, rule)).toBe(true);
      expect(replaced(scanMaterial(JSON.stringify({ facts: [{ n: 1, claim: text }] })), rule)).toBe(
        true,
      );
      const who = scanCitations([parseCitation({ kind: "person", who: text }, repository, 0)]);
      expect(who.replaced.map((one) => one.rule)).toContain(rule);
    });

    test("whether what a fact keeps is a contact", () => {
      const kept = scanWords({ claim: text }).fields.claim ?? "";
      expect(hasContact(kept)).toBe(!secret);
      expect(holdsContact({ claim: kept, citations: [] })).toBe(!secret);
    });
  });

  test("a scan of what a fact keeps changes nothing, and a quote's contact is a contact of the fact", () => {
    const kept = scanWords({ claim: "Call +1 415 555 2671 or joe@corp.io" }).fields.claim ?? "";
    expect(scanText(kept, { keepContacts: true }).text).toBe(kept);
    const quote = cited("ask joe@corp.io");
    expect(holdsContact({ claim: "x", citations: [{ citation: quote, class: "testimony" }] })).toBe(
      true,
    );
  });
});
