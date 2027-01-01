/** What a plugin's folder holds and the digest of it, for the tests that hold a plugin's released versions. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Each file of a folder by its path from there. */
export function filesOf(folder: string, under = ""): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(join(folder, under), { withFileTypes: true })) {
    const path = under === "" ? entry.name : `${under}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(files, filesOf(folder, path));
    else files[path] = readFileSync(join(folder, path), "utf8");
  }
  return files;
}

/** What the folder holds as a digest, the manifest's version not counted. */
export function digestOf(files: Record<string, string>, manifestPath: string): string {
  const manifest = JSON.parse(files[manifestPath] ?? "{}") as Record<string, unknown>;
  delete manifest["version"];
  const content: Record<string, string> = { ...files, [manifestPath]: JSON.stringify(manifest) };
  const hash = createHash("sha256");
  for (const path of Object.keys(content).toSorted()) hash.update(`${path}\0${content[path]}\0`);
  return `sha256:${hash.digest("hex")}`;
}
