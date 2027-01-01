import { describe, expect, test } from "vitest";
import { holdsContact } from "../src/facts/citations.ts";
import { hasContact, scanText } from "../src/scan/scanner.ts";
import type { Citation } from "@uketsugi/contracts";

const cite = (citation: Record<string, unknown>) => ({
  claim: "The image is served by the CDN",
  detail: null,
  citations: [{ citation: citation as unknown as Citation, class: "checkable" as const }] as never,
});

describe("an address at a domain that is also a file's ending is an address", () => {
  test.each([
    "jane@startup.sh",
    "ana@firma.md",
    "kim@lab.rs",
    "joe@shop.cc",
    "z@q.zip",
    "Ann@Corp.SH",
    "a@b.py",
    "me@3m.sh",
    "x@a1.2b.map",
    "pat@1password.com",
  ])("%s is held back and redacted wherever the scanner redacts", (address) => {
    expect(hasContact(`write to ${address}`)).toBe(true);
    expect(scanText(`write to ${address}`).rules).toContain("email");
    expect(scanText(`write to ${address}`).text).not.toContain(address);
  });

  test("it is an address in a URL, and in a path or a repository only through mailto and tel", () => {
    const url = { kind: "web", url: "https://x.io/c?e=ana@firma.md" };
    const path = { kind: "file", repo: "github.com/acme/web", path: "docs/ana@firma.md" };
    expect(holdsContact(cite(url))).toBe(true);
    expect(holdsContact(cite(path))).toBe(false);
  });
});

describe("what a front-end team writes is not somebody's address or number", () => {
  test.each([
    "assets/logo@2x.png",
    "src/icon@3x.png",
    "pkg@next.js",
    "foo@1.2.3",
    "app@1.2.3.js.map",
    "lib@2.0.zip",
    "styles@2x.css",
    "release 2026-01-15",
  ])("the scanner reads %j as none", (text) => {
    expect(hasContact(text)).toBe(false);
    expect(scanText(`see ${text}`).text).toBe(`see ${text}`);
  });

  test.each([
    ["a file's path", { kind: "file", repo: "github.com/acme/web", path: "public/logo@2x.png" }],
    [
      "a file's path with a scoped version",
      { kind: "file", repo: "github.com/acme/web", path: "node_modules/pkg@next.js" },
    ],
    ["a repository", { kind: "file", repo: "github.com/acme/web@next", path: "src/a.ts" }],
    [
      "a path that looks like an address",
      { kind: "file", repo: "github.com/acme/web", path: "docs/joe@corp.io-notes.md" },
    ],
    [
      "a path with a number",
      { kind: "file", repo: "github.com/acme/web", path: "data/415-555-2671.csv" },
    ],
    ["a URL to an image", { kind: "web", url: "https://cdn.acme.dev/img/logo@2x.png" }],
    ["a URL with a number in its query", { kind: "web", url: "https://x.com/a?id=415-555-2671" }],
  ])("a citation of %s holds none", (_, citation) => {
    expect(holdsContact(cite(citation))).toBe(false);
  });

  test.each([
    ["a mailto link", { kind: "web", url: "mailto:joe@corp.io" }],
    ["a tel link", { kind: "web", url: "tel:+14155552671" }],
    [
      "a tel link in a path",
      { kind: "file", repo: "github.com/acme/web", path: "tel:415-555-2671" },
    ],
    ["an address in a URL", { kind: "web", url: "https://crm.corp.io/find?email=joe@corp.io" }],
    [
      "an encoded address in a URL",
      { kind: "web", url: "https://crm.corp.io/find?email=joe%40corp.io" },
    ],
    [
      "a number with its plus in a URL",
      { kind: "web", url: "https://crm.corp.io/find?tel=%2B14155552671" },
    ],
    ["a quote", { kind: "person", who: "Ann", quote: "call me on 415-555-2671" }],
  ])("a citation of %s holds one", (_, citation) => {
    expect(holdsContact(cite(citation))).toBe(true);
  });
});
