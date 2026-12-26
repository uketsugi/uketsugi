import { joinTeam, principalSeed, type Caller, type CorePorts } from "@uketsugi/core";

/**
 * A person of a provider's, new to the service, joins the team an invitation is to: they sign in,
 * which makes an organization of their own, and press the link, as a browser does.
 */
export async function joinedBy(
  ports: CorePorts,
  secret: string,
  person: { readonly displayName: string; readonly subject: string },
): Promise<Caller> {
  const alone = await ports.store.directory.ensurePrincipal(
    principalSeed(ports.ids, { displayName: person.displayName, subject: () => person.subject }),
  );
  return (await joinTeam(ports, alone, { invitation: secret, name: person.displayName })).caller;
}
