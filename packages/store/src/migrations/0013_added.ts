/**
 * Who put a person in a group and when, where the organization's administrator did it after the
 * group was made: the people already in the group read it on the Groups page, since the
 * administrator can add themselves to any group and read what is shared there. Null for a member
 * who was there when the group was made, and for everyone of the group `everyone`, who join it by
 * joining the organization.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const ADDED_0013: Migration = {
  async up(db) {
    await sql`ALTER TABLE audience_members ADD COLUMN added_by uuid, ADD COLUMN added_at timestamptz`.execute(
      db,
    );
  },
};
