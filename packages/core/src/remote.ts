/** The schemes git clones from (git-clone(1), GIT URLS). */
const URL_REMOTE =
  /^(?:https?|ssh|git|git\+ssh|ssh\+git|ftps?):\/\/(?:[^/]*@)?([^/:@]+)(?::\d*)?\/(.*)$/i;
/** `[user@]host:path`, git's scp-like form: the colon comes before any slash. */
const SCP_REMOTE = /^(?:[^/:@]+@)?([^/:@]{2,}):(?!\/\/)\/?([^:]*)$/;
/** A key as the server shows it, `host/path`, whose host has a dot: what an agent passes back. */
const BARE_REMOTE = /^([a-z0-9_-]+(?:\.[a-z0-9-]+)+)\/(.*)$/i;
const SEGMENT = /^[a-z0-9._~-]+$/;
/**
 * Hosts whose repositories are always `owner/name` (GitHub, Bitbucket Cloud, Codeberg and
 * sourcehut's git host name them so in their documentation), so anything deeper in a URL is a
 * page of the repository's in a browser, not part of its name.
 */
const FLAT_HOSTS = new Set(["github.com", "bitbucket.org", "codeberg.org", "git.sr.ht"]);
/** What a forge's page URL puts after the repository (GitLab's `/-/`, `/tree/`, `/pull/`, ...). */
const PAGE_MARKERS = new Set([
  "-",
  "tree",
  "blob",
  "raw",
  "blame",
  "commit",
  "commits",
  "pull",
  "pulls",
  "issues",
  "merge_requests",
  "wiki",
  "releases",
  "tags",
  "src",
]);

/**
 * The key of a remote as git prints it: `host/path`, lower case, with its userinfo, port,
 * trailing slashes and `.git` taken off. It needs a host and at least two path segments, and
 * reads git's own syntax or a bare `host.with.dot/a/b/c` (a key it gave out), so a folder's path
 * or a host with no dot and no scheme is none. Azure DevOps's
 * two forms (`dev.azure.com/org/proj/_git/repo`, `ssh.dev.azure.com:v3/org/proj/repo`) give one
 * key, `dev.azure.com/org/proj/repo`. Null when the text is not such a remote.
 */
export function remoteKey(text: string): string | null {
  const found = URL_REMOTE.exec(text) ?? SCP_REMOTE.exec(text) ?? BARE_REMOTE.exec(text);
  if (found === null) return null;
  const host = (found[1] ?? "").toLowerCase();
  const azure = host === "dev.azure.com" || host === "ssh.dev.azure.com";
  const segments = segmentsOf(found[2] ?? "", azure);
  if (segments === null || !/^[a-z0-9._-]+$/.test(host)) return null;
  const named = FLAT_HOSTS.has(host) ? segments.slice(0, 2) : segments;
  if (named.slice(2).some((part) => PAGE_MARKERS.has(part))) return null;
  return `${azure ? "dev.azure.com" : host}/${named.join("/")}`;
}

/** A path's lower-case segments, Azure's `_git` and `v3` taken out; null unless there are two valid ones. */
function segmentsOf(text: string, azure: boolean): string[] | null {
  const path = text
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
  const segments = path.split("/").filter((part) => !(azure && part === "_git"));
  if (azure && segments[0] === "v3") segments.shift();
  const valid = segments.length >= 2 && segments.every((part) => SEGMENT.test(part));
  return valid && !segments.some((part) => part === "." || part === "..") ? segments : null;
}
