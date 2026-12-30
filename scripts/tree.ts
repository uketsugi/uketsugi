/**
 * What the tracked tree must not hold, as faults a test lists (`tree.test.ts` runs it on the real
 * tree, so `pnpm check` fails on any, and on planted trees to show each rule fails):
 *
 * - a document other than the README and the pages of `docs/`, which are for the people who use
 *   uketsugi (a plan, a report or a design note is none), or built output: a release is built into
 *   ignored folders and never committed. A file a harness reads as part of a plugin is code, not a
 *   document.
 * - a page for users that points at a file that is not there: a link to a page or a picture
 *   the tree does not hold, or a path in `handoff/`, which lives beside the repository.
 * - a second statement of a fact that has one source: the version (`packages/cli/package.json`,
 *   which `ukt --version` and the release build read) and a harness's line (`HARNESSES` in the
 *   server's `connect.ts`).
 */
import { HARNESSES } from "../packages/server/src/connect.ts";
import { SERVER_NAME } from "../packages/contracts/src/index.ts";

export interface Tree {
  /** Tracked paths, relative to the repository's root. */
  readonly files: readonly string[];
  readonly read: (path: string) => Buffer;
}

export const VERSION_SOURCE = "packages/cli/package.json";
const GENERATED_FROM_VERSION = "packages/contracts/src/generated.ts";
const PLUGIN_FILES = "packages/server/plugins/";
/** What a person who uses uketsugi reads: the README, and a flat folder of Markdown pages. */
const FOR_USERS = /^(README|docs\/[a-z-]+)\.md$/;
const DOCUMENT = /\.(md|markdown|txt|rst|adoc|docx?|pdf|odt)$/i;
const BUILT =
  /(^|\/)dist\/|\.(tar|tgz|zip|gz|sha256|exe|dll|so|dylib|node|onnx|gguf|safetensors)$/i;
const EXECUTABLE_MAGIC = [
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  Buffer.from("MZ"),
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]),
];
const ORIGIN = "http://127.0.0.1:7410";
const MCP_URL = `${ORIGIN}/mcp`;

const isText = (bytes: Buffer): boolean => !bytes.includes(0);

function placement(tree: Tree): string[] {
  return tree.files.flatMap((path) => {
    const document = DOCUMENT.test(path) && !FOR_USERS.test(path) && !path.startsWith(PLUGIN_FILES);
    if (document)
      return [
        `${path} is a document: only README.md and the pages of docs/ are tracked, the rest lives beside the repository`,
      ];
    const head = tree.read(path).subarray(0, 4);
    if (
      BUILT.test(path) ||
      EXECUTABLE_MAGIC.some((magic) => head.subarray(0, magic.length).equals(magic))
    ) {
      return [
        `${path} is built output: a release is built into ignored folders and never committed`,
      ];
    }
    return [];
  });
}

/** The version appears where the cli's manifest says it, and nowhere else but a test's invented ones. */
function versionFaults(tree: Tree): string[] {
  if (!tree.files.includes(VERSION_SOURCE)) return [];
  const version = (JSON.parse(tree.read(VERSION_SOURCE).toString("utf8")) as { version: string })
    .version;
  const own = new RegExp(`(?<![\\d.])${version.replaceAll(".", "\\.")}(?![\\d]|\\.\\d)`);
  return tree.files.flatMap((path) => {
    if (
      path === VERSION_SOURCE ||
      // Derived from it by `pnpm generate`, which a contracts test holds current.
      path === GENERATED_FROM_VERSION ||
      path === "pnpm-lock.yaml" ||
      /(^|\/)test\/|\.test\.ts$/.test(path)
    )
      return [];
    const bytes = tree.read(path);
    if (!isText(bytes)) return [];
    return bytes
      .toString("utf8")
      .split("\n")
      .filter((line) => own.test(line))
      .map(
        (line) =>
          `${path} states the version (${version}), which ${VERSION_SOURCE} alone does: ${line.trim().slice(0, 80)}`,
      );
  });
}

/** Each harness's add line, wherever a page for users gives it, is the one `HARNESSES` renders. */
function harnessFaults(tree: Tree): string[] {
  return tree.files
    .filter((path) => FOR_USERS.test(path))
    .flatMap((path) => harnessFaultsIn(path, tree.read(path).toString("utf8")));
}

function harnessFaultsIn(path: string, text: string): string[] {
  const render = (line: string) =>
    line.replaceAll("{name}", SERVER_NAME).replaceAll("{url}", MCP_URL);
  return HARNESSES.flatMap((harness) => {
    const whole = render(harness.add);
    // What starts the line before the first slot is the harness's own command; where there is
    // none (a file's entry), what comes before the address is.
    const command = harness.add.slice(0, harness.add.indexOf("{"));
    const prefix = command.length >= 8 ? command : whole.slice(0, whole.indexOf(MCP_URL));
    if (prefix === "") return [];
    const stated = [
      ...text.matchAll(new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")),
    ];
    return stated
      .filter((m) => !text.startsWith(whole, m.index))
      .map(
        () =>
          `${path} gives ${harness.name} a line that is not the one connect.ts renders: ${whole}`,
      );
  });
}

/** A link or picture of a page for users that no tracked file answers, and any mention of `handoff/`. */
function pointingFaults(tree: Tree): string[] {
  const held = new Set(tree.files);
  return tree.files
    .filter((path) => FOR_USERS.test(path))
    .flatMap((path) => {
      const text = tree.read(path).toString("utf8");
      const targets = [...text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)|(?:src|srcset)="([^"]+)"/g)]
        .map((m) => m[1] ?? m[2] ?? "")
        .filter((target) => target !== "" && !/^[a-z]+:/.test(target));
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
      const missing = targets
        .map((target) => new URL(target, `file:///${dir}`).pathname.slice(1))
        .filter(
          (target) => !held.has(target) && !tree.files.some((f) => f.startsWith(`${target}/`)),
        )
        .map((target) => `${path} points at ${target}, which is not in the repository`);
      return text.includes("handoff/")
        ? [...missing, `${path} points into handoff/, which is not in the repository`]
        : missing;
    });
}

export const treeFaults = (tree: Tree): string[] => [
  ...placement(tree),
  ...pointingFaults(tree),
  ...versionFaults(tree),
  ...harnessFaults(tree),
];
