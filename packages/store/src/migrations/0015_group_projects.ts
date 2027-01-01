/**
 * Projects a group owns: `<owner>/<slug>`, made by one of the group's people for the work of the
 * whole group. The row says which group owns it, and its name and one line on the work, which every
 * member reads. The owner part of the key is fixed when the group's first project is made and is
 * never changed or derived again, so a group's projects keep their keys whatever happens to its
 * name. A project with no group is as it was.
 */
import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const GROUP_PROJECTS_0015: Migration = {
  async up(db) {
    await sql`ALTER TABLE projects ADD COLUMN group_id uuid`.execute(db);
    await sql`ALTER TABLE projects ADD COLUMN name text`.execute(db);
    await sql`ALTER TABLE projects ADD COLUMN about text`.execute(db);
    await sql`ALTER TABLE projects
      ADD FOREIGN KEY (org_id, group_id) REFERENCES audiences (org_id, id) DEFERRABLE INITIALLY IMMEDIATE`.execute(
      db,
    );
    await sql`CREATE INDEX projects_by_group ON projects (org_id, group_id)`.execute(db);
  },
};
