/**
 * Plan: what the person is on, what they have used of it today, what it costs and when it renews,
 * and the plans they may buy. The card is given, and changed, on the payment provider's own page,
 * which the buttons here open: nothing is bought or changed on this page, and what a person has
 * paid for is what the provider tells the server, never this browser coming back.
 */
import type { BillingPage } from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { billingQuery, openPortal, startCheckout } from "../api.ts";
import { leaveFor } from "../leave.ts";
import { Page, useChange } from "../shell.tsx";
import { Button, Card, count, ErrorPanel, QueryState, submitOnce, TextBox } from "../ui.tsx";

type Offer = BillingPage["offers"][number];

/** US cents as dollars, without cents where there are none: $12, $7.20. */
export function dollars(cents: number): string {
  const text = (cents / 100).toFixed(2);
  return `$${text.endsWith(".00") ? text.slice(0, -3) : text}`;
}

const day = (at: string): string =>
  new Date(at).toLocaleDateString(undefined, { dateStyle: "long", timeZone: "UTC" });

const noRefresh = (): Promise<void> => Promise.resolve();

/** What the plan costs, as the person pays it: what the payment provider charges them, which a replaced price leaves as it was. */
function price({ plan, subscription }: BillingPage): string {
  if (plan.price_cents === 0) return "Free";
  if (subscription === null) {
    return plan.per_seat
      ? `${dollars(plan.price_cents)} a seat a month, ${String(plan.seats)} seats`
      : `${dollars(plan.price_cents)} a month`;
  }
  if (!plan.per_seat) return `${dollars(subscription.amount_cents)} a month`;
  const seat = Math.round(subscription.amount_cents / plan.seats);
  return `${dollars(seat)} a seat a month, ${String(plan.seats)} seats: ${dollars(subscription.amount_cents)} a month`;
}

type Subscription = NonNullable<BillingPage["subscription"]>;

/** The button that opens the provider's page for one subscription: the person's own or their organization's. */
function Manage({ subscription }: { subscription: Subscription }) {
  const change = useChange((csrf) => openPortal(csrf, subscription.held_by), noRefresh);
  return (
    <>
      <p>
        <Button
          disabled={change.isPending}
          onClick={() => change.mutate(undefined, { onSuccess: ({ url }) => leaveFor(url) })}
        >
          Manage billing
        </Button>{" "}
        <span className="text-ink-muted">
          Change the card, the seats or the plan, or cancel, at the payment provider.
        </span>
      </p>
      {change.isError ? <ErrorPanel error={change.error} /> : null}
    </>
  );
}

/** A second subscription the person pays for or manages besides the one they stand on. */
function Also({ other }: { other: Subscription }) {
  const whose = other.held_by === "organization" ? "your organization’s" : "your own";
  return (
    <Card label="Another plan you pay for">
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">Another plan you pay for</h2>
        <p>
          {other.name}, {whose}: {dollars(other.amount_cents)} a month.
        </p>
        {other.can_manage ? <Manage subscription={other} /> : null}
      </div>
    </Card>
  );
}

/**
 * What a team's administrator pays for beside who is in the team: the seats against the people,
 * and where seats stand empty, that they do, are billed, and how to lower them.
 */
function Seats({ page }: { page: BillingPage }) {
  const { plan, people } = page;
  const lowest = Math.max(people, plan.min_seats);
  const empty = plan.seats - lowest;
  return (
    <div className="space-y-1">
      <p>
        {people === 1 ? "1 person" : `${people} people`} in your team, {count(plan.seats, "seat")}{" "}
        paid for.
      </p>
      {people > plan.seats ? (
        <p role="note">
          There are more people than seats, so nobody new can join until you add seats. Choose
          Manage billing and set the seats to {people} or more.
        </p>
      ) : null}
      {empty > 0 ? (
        <p role="note">
          {count(empty, "seat")} {empty === 1 ? "stands" : "stand"} empty, and you are paying for{" "}
          {empty === 1 ? "it" : "them"}. To pay for fewer, choose Manage billing and set the seats
          to {lowest}.
        </p>
      ) : null}
    </div>
  );
}

function Standing({ page }: { page: BillingPage }) {
  const { plan, subscription } = page;
  return (
    <Card label="Your plan">
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">
          {plan.name}
          {plan.held_by === "organization" ? " (your organization’s)" : ""}
        </h2>
        <p>{price(page)}</p>
        {plan.held_by === "organization" && plan.per_seat && subscription?.can_manage === true ? (
          <Seats page={page} />
        ) : null}
        {subscription?.ends_at != null ? (
          <p>This plan ends on {day(subscription.ends_at)}. You will not be charged again.</p>
        ) : subscription?.renews_at != null && !subscription.payment_failed ? (
          <p>It renews on {day(subscription.renews_at)}.</p>
        ) : null}
        {page.notice === null ? null : (
          <p role="alert" className="rounded-md border border-warn bg-warn-soft p-3 text-warn-ink">
            {page.notice}
          </p>
        )}
        {subscription?.can_manage === true ? <Manage subscription={subscription} /> : null}
      </div>
    </Card>
  );
}

function Used({ page }: { page: BillingPage }) {
  const { used, limits } = page;
  // On a plan of the organization the day's reads and writes are the whole team's, counted together.
  const team = page.plan.held_by === "organization";
  const rows: [string, number, number, string][] = [
    [
      team ? "Reads today, your whole team" : "Reads today",
      used.reads_today,
      limits.reads,
      "reads",
    ],
    [
      team ? "Writes today, your whole team" : "Writes today",
      used.writes_today,
      limits.writes,
      "writes",
    ],
    ["Facts and tasks you hold", used.stored, limits.stored, "stored"],
  ];
  return (
    <Card label="What you have used">
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">What you have used</h2>
        <dl className="space-y-1">
          {rows.map(([name, spent, of]) => (
            <div key={name} className="flex flex-col sm:flex-row sm:gap-2">
              <dt className="text-ink-muted sm:w-56">{name}</dt>
              <dd className="whitespace-nowrap">
                {spent.toLocaleString("en-US")} of {of.toLocaleString("en-US")}
              </dd>
            </div>
          ))}
        </dl>
        {team ? (
          <p className="text-ink-muted">
            The day’s reads and writes are counted for your whole team together, and name nobody.
            What you hold is yours alone.
          </p>
        ) : null}
        <p className="text-ink-muted">
          The day’s reads and writes start again at {new Date(page.day_resets_at).toUTCString()}.
        </p>
      </div>
    </Card>
  );
}

function Buy({ offer }: { offer: Offer }) {
  const [seats, setSeats] = useState(String(offer.min_seats));
  const wanted = Number(seats);
  const enough = Number.isInteger(wanted) && wanted >= offer.min_seats;
  const bought = useChange(
    (csrf) =>
      startCheckout({ plan: offer.plan, ...(offer.per_seat ? { seats: wanted } : {}) }, csrf),
    noRefresh,
  );
  const buy = () => bought.mutate(undefined, { onSuccess: ({ url }) => leaveFor(url) });
  return (
    <Card label={`Buy ${offer.name}`}>
      <form onSubmit={submitOnce(bought.isPending, buy)} className="space-y-2 p-4">
        <h2 className="font-semibold">{offer.name}</h2>
        <p>
          {dollars(offer.price_cents)} a {offer.per_seat ? "seat a " : ""}month
          {offer.per_seat ? `, at least ${String(offer.min_seats)} seats` : ""}.
        </p>
        {offer.why_not === null ? (
          <>
            {offer.per_seat ? (
              <label className="block space-y-1">
                <span>Seats</span>
                <TextBox
                  width="w-24"
                  inputMode="numeric"
                  value={seats}
                  onText={setSeats}
                  aria-label={`Seats of ${offer.name}`}
                />
              </label>
            ) : null}
            {offer.ends === undefined || offer.ends === null ? null : (
              <p role="note">{offer.ends}</p>
            )}
            <Button type="submit" tone="primary" disabled={bought.isPending || !enough}>
              Buy {offer.name}
            </Button>
            <p className="text-ink-muted">
              You give your card on the payment provider’s own page; this service never sees it.
            </p>
          </>
        ) : (
          <p className="text-ink-muted">{offer.why_not}</p>
        )}
        {bought.isError ? <ErrorPanel error={bought.error} /> : null}
      </form>
    </Card>
  );
}

/** How often the page asks again while a payment it was told of has not reached the server. */
const WAITING_MS = 3000;

/**
 * Where the payment provider sends the browser back to. Coming back says nothing of whether the
 * person paid: the page waits for the provider's word to reach the server and shows what it is.
 */
function Returned({ page, back }: { page: BillingPage; back: "done" | "cancelled" }) {
  if (back === "cancelled") return <p>Nothing was bought and nothing was charged.</p>;
  if (page.subscription !== null) return <p>Thank you. Your plan is below.</p>;
  return (
    <p role="status">
      Thank you. Your payment is being confirmed by the payment provider; this page shows your plan
      as soon as it is.
    </p>
  );
}

export function PlanPage() {
  const back = useSearch({ from: "/plan" }).checkout;
  const billing = useQuery({
    ...billingQuery,
    refetchInterval: (query) =>
      back === "done" && query.state.data?.subscription === null ? WAITING_MS : false,
  });
  return (
    <Page
      title="Plan"
      lead="What you are on, what you have used of it today, what it costs and when it renews."
    >
      <QueryState query={billing} what="your plan">
        {(page) => (
          <div className="space-y-4">
            {back === undefined ? null : <Returned page={page} back={back} />}
            <Standing page={page} />
            {page.other_subscription === null ? null : <Also other={page.other_subscription} />}
            <Used page={page} />
            {page.offers.map((offer) => (
              <Buy key={offer.plan} offer={offer} />
            ))}
          </div>
        )}
      </QueryState>
    </Page>
  );
}
