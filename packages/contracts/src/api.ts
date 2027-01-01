/**
 * The HTTP side of the contract: every route the server answers outside `/mcp`, and the few
 * constants a client of it needs. The shapes themselves are in `contract.schema.json` under `api`
 * and are generated from it like the tools' (`generated.ts`). JSON fields are spelled as the tools
 * spell theirs (`updated_at`), and every time is ISO 8601 in UTC.
 *
 * | Method | Path                      | Signed in by       | Body in                | Body out               |
 * | ------ | ------------------------- | ------------------ | ---------------------- | ---------------------- |
 * | GET    | `/sign-in?code=…`         | the one-time code  | none                   | 303 to `/`, cookie set |
 * | POST   | `/sign-in`                | the person's key   | `SignInRequest`        | 204, cookie set        |
 * | GET    | `/api/capabilities`       | nobody             | none                   | `CapabilityDescriptor` |
 * | GET    | `/api/session`            | cookie             | none                   | `DashboardSession`     |
 * | DELETE | `/api/session`            | cookie             | none                   | 204                    |
 * | GET    | `/api/connect`            | cookie or token    | none                   | `ConnectInfo`          |
 * | GET    | `/api/facts`              | cookie or token    | `FactListParams`       | `FactPage`             |
 * | GET    | `/api/facts/showable`     | cookie             | `ProjectNamed`         | `ShowableList`         |
 * | POST   | `/api/facts/show`         | cookie             | `FactsShowing`         | `FactsShown`           |
 * | GET    | `/api/facts/:id`          | cookie or token    | none                   | `FactDetail`           |
 * | POST   | `/api/facts/:id/redact`   | cookie             | none                   | `RedactResult`         |
 * | POST   | `/api/facts/:id/correct`  | cookie             | `FactCorrection`       | `FactCorrected`        |
 * | POST   | `/api/facts/:id/confirm`  | cookie             | `FactConfirmation`     | `FactConfirmed`        |
 * | POST   | `/api/facts/:id/show`     | cookie             | `FactShowing`          | `FactShown`            |
 * | POST   | `/api/facts/:id/take-back` | cookie            | none                   | `FactTakenBack`        |
 * | POST   | `/api/facts/:id/wish`     | cookie             | `FactWishing`          | `FactWished`           |
 * | GET    | `/api/wishes`             | cookie or token    | none                   | `WishList`             |
 * | GET    | `/api/tasks`              | cookie or token    | `TaskListParams`       | `TaskPage`             |
 * | GET    | `/api/tasks/:id`          | cookie or token    | none                   | `TaskDetail`           |
 * | POST   | `/api/tasks/:id/close`    | cookie             | none                   | `TaskClosed`           |
 * | GET    | `/api/rulings`            | cookie or token    | none                   | `RulingList`           |
 * | POST   | `/api/rulings/:id/revert` | cookie             | none                   | `RevertResult`         |
 * | GET    | `/api/activity`           | cookie or token    | `ActivityParams`       | `ActivityReport`       |
 * | GET    | `/api/notes`              | cookie or token    | none                   | `NoteList`             |
 * | DELETE | `/api/notes`              | cookie             | none                   | `NotesRemoved`         |
 * | DELETE | `/api/sessions/:id/note`   | cookie             | none                   | `NoteRemoved`          |
 * | GET    | `/api/projects`           | cookie or token    | none                   | `ProjectList`          |
 * | POST   | `/api/projects`           | cookie             | `NewProjectRequest`    | `ApiProject`           |
 * | DELETE | `/api/projects`           | cookie             | `ProjectNamed`         | `ProjectDeleted`       |
 * | GET    | `/api/projects/contents`  | cookie or token    | `ProjectNamed`         | `ProjectContents`      |
 * | POST   | `/api/projects/choice`    | cookie             | `ProjectChoiceRequest` | `ProjectChoice`        |
 * | POST   | `/api/projects/join`      | cookie             | `ProjectJoin`          | `ProjectJoined`        |
 * | GET    | `/api/groups`             | cookie or token    | none                   | `GroupList`            |
 * | POST   | `/api/groups`             | cookie             | `GroupNamed`           | `GroupChanged`         |
 * | POST   | `/api/groups/:name/members` | cookie           | `GroupMember`          | `GroupChanged`         |
 * | POST   | `/api/groups/:name/members/:person/remove` | cookie | none              | `GroupChanged`         |
 * | POST   | `/api/groups/:name/leave` | cookie             | none                   | `GroupList`            |
 * | POST   | `/api/administrator`      | cookie             | `AdministratorHandover` | `GroupList`           |
 * | POST   | `/api/name`               | cookie             | `PersonName`           | 204                    |
 * | POST   | `/api/join-links`         | cookie             | `JoinLinkRequest`      | `JoinLink`             |
 * | POST   | `/api/team/leave`         | cookie             | none                   | 204, new cookie set    |
 * | POST   | `/api/team/join/look`     | cookie             | `JoinRequest`          | `JoinLook`             |
 * | POST   | `/api/team/join`          | cookie             | `JoinRequest`          | `JoinResult`, new cookie set |
 * | GET    | `/api/left-teams`         | cookie             | none                   | `LeftTeams`            |
 * | POST   | `/api/left-teams/forget`  | cookie             | `LeftTeamForget`       | `LeftTeamForgotten`    |
 *   (only on a server whose edition signs people in itself)
 * | GET    | `/api/usage`              | cookie             | none                   | `Usage`                |
 *   (only on a server that limits a day: `features.usage`)
 * | GET    | `/api/billing`            | cookie             | none                   | `BillingPage`          |
 * | POST   | `/api/billing/checkout`   | cookie             | `CheckoutRequest`      | `BillingLink`          |
 * | POST   | `/api/billing/portal`     | cookie             | `PortalRequest`        | `BillingLink`          |
 * | POST   | `/api/billing/stop-paying`| cookie             | `StopPayingRequest`    | 204                    |
 *   (only on an edition that sells plans: `features.billing`)
 * | GET    | `/api/reading`            | cookie             | none                   | `Reading`              |
 * | POST   | `/api/reading`            | cookie             | `ReadingSet`           | `Reading`              |
 *   (only on an edition where each person turns the model's reading off for themselves: `features.reading`)
 * | GET    | `/api/messages`           | cookie or token    | none                   | `MessageList`          |
 * | GET    | `/api/export`             | cookie or token    | `ExportParams`         | `text/markdown`        |
 * | GET    | `/api/export/mine`        | cookie or token    | `ExportMineParams`     | `MyData` or `text/markdown` |
 * | GET    | `/api/account/contents`   | cookie or token    | none                   | `AccountContents`      |
 * | DELETE | `/api/account`            | cookie             | `AccountDeletion`      | `AccountDeleted`       |
 *   (`DELETE` only on an edition that lets a person delete their account)
 * | POST   | `/api/hooks/claude-code`  | cookie or token    | `ClaudeCodeHook`       | `ClaudeCodeHookOutput` |
 * | GET    | `/api/host-proof`         | nobody, loopback   | `HostProofParams`      | `HostProof`            |
 * | POST   | `/api/sign-in-codes`      | host, loopback     | none                   | `SignInCode`           |
 * | GET    | `/api/backup`             | host, loopback     | none                   | `application/gzip`     |
 * | POST   | `/api/model-check`        | host, loopback     | none                   | `ModelCheck`           |
 * | GET    | `/api/people`             | host, loopback     | none                   | `PeopleList`           |
 * | POST   | `/api/people`             | host, loopback     | `InviteRequest`        | `Invitation`           |
 * | POST   | `/api/tokens/:id/revoke`  | host, loopback     | none                   | `TokenRevoked`         |
 * | POST   | `/api/people/:id/remove`  | host, loopback     | none                   | `PersonRemoved`        |
 * | POST   | `/api/token/rotate`       | host, loopback     | none                   | `TokenReplaced`        |
 *
 * Three credentials sign a request in, and none does another's work.
 * - **token**: the agent token a harness sends as a bearer. It calls the tools on `/mcp`, reads
 *   through `/api`, and is what the harness's hooks send: a session's start, its note, its end.
 * - **cookie**: a person's dashboard session. It is opened by what no harness holds: the person's
 *   own dashboard key, typed into the sign-in page (`POST /sign-in`), or on the host a one-time
 *   link (`ukt ui`). What only a person may do takes it and never a token: choosing how a project
 *   is treated, redacting, correcting or confirming a fact, closing a task, removing a session's
 *   note, deleting a project or the account, undoing a merge, making a named project.
 * - **host**: the host's own secret, kept in its data directory and printed by no verb, sent as a
 *   bearer by `ukt` from the loopback address. It is whoever runs the server: `ukt ui` gets a
 *   sign-in link with it, `ukt backup` a snapshot of the whole store while a server runs, and
 *   `ukt people`, `ukt invite` and `ukt revoke` list people, add them and end a credential. No
 *   person's token is accepted for these, the operator's own harness token included.
 *   Before `ukt` sends the secret or a token it asks whatever listens there to prove it is this
 *   host's server (`/api/host-proof`): a record left by a server that died names a port anything
 *   may have taken since.
 *
 * `…Params` travel in the query string. A request that changes something and is signed in by
 * cookie (POST, DELETE) must carry the header `API_CSRF_HEADER` with the `csrf` value that
 * `GET /api/session` returned; a token request needs none. A failure is the tools' one error
 * shape (`ApiError`) with the HTTP status its code maps to in `API_ERROR_STATUS`.
 */
import type { CitationClass, ErrorCode, ToolError } from "./generated.ts";

/**
 * A citation's class as a person reads it, on the dashboard and in the export. The contract's word
 * for a reference anyone could open is `checkable`, which reads as "checked", and nothing checks a
 * citation: the server opens no source. So a person is told what the server knows, that the
 * reference names something to look up. A tool result keeps the contract's word.
 */
export const CITATION_WORD: Readonly<Record<CitationClass, string>> = {
  checkable: "can be looked up",
  testimony: "testimony",
};

/** The header a cookie-signed request that changes something must carry. */
export const API_CSRF_HEADER = "x-uketsugi-csrf";

/**
 * The header a dashboard page sends with every request but the one that asks who is signed in: the
 * session's `id` of the person the page was opened for. It is no secret and proves nothing. A
 * request whose cookie is another person's is refused (409, `details.other_person`) before
 * anything is done or told; one without the header is served as it always was.
 */
export const API_PERSON_HEADER = "x-uketsugi-person";

/** Who a record shared with a group is shared with, said of `everyone`: both editions hold one organization. */
export const EVERYONE_WORDS = "everyone in your organization";

/** The group every person of an organization with several people is a member of. */
export const EVERYONE = "everyone";

/** Who a group is, as a sentence says it: `everyone`, or no group, is every person of the organization. */
export function sharedWithWords(group: string | undefined): string {
  return group === undefined || group === EVERYONE ? EVERYONE_WORDS : `the group ${group}`;
}

/** What a person types to delete their account: the same words for everyone, since not everyone has a name. */
export const DELETE_ACCOUNT_WORDS = "delete my account";

/** The name `ukt` calls the server by when it asks for itself, so that the server does not count its own caller's request as an agent's. */
export const UKT_USER_AGENT = "ukt";

/** The environment variable a harness reads the bearer token from. */
export const TOKEN_ENV = "UKT_TOKEN";

/** The line that puts the token in that variable, typed in a shell on the server's host; `dir` is the data folder's flag where it is not the default (` --data-dir x`). */
export const tokenCommand = (dir = ""): string => `export ${TOKEN_ENV}="$(ukt token${dir})"`;

/** Where the link `ukt ui` prints points: `<base>/sign-in?code=<code>`. */
export const SIGN_IN_PATH = "/sign-in";

/** The MCP protocol revisions `/mcp` answers: the one with a handshake, and the one without. */
export const MCP_REVISIONS = ["2025-11-25", "2026-07-28"] as const;
export type McpRevision = (typeof MCP_REVISIONS)[number];

/** The one error shape, under the name the HTTP side knows it by. */
export type ApiError = ToolError;

/** The HTTP status of each error code. */
export const API_ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  lease_held: 409,
  conflict: 409,
  project_required: 422,
  invalid_input: 422,
  unsupported: 422,
  unavailable: 503,
  internal: 500,
};

/** Whether a response body is the one error shape. A proxy's page or an empty answer is not. */
export function isApiError(body: unknown): body is ApiError {
  if (typeof body !== "object" || body === null || !("error" in body)) return false;
  const error = body.error;
  return typeof error === "object" && error !== null && "what" in error && "next" in error;
}
