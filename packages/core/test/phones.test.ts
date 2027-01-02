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

describe("a number of eight digits written without spaces", () => {
  test.each([
    "tlf 20123456",
    "Mobile 20123456",
    "Phone: 20123456",
    "Tel.20123456",
    "call 32123456 tonight",
    "Telefon: 91234567",
    "ring 91234567",
    "WhatsApp - 91234567",
    "Fax: 32123456",
    "cell (+) 91234567",
    "Mobil 51234567",
    "tlf. nr. 20123456",
    "Telefon nr: 91234567",
    "phone number 20123456",
    "my phone number is 2012345678",
    "mobile no. 20123456",
    "telefonnummer 20123456",
    "mobilnummer er 20123456",
  ])("is taken beside a word that says telephone: %s", (text) => {
    expect(findPhoneNumbers(text)).toHaveLength(1);
    expect(scanText(text).rules).toEqual(["phone"]);
  });

  test.each([
    "Call me on 20123456",
    "Call me on 07700900123",
    "Call me on 07700 900123",
    "ring mig på 20123456",
    "ring til mig på 20 12 34 56",
    "text her at 91234567",
    "call us on 2012 3456",
    "Ring meg på 91234567",
    "tlf. nr. 20 12 34 56",
    "Telefon nr: 91 23 45 67",
    "phone number 2012 3456",
    "my phone number is 2012 3456",
    "mobile no. 20 12 34 56",
    "telefonnummer 20 12 34 56",
    "mobilnummer er 20 12 34 56",
  ])("a closed few words may stand between: %s", (text) => {
    expect(findPhoneNumbers(text)).toHaveLength(1);
  });

  test("a number of ten digits beside the word (eleven: see the British mobile above) is taken only as far as the library reads it", () => {
    expect(findPhoneNumbers("Phone: 9876543210")).toHaveLength(1);
  });

  // Sixty sentences, written before the change: thirty with a number, thirty with none.
  const PHONES = [
    "tlf 20123456",
    "tlf: 20123456",
    "Tlf.: 20123456",
    "Telefon 20123456",
    "telefon: 91234567",
    "Mobile 20123456",
    "mobil 91234567",
    "Mob: 51234567",
    "Cell 91234567",
    "Phone: 20123456",
    "phone 32123456",
    "Phone - 20123456",
    "Tel: 20123456",
    "Tel 91234567",
    "call 20123456",
    "Call 91234567",
    "Ring 20123456",
    "Fax 32123456",
    "WhatsApp 91234567",
    "whatsapp: 20123456",
    "Kontakt Per, tlf 20123456.",
    "Ring 91234567 i morgen",
    "Hvis noget sker, tlf. 20123456, spørg efter Anne",
    "Mobile 20123456 or mail me",
    "Phone: 91234567; fax: 32123456",
    "Call Per (mobile 20123456) today",
    "tlf.20123456",
    "Singapore office phone 91234567",
  ];
  const OTHERS = [
    "order 20123456 shipped",
    "order id: 20123456",
    "released 20261231",
    "call on 20261231",
    "phone backup dated 20261231",
    "tel 20261231",
    "commit 20123456 fixed it",
    "commit 1a2b3c4d",
    "port 8080 and pid 20123456",
    "pid: 12345678",
    "listening on port 31337",
    "amount 20123456 USD",
    "ticket ABC-20123456",
    "cell 2012345678901",
    "ticket 20123456-1",
    "invoice 20123456 paid",
    "ring buffer 20123456 bytes",
    "call stack depth 2012345",
    "cell 20123456789012",
    "phone 201234567890123",
    "mobile 1234567",
    "tlf 2012345",
    "fax 20123456-20123457",
    "see 20123456abc",
    "v20123456",
    "id_20123456 in call",
    "call ab20123456",
    "the year 20261231 is far off",
    "call me at 20261231",
    "call id 20123456789",
    "mobile build 20261231235",

    "tlf nrx 20123456",
    "phone nox 20123456",
    "ring him on build 20123456",
    "text her order 20123456",
    "text 20123456",
    "call me on order 20123456",
    "phone order no. 20123456",
    "call ticket number 20123456",
    "mobile release 20261231",
    "phone order number is 20123456",
    "tel invoice nr 20123456",
    "fax order 91234567",
    "call ref no 20123456 closed",
    "cell batch number 20123456",
    "ring commit 20123456",
    "phone number 20261231",
  ];
  test("what is a number is seen, what is none is not", () => {
    const missed = PHONES.filter((text) => findPhoneNumbers(text).length === 0);
    const marked = OTHERS.filter((text) => findPhoneNumbers(text).length > 0);
    expect({ missed, marked }).toEqual({ missed: [], marked: [] });
  });
});
