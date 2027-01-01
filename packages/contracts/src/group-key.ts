/**
 * The key of a group's project, `<owner>/<slug>`, in one place for the form that shows it before
 * the project is made and the server that makes it, so that what a person is shown is what an
 * agent is told to name.
 */

/** The longest owner part. */
const OWNER_LENGTH = 40;

/**
 * The owner part a text makes: lower-cased to letters, digits and hyphens (what a key may hold),
 * accents taken off, cut to `OWNER_LENGTH`. Null when it has no letter or digit of the Latin
 * alphabet in it, which a person then names themselves.
 */
export function ownerForm(text: string): string | null {
  const form = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, OWNER_LENGTH)
    .replace(/^-+|-+$/g, "");
  return form === "" ? null : form;
}

/** The key of a project made for a group whose owner part is `owner`, as given or as made; null while there is no owner part. */
export function groupKey(owner: string | null, slug: string): string | null {
  const part = owner === null ? null : ownerForm(owner);
  return part === null ? null : `${part}/${slug.trim()}`;
}
