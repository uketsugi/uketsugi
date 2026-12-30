/**
 * Plan: what the person is on, what they have used of it today, what it costs and when it renews,
 * and the plans they may buy. The card is given, and changed, on the payment provider's own page,
 * which the buttons here open: nothing is bought or changed on this page, and what a person has
 * paid for is what the provider tells the server, never this browser coming back.
 */
import { dollars, type BillingPage } from "@uketsugi/contracts";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useId, useState } from "react";
import { billingQuery, messagesQuery, openPortal, startCheckout, stopPaying } from "../api.ts";
import { ChangeDialog } from "../dialog.tsx";
import { leaveFor } from "../leave.ts";
import { Page, useChange } from "../shell.tsx";
import { Button, Card, count, ErrorPanel, Fold, QueryState, submitOnce, TextBox } from "../ui.tsx";
import { providerDayOf } from "../time.ts";
import { Used } from "./usage.tsx";

type Offer = BillingPage["offers"][number];
type Plan = BillingPage["plans"][number];

const noRefresh = (): Promise<void> => Promise.resolve();

/** What stopping the card's payment changes: the page, and the line every page says. */
const refreshBilling = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: billingQuery.queryKey }),
    client.invalidateQueries({ queryKey: messagesQuery.queryKey }),
  ]);

/** What the plan costs, as the person pays it: what the payment provider charges them, which a replaced price leaves as it was. */
function price({ plan, subscription }: BillingPage): string {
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
function Manage({ subscription, refunds }: { subscription: Subscription; refunds?: string }) {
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
          {subscription.ended == null
            ? "Change the card, the seats or the plan, or cancel, at the payment provider."
            : "Cancel it at the payment provider."}
        </span>
      </p>
      {refunds === undefined || subscription.ended != null ? null : (
        <p className="text-ink-muted">{refunds}</p>
      )}
      {subscription.resume == null ? null : <p>{subscription.resume}</p>}
      {change.isError ? <ErrorPanel error={change.error} /> : null}
    </>
  );
}

/** A second subscription the person pays for or manages besides the one they stand on. */
function Also({ other, refunds }: { other: Subscription; refunds: string }) {
  const whose = other.held_by === "organization" ? "your organization’s" : "your own";
  const heading = other.ended == null ? "Another plan you pay for" : "A plan that has ended";
  return (
    <Card label={heading}>
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">{heading}</h2>
        {other.ended == null ? (
          <p>
            {other.name}, {whose}: {dollars(other.amount_cents)} a month.
          </p>
        ) : (
          <p role="alert">{other.ended}</p>
        )}
        {other.can_manage ? <Manage subscription={other} refunds={refunds} /> : null}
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
  const arranged = plan.next_seats ?? null;
  // What stands empty once a cut that is waiting for the month's end has been made.
  const further = (arranged?.seats ?? plan.seats) - lowest;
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
      {arranged === null ? null : (
        <p role="note">
          The seats go from {plan.seats} to {arranged.seats} on {providerDayOf(arranged.at)}, when
          the month ends. Until then all {plan.seats} are paid for.
        </p>
      )}
      {further > 0 ? (
        <p role="note">
          {count(further, "seat")} {further === 1 ? "stands" : "stand"} empty
          {arranged === null ? ", and " : " beyond that, and "}
          {page.you_pay
            ? `you are paying for ${further === 1 ? "it" : "them"}`
            : `${further === 1 ? "it is" : "they are"} paid for`}
          . To pay for fewer, choose Manage billing and set the seats to {lowest}.
        </p>
      ) : null}
    </div>
  );
}

/** When the plan renews or ends, where it does either. */
function When({ subscription }: { subscription: BillingPage["subscription"] }) {
  if (subscription?.ends_at != null) {
    return (
      <p>This plan ends on {providerDayOf(subscription.ends_at)}. You will not be charged again.</p>
    );
  }
  if (subscription?.renews_at != null && !subscription.payment_failed) {
    return <p>It renews on {providerDayOf(subscription.renews_at)}.</p>;
  }
  return null;
}

/** One team's plan that this person's card pays for: the two short sentences, and the button that stops it, which asks first. */
function Paying({ one }: { one: BillingPage["paying"][number] }) {
  const stop = useChange((csrf) => stopPaying(one.team, csrf), refreshBilling);
  const said = useId();
  return (
    <div className="space-y-2" role="group" aria-labelledby={said}>
      <p id={said} role="note">
        {one.text}
      </p>
      {one.can_stop ? (
        <ChangeDialog
          mutation={stop}
          trigger={<Button />}
          triggerText="Stop my card paying…"
          title={`Stop your card paying for ${one.name}?`}
          keep="Keep paying"
          text="Stop my card paying"
        >
          {one.confirm}
        </ChangeDialog>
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
        <p>{plan.price_cents === 0 ? `You are on ${plan.name}.` : price(page)}</p>
        {subscription?.ended == null ? null : (
          <p role="alert" className="rounded-md border border-warn bg-warn-soft p-3 text-warn-ink">
            {subscription.ended}
          </p>
        )}
        {plan.held_by === "organization" && plan.per_seat && subscription?.can_manage === true ? (
          <Seats page={page} />
        ) : null}
        <When subscription={subscription} />
        {page.notice === null ? null : (
          <p role="alert" className="rounded-md border border-warn bg-warn-soft p-3 text-warn-ink">
            {page.notice}
          </p>
        )}
        {page.card === null ? null : <p role="note">{page.card}</p>}
        {page.paying.map((one) => (
          <Paying key={one.team} one={one} />
        ))}
        {subscription?.can_manage === true ? (
          <Manage subscription={subscription} refunds={page.refunds.short} />
        ) : null}
      </div>
    </Card>
  );
}

/** The plan's price, as the person pays it: nothing is said of a plan that costs nothing, whose name says it. */
const priceOf = (one: Plan): string | null =>
  one.price_cents === 0
    ? null
    : `${dollars(one.price_cents)} a ${one.per_seat ? `seat a month, at least ${String(one.min_seats)} seats` : "month"}`;

/** What buying a plan asks: the seats, what it ends, the short word on refunds and the button. */
function Buy({ offer, refunds }: { offer: Offer; refunds: string }) {
  const [seats, setSeats] = useState(String(offer.min_seats));
  const wanted = Number(seats);
  const enough = Number.isInteger(wanted) && wanted >= offer.min_seats;
  const bought = useChange(
    (csrf) =>
      startCheckout({ plan: offer.plan, ...(offer.per_seat ? { seats: wanted } : {}) }, csrf),
    noRefresh,
  );
  const buy = () => bought.mutate(undefined, { onSuccess: ({ url }) => leaveFor(url) });
  if (offer.why_not !== null) return <p className="text-ink-muted">{offer.why_not}</p>;
  return (
    <form onSubmit={submitOnce(bought.isPending, buy)} className="space-y-2">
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
      {offer.ends === undefined || offer.ends === null ? null : <p role="note">{offer.ends}</p>}
      <p className="text-ink-muted">{refunds}</p>
      <Button type="submit" tone="primary" disabled={bought.isPending || !enough}>
        Buy {offer.name}
      </Button>
      <p className="text-ink-muted">
        You give your card on the payment provider’s own page; this service never sees it.
      </p>
      {bought.isError ? <ErrorPanel error={bought.error} /> : null}
    </form>
  );
}

/** Lines said one under another. */
const Lines = ({ lines }: { lines: readonly string[] }) => (
  <ul className="list-disc space-y-1 pl-5">
    {lines.map((line) => (
      <li key={line}>{line}</li>
    ))}
  </ul>
);

/** One plan, once: its price, what it gives, and the button to buy it where it can be bought. */
function PlanCard({ page, one }: { page: BillingPage; one: Plan }) {
  const offer = page.offers.find((candidate) => candidate.plan === one.id);
  const cost = priceOf(one);
  return (
    <Card label={`${one.name} plan`}>
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">
          {one.name}
          {one.id === page.plan.id ? " (yours)" : ""}
        </h2>
        {cost === null ? null : <p>{cost}</p>}
        <Lines lines={one.limits} />
        {offer === undefined ? null : <Buy offer={offer} refunds={page.refunds.short} />}
      </div>
    </Card>
  );
}

/** What stands behind the plans: what still works when what a person holds is full, the bounds nobody ordinarily meets (folded), and what is given back, said once. */
function Behind({ page }: { page: BillingPage }) {
  const { guards } = page;
  return (
    <Card label="What else to know">
      <div className="space-y-3 p-4">
        <p>{page.limits_note}</p>
        <p>{guards.says}</p>
        <Fold title="The limits behind that, on every plan" panel="space-y-2 pt-3">
          <Lines lines={guards.bounds} />
        </Fold>
        <section aria-label="What is given back" className="space-y-1 border-t border-line pt-3">
          <h2 className="font-semibold">What is given back</h2>
          <p>{page.refunds.whole}</p>
        </section>
      </div>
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
            {page.other_subscription === null ? null : (
              <Also other={page.other_subscription} refunds={page.refunds.short} />
            )}
            <Used usage={{ ...page, held_by: page.plan.held_by }} full={page.full} />
            {page.plans.map((one) => (
              <PlanCard key={one.id} page={page} one={one} />
            ))}
            <Behind page={page} />
          </div>
        )}
      </QueryState>
    </Page>
  );
}
