import { API_CSRF_HEADER, type BillingPage } from "@uketsugi/contracts";
import { http, HttpResponse } from "msw";
import { capabilities } from "./fixtures.ts";

export const selling = {
  ...capabilities,
  edition: "hosted",
  features: { ...capabilities.features, billing: true },
};

export const OFFERS: BillingPage["offers"] = [
  {
    plan: "personal",
    name: "Personal",
    price_cents: 1200,
    per_seat: false,
    min_seats: 1,
    why_not: null,
  },
  { plan: "team", name: "Team", price_cents: 2000, per_seat: true, min_seats: 2, why_not: null },
];

export const FREE: BillingPage = {
  plan: {
    id: "free",
    name: "Free",
    price_cents: 0,
    per_seat: false,
    seats: 1,
    min_seats: 1,
    held_by: "person",
  },
  people: 1,
  limits: { per_minute: 60, reads: 300, writes: 50, stored: 500 },
  used: { this_minute: 0, reads_today: 120, writes_today: 7, stored: 31 },
  day_resets_at: "2026-03-03T00:00:00.000Z",
  subscription: null,
  other_subscription: null,
  card: null,
  you_pay: true,
  paying: [],
  hand_over: null,
  leaving: [],
  notice: null,
  plans: [
    {
      id: "free",
      name: "Free",
      price_cents: 0,
      per_seat: false,
      min_seats: 1,
      limits: ["60 calls a minute", "300 reads a day"],
    },
    {
      id: "personal",
      name: "Personal",
      price_cents: 1200,
      per_seat: false,
      min_seats: 1,
      limits: ["300 calls a minute", "2,000 reads a day"],
    },
    {
      id: "team",
      name: "Team",
      price_cents: 2000,
      per_seat: true,
      min_seats: 2,
      limits: ["300 calls a minute", "3,000 reads a day for each seat, pooled over the team"],
    },
  ],
  limits_note: "Searching, reading, exporting and deleting still work when what you hold is full.",
  guards: {
    says: "Some limits hold on every plan; a refusal names the one it met.",
    bounds: ["At most 100 invitations made and not yet used"],
  },
  refunds: {
    short: "A month that has begun is not refunded.",
    whole: "Nothing is given back for a month that has begun, whatever the cause.",
  },
  offers: OFFERS,
};

export const TEAM: BillingPage = {
  ...FREE,
  plan: {
    id: "team",
    name: "Team",
    price_cents: 2000,
    per_seat: true,
    seats: 3,
    min_seats: 2,
    held_by: "organization",
  },
  people: 3,
  limits: { per_minute: 120, reads: 9000, writes: 1500, stored: 10000 },
  subscription: {
    name: "Team",
    held_by: "organization",
    amount_cents: 6000,
    renews_at: "2026-04-01T00:00:00.000Z",
    ends_at: null,
    payment_failed: false,
    can_manage: true,
  },
  offers: [],
};

export type Sent = { path: string; body: unknown; csrf: string | null };

export function provider(sent: Sent[]) {
  const link = (path: string, url: string) =>
    http.post(`*${path}`, async ({ request }) => {
      sent.push({ path, body: await request.json(), csrf: request.headers.get(API_CSRF_HEADER) });
      return HttpResponse.json({ url });
    });
  return [
    link("/api/billing/checkout", "https://pay.example/session"),
    link("/api/billing/portal", "https://pay.example/portal"),
  ];
}
