import { describe, expect, test } from "vitest";
import { findPhoneNumbers } from "../src/scan/phones.ts";
import { scanText } from "../src/scan/scanner.ts";

/** Numbers of ranges set aside for fiction or examples where a country has them, and the usual example shapes where it has not. */
const NUMBERS: readonly [country: string, written: string][] = [
  ["US", "(415) 555-2671"],
  ["US", "415.555.2671"],
  ["US", "415 555 2671"],
  ["CA", "(604) 555-0142"],
  ["GB", "07400 123456"],
  ["GB", "07400 123 456"],
  ["GB", "020 7946 0123"],
  ["GB", "(020) 7946 0123"],
  ["FR", "06 12 34 56 78"],
  ["FR", "06.12.34.56.78"],
  ["FR", "01 23 45 67 89"],
  ["DE", "030 23125 123"],
  ["DE", "0151 23456789"],
  ["DE", "(030) 23125123"],
  ["DE", "0151/12345678"],
  ["DE", "030/23125123"],
  ["JP", "090-1234-5678"],
  ["JP", "03-1234-5678"],
  ["JP", "090 1234 5678"],
  ["ES", "612 34 56 78"],
  ["ES", "91 234 56 78"],
  ["ES", "612 345 678"],
  ["IN", "98765 43210"],
  ["IN", "022 2345 6789"],
  ["IN", "098765 43210"],
  ["BR", "(11) 91234-5678"],
  ["BR", "(11) 2345-6789"],
  ["MX", "55 1234 5678"],
  ["IT", "320 123 4567"],
  ["IT", "06 1234 5678"],
  ["KR", "010-1234-5678"],
  ["CN", "138 0013 8000"],
  ["ID", "0812-3456-7890"],
  ["RU", "8 (912) 345-67-89"],
  ["TR", "0532 123 45 67"],
  ["AU", "0412 345 678"],
];

describe("a phone number written the way people write it in their own country", () => {
  test.each(NUMBERS)("%s: %s is found whole in a sentence", (_country, written) => {
    const text = `Ring me on ${written} after lunch.`;
    const start = text.indexOf(written);
    expect(findPhoneNumbers(text)).toContainEqual({ start, end: start + written.length });
    expect(scanText(text).rules).toContain("phone");
  });

  test("a number written with its country code is found whatever the country", () => {
    for (const written of [
      "+44 7400 123456",
      "+33 6 12 34 56 78",
      "+81 90 1234 5678",
      "+91 98765 43210",
    ]) {
      expect(scanText(`call ${written} now`).rules).toEqual(["phone"]);
    }
  });
});

describe("what is not a phone number", () => {
  test.each([
    ["a date", "released 2026-12-31 and 31.12.2026 and 12/31/2026"],
    ["a time stamp", "at 2026-12-31 09:30:00 and 09:30:00.123456"],
    ["a price", "costs 1,234,567.89 USD or 1.234.567,89 EUR"],
    ["an order number", "order 1234567890 and order 12-345678"],
    ["an ISBN", "ISBN 978-3-16-148410-0 and ISBN 0-306-40615-2"],
    ["a version", "node 20.11.1.2 and 1.2.3-beta.4"],
    ["coordinates", "at 48.8566, 2.3522 and 51.5074 -0.1278"],
    ["an IP address", "from 192.168.100.200 to 10.0.0.1"],
    ["a sum", "1 + 2 + 3 = 6 and 100 - 20 - 30 - 40"],
    ["a table of figures", "| 1234 | 5678 | 9012 |\n| 3456 | 7890 | 1234 |"],
    ["a list of numbers", "pages 693-699, 1720 and 949-950"],
    ["thousands", "1 234 567 890 bytes"],
    ["a date and a serial", "20261231.1234567 and 2026-0001234567"],
    ["a social security number", "SSN 536-90-4399"],
    ["a run of digits", "id 4155552671 and 07400123456"],
    ["code", "const x = [1234, 5678, 9012]; for (i = 0; i < 100; i++)"],
  ])("%s is not taken for one", (_kind, text) => {
    expect(findPhoneNumbers(text)).toEqual([]);
  });
});

describe("the groups of a longer run", () => {
  test("a UUID's groups of digits are not a number", () => {
    const text = "id 01a1f4ce-9237-7422-9051-b14beed4979c and 01a1f4ce-8874-7485-8596-aa15ac453c9b";
    expect(findPhoneNumbers(text)).toEqual([]);
  });
});

describe("a number of eight digits", () => {
  test.each([
    ["Tel: 3212 3456", "DK"],
    ["tlf 91 23 45 67", "NO"],
    ["Phone 9123 4567", "SG"],
    ["mobile: 5123 4567", "HK"],
  ])("is taken beside a word that says telephone: %s (%s)", (text) => {
    expect(findPhoneNumbers(text)).toHaveLength(1);
  });

  test("is not taken without one, where it is a pair of years, a time or an id", () => {
    for (const text of ["in 2026 1231 and 1234 5678", "ref 9123 4567 shipped", "01 23 45 67"]) {
      expect(findPhoneNumbers(text)).toEqual([]);
    }
  });
});

describe("a text of many numbers", () => {
  test("reads the first in every country and the rest as a United States number", () => {
    const lines = Array.from({ length: 2000 }, () => "07400 123456").join("\n");
    const found = findPhoneNumbers(lines);
    expect(found.length).toBeGreaterThan(100);
    expect(found.length).toBeLessThan(2000);
    expect(findPhoneNumbers(`${lines}\n415-555-2671`).at(-1)).toEqual({
      start: lines.length + 1,
      end: lines.length + 13,
    });
  });
});
