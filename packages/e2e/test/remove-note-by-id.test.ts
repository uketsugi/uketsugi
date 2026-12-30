/** "Remove the note" names the session by its whole id: two whose ids end alike are two sessions. */
import { activityReport, createApp, createTokenIdentity, removeNote } from "@uketsugi/core";
import { expect, test } from "vitest";
import { describeUseCases, PROJECT } from "./use-case-world.ts";

describeUseCases("removing the note of a session whose id ends like another's", (w) => {
  test("takes the note of the session named, and leaves the other's", async () => {
    // Every id this host makes ends alike, as two of a list of twenty do now and then.
    const ids = Object.assign(Object.create(w.ids) as typeof w.ids, {
      uuid: () => `${w.ids.uuid().slice(0, -4)}c0de`,
    });
    const ports = { ...w.portsWith(null), ids };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    const said = (n: number) => ({
      client: "use-cases",
      id: `conversation-${n}`,
      project: PROJECT,
    });
    await app.noteSession(w.owner, said(1), "The older session's note");
    w.clock.advance(1_000);
    await app.noteSession(w.owner, said(2), "The newer session's note");

    const { recent } = await activityReport(ports, w.owner, { days: 7 });
    const [newer, older] = recent;
    expect(newer?.session).toBe(older?.session);
    expect(newer?.id).not.toBe(older?.id);
    await removeNote(ports, w.owner, older?.id ?? "");

    const notes = Object.fromEntries(
      (await w.store.sessions.recent(w.owner.orgId, w.owner.principalId, 20)).map((session) => [
        session.id,
        session.note?.text ?? null,
      ]),
    );
    expect(notes[older?.id ?? ""] ?? null).toBeNull();
    expect(notes[newer?.id ?? ""]).toBe("The newer session's note");
  });
});
