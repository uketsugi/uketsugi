/**
 * The client's calls about the people a person works with: the organization's groups, leaving and
 * joining a team, a person's name, and what they wrote in a team they have left. The pages import them from here.
 */
import {
  type AdministratorHandover,
  type GroupChanged,
  type GroupList,
  type GroupMember,
  type GroupNamed,
  type JoinLink,
  type JoinLinkRequest,
  type JoinLook,
  type JoinRequest,
  type JoinResult,
  type LeftTeamForget,
  type LeftTeamForgotten,
  type LeftTeams,
  type PersonName,
} from "@uketsugi/contracts";
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { request } from "./request.ts";

/** A change the person asks for, signed with the page's CSRF value; `body` is what it sends, if anything. */
const post = <R>(path: string, csrf: string, body?: object): Promise<R> =>
  request<R>(path, {}, { method: "POST", csrf, ...(body === undefined ? {} : { body }) });

/** Makes a group of the organization's people: its administrator's alone. */
export function makeGroup(group: GroupNamed, csrf: string): Promise<GroupChanged> {
  return post<GroupChanged>("/api/groups", csrf, group);
}

/** Adds a person to a group. */
export function addToGroup(
  group: string,
  member: GroupMember,
  csrf: string,
): Promise<GroupChanged> {
  const path = `/api/groups/${encodeURIComponent(group)}/members`;
  return post<GroupChanged>(path, csrf, member);
}

/** Hands the organization to another of its people, who is its administrator from then on. */
export function handOver(person: string, csrf: string): Promise<GroupList> {
  const body: AdministratorHandover = { person };
  return post<GroupList>("/api/administrator", csrf, body);
}

/** Takes a person out of a group; out of `everyone` is out of the organization. */
export function removeFromGroup(
  group: string,
  person: string,
  csrf: string,
): Promise<GroupChanged> {
  const path = `/api/groups/${encodeURIComponent(group)}/members/${encodeURIComponent(person)}/remove`;
  return post<GroupChanged>(path, csrf);
}

/** Leaves a group of the person's, by themselves. */
export function leaveGroup(group: string, csrf: string): Promise<GroupList> {
  return post<GroupList>(`/api/groups/${encodeURIComponent(group)}/leave`, csrf);
}

/** Leaves the team: the person's own memory goes with them to an organization of their own, and this browser goes on there. */
export function leaveTeam(csrf: string): Promise<void> {
  return post<void>("/api/team/leave", csrf);
}

/** What the person wrote in the teams they have left, by project. */
export const leftTeamsQuery = queryOptions({
  queryKey: ["left-teams"],
  queryFn: () => request<LeftTeams>("/api/left-teams"),
  gcTime: 0,
});

/** Deletes what the person wrote in a project of a team they left: one fact, task or note, or all of it. */
export function forgetInLeftTeam(asked: LeftTeamForget, csrf: string): Promise<LeftTeamForgotten> {
  return post<LeftTeamForgotten>("/api/left-teams/forget", csrf, asked);
}

/** Asks again for what deleting from a left team changes: its page and what Your data counts. */
export function refreshLeftTeams(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: leftTeamsQuery.queryKey }),
    client.invalidateQueries({ queryKey: ["account"] }),
  ]);
}

/** Makes an invitation link to the person's organization, where the server signs people in through a provider. */
export function makeJoinLink(asked: JoinLinkRequest, csrf: string): Promise<JoinLink> {
  return post<JoinLink>("/api/join-links", csrf, asked);
}

/** What the Join page shows of an invitation to the person who opened it: nothing is changed by asking. */
export function lookAtInvitation(asked: JoinRequest, csrf: string): Promise<JoinLook> {
  return post<JoinLook>("/api/team/join/look", csrf, asked);
}

/** Joins the team the invitation is to; this browser goes on there with a new session. */
export function joinTeam(asked: JoinRequest, csrf: string): Promise<JoinResult> {
  return post<JoinResult>("/api/team/join", csrf, asked);
}

/** Gives the person the name their organization knows them by, or changes it. */
export function nameMyself(name: PersonName, csrf: string): Promise<void> {
  return post<void>("/api/name", csrf, name);
}
