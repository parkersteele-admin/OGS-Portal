# OGS Operations Workflow (v1 draft, 2026-12-09)

This is the spec every v2 build prompt follows. The app supports exactly these steps, with one screen per step. Assumptions confirmed by Johna 2026-12-09.

Customers never log in to the staff app. Their only access is the onboarding link flow, which keeps working the same way as in the legacy app (e-sign PSA, W-9, credit app, payment authorization by emailed link). It must be ported to v2 before cutover.

People today: 3 owners (they take orders and make deliveries), plus admins. Linde also makes deliveries; an admin records those.

## 1. Order comes in
- Who: any owner or admin (staff/admin role).
- How: phone, email, or text, entered by staff. A website order form becomes a draft order later.
- Required: customer, location, at least one product line with a quantity, requested date, and fulfilled by (OGS or Linde).
- App: prices come from the customer's price, otherwise the standard rate. The delivery fee is added automatically if the customer has it on. Totals come from the server.
- Status: `draft` → on release → `needs_scheduling`.
- Blocked if: the customer is Prospect, On hold or Inactive. Onboarding and Active customers can be ordered for (default; change if needed).
- Note: `new` is folded into `needs_scheduling`, so a released order always needs a date (confirmed).

## 2. Scheduled
- Who: staff/admin.
- Sets: delivery date and window (Morning / Afternoon / Anytime), and who delivers (an owner, or "Linde").
- App: emails the customer's ordering contact a confirmation with the date, window, location and items, plus Confirm and Request change buttons (one-click link, no login).
- Status: `awaiting_confirmation`.
- Rescheduling creates a new schedule version and a new email. The old link stops working.

## 3. Customer confirms
- Customer clicks Confirm → `scheduled`.
- Customer clicks Request change → the order is flagged and staff are notified (in-app badge + email).
- No response after 24 hours → one reminder email. After the next 24 hours, the order is flagged "No response" for a call.
- Staff can mark "Confirmed by phone" (verbal) → `scheduled`.

## 4. Delivered
- Who: whoever delivered (an owner), or an admin for Linde runs.
- On a phone, records: delivered quantities, cylinders/cages/dollies dropped off and picked up (counts by asset type), notes, optional BOL photo, optional signature.
- Outcome: Delivered, Partial, Unable to deliver, or Needs follow-up.
- App: writes asset movements to the ledger (this drives rent) and emails the customer a delivery summary.
- Status: `delivered_needs_review`. Partial, Unable and Follow-up also set an exception.

## 5. Reviewed
- Who: an owner or admin (not necessarily the person who delivered).
- Checks quantities and cylinder counts, fixes anything with a reason (the original is kept), then marks Ready to Bill.
- Status: `ready_to_bill`.

## 6. Billed monthly (Release 2–3)
- Release 2: the app shows a monthly preview per customer (ready-to-bill orders + rent from the cylinder ledger), which staff copy into a QuickBooks invoice and then enter the invoice number. Status: `billed`.
- Release 3: the app creates the QuickBooks invoice directly, Net 30.

## 7. Paid (Release 3)
- Payment status syncs back from QuickBooks onto each order.

## Before launch
- Opening balances: record what each customer currently holds, per asset type, as `opening_balance` movements.
