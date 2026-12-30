import { readFile } from "node:fs/promises";
import { Command } from "commander";
import { expect, test } from "vitest";
import { keepSettings, readSettings, resolveHome } from "../src/home.ts";
import { serving, servingOf, toldOf } from "../src/program.ts";
import { forgettable, SERVING, SERVING_KEYS, type Serving, type Told } from "../src/settings.ts";
import { tempDir } from "./support.ts";

/** A value of each kind the table can hold, so a setting added to the table needs nothing here. */
const SAMPLE = { text: "7777", names: ["one.example", "two.example"], flag: true } as const;
const everySetting = Object.fromEntries(
  SERVING_KEYS.map((key) => [key, SAMPLE[SERVING[key].kind]]),
) as Serving;

test("every setting in the table is an option of `ukt setup`, carried by what a verb was told, kept, read back and used by a start", async () => {
  const command = serving(new Command());
  expect(command.options.map((option) => option.long)).toEqual(
    SERVING_KEYS.flatMap((key) => {
      const long = SERVING[key].option.split(" ")[0] ?? "";
      return forgettable(key) ? [long, long.replace("--", "--no-")] : [long];
    }),
  );

  expect(toldOf({ ...everySetting, dataDir: "x" } as Serving)).toEqual(everySetting);
  const home = resolveHome(await tempDir(), {});
  expect(await keepSettings(home, everySetting)).toBe(true);
  expect(await readSettings(home)).toMatchObject(everySetting);
  expect(await servingOf(home, {})).toMatchObject(everySetting);
});

test("a setting that can be turned on or filled can be turned back, by its `--no-` option, and the file no longer has it", async () => {
  const told = (...argv: string[]) =>
    toldOf(serving(new Command()).parse(argv, { from: "user" }).opts<Told>());
  const home = resolveHome(await tempDir(), {});

  await keepSettings(home, told("--require-token", "--allowed-host", "box.lan"));
  expect(await readSettings(home)).toMatchObject({ requireToken: true, allowedHost: ["box.lan"] });
  await keepSettings(home, told("--no-require-token", "--no-allowed-host"));

  const kept = await readSettings(home);
  expect(kept.requireToken).toBeUndefined();
  expect(kept.allowedHost).toBeUndefined();
  expect(await readFile(home.settingsFile, "utf8")).not.toContain("requireToken");
  expect(await servingOf(home, {})).toMatchObject({ requireToken: undefined });
});
