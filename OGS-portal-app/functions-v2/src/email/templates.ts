/**
 * Customer and staff emails, plus the small public pages behind the email
 * buttons. Pure string builders: every value is HTML-escaped here.
 *
 * Branding follows app-v2 tokens: black / white with the orange accent
 * (#FF6B1A) used for fills, never as text on white. Email clients do not
 * render SVG, so the header is a text wordmark.
 */
import { DELIVERY_OUTCOME_LABELS, SCHEDULE_WINDOW_LABELS, type DeliveryOutcome, type ScheduleWindow } from '@ogs/shared'

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

const ACCENT = '#FF6B1A'

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** "2026-12-15" → "Tuesday, December 15, 2026" (business dates are calendar dates). */
export function longDate(date: string | null | undefined): string {
  if (!date) return 'Not set'
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return date
  return dateFmt.format(new Date(Date.UTC(y, m - 1, d)))
}

export function windowLabel(window: string | null | undefined): string {
  return window && window in SCHEDULE_WINDOW_LABELS ? SCHEDULE_WINDOW_LABELS[window as ScheduleWindow] : (window ?? 'Anytime')
}

function shell(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f6f6f6;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f6f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e4e4e4">
<tr><td style="background:#000000;padding:18px 24px;border-bottom:4px solid ${ACCENT}">
<span style="color:#ffffff;font-size:18px;font-weight:800;letter-spacing:0.08em">OHIO GAS SUPPLY</span></td></tr>
<tr><td style="padding:24px">${body}</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e4e4e4;font-size:12px;color:#5c5c5c">Ohio Gas Supply Co. · Questions? Reply to this email.</td></tr>
</table></td></tr></table></body></html>`
}

function detailRows(rows: [string, string][]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-collapse:collapse">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#5c5c5c;font-size:14px;width:110px;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-size:15px;font-weight:600;vertical-align:top">${esc(v).replace(/\n/g, '<br>')}</td></tr>`,
    )
    .join('')}</table>`
}

function itemTable(headers: string[], rows: (string | number)[][]): string {
  if (rows.length === 0) return ''
  const th = headers
    .map((h, i) => `<th style="text-align:${i === 0 ? 'left' : 'right'};font-size:12px;color:#5c5c5c;padding:8px 0;border-bottom:1px solid #e4e4e4">${esc(h)}</th>`)
    .join('')
  const tr = rows
    .map(
      (r) =>
        `<tr>${r.map((c, i) => `<td style="text-align:${i === 0 ? 'left' : 'right'};padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:15px">${esc(c)}</td>`).join('')}</tr>`,
    )
    .join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 16px"><tr>${th}</tr>${tr}</table>`
}

function button(href: string, label: string, primary: boolean): string {
  const style = primary
    ? `background:#000000;color:#ffffff;border:2px solid #000000;box-shadow:inset 0 -3px 0 ${ACCENT}`
    : 'background:#ffffff;color:#000000;border:2px solid #000000'
  return `<a href="${esc(href)}" clicktracking="off" style="display:inline-block;padding:14px 22px;margin:0 8px 8px 0;border-radius:6px;font-weight:700;font-size:16px;text-decoration:none;${style}">${esc(label)}</a>`
}

// ── Delivery confirmation + reminder ────────────────────────────────────────

export interface ConfirmationEmailData {
  reminder: boolean
  customerName: string
  orderNumber: string
  date: string
  window: string | null
  locationLabel: string
  address: string
  items: { description: string; qty: number }[]
  confirmUrl: string
  changeUrl: string
}

export function confirmationEmail(d: ConfirmationEmailData): RenderedEmail {
  const when = `${longDate(d.date)}, ${windowLabel(d.window)}`
  const subject = d.reminder
    ? `Reminder: please confirm your delivery on ${longDate(d.date)} (${d.orderNumber})`
    : `Please confirm your delivery on ${longDate(d.date)} (${d.orderNumber})`
  const intro = d.reminder
    ? `We haven't heard back about this delivery yet. Please confirm it, or let us know if it needs to change.`
    : `Your Ohio Gas Supply delivery is scheduled. Please confirm it, or let us know if it needs to change.`
  const body = `<h1 style="font-size:22px;margin:0 0 8px">${d.reminder ? 'Reminder: confirm your delivery' : 'Confirm your delivery'}</h1>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">Hello ${esc(d.customerName)},</p>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">${esc(intro)}</p>
${detailRows([
  ['Order', d.orderNumber],
  ['When', when],
  ['Where', `${d.locationLabel}\n${d.address}`],
])}
${itemTable(['Item', 'Qty'], d.items.map((i) => [i.description, i.qty]))}
<div style="margin:20px 0 8px">${button(d.confirmUrl, 'Confirm delivery', true)}${button(d.changeUrl, 'Request a change', false)}</div>
<p style="margin:8px 0 0;font-size:13px;color:#5c5c5c">These buttons work once and only for this schedule. If we reschedule, you'll get a new email.</p>`
  const text = [
    `Hello ${d.customerName},`,
    '',
    intro,
    '',
    `Order: ${d.orderNumber}`,
    `When: ${when}`,
    `Where: ${d.locationLabel}, ${d.address}`,
    '',
    ...d.items.map((i) => `- ${i.description} × ${i.qty}`),
    '',
    `Confirm delivery: ${d.confirmUrl}`,
    `Request a change: ${d.changeUrl}`,
  ].join('\n')
  return { subject, html: shell(subject, body), text }
}

// ── Delivery summary ────────────────────────────────────────────────────────

export interface DeliveredEmailData {
  customerName: string
  orderNumber: string
  deliveredOn: string
  outcome: DeliveryOutcome
  locationLabel: string
  address: string
  items: { description: string; ordered: number; delivered: number }[]
  assets: { name: string; delivered: number; returned: number }[]
}

const OUTCOME_INTRO: Record<DeliveryOutcome, string> = {
  delivered: 'Your delivery is complete. Here is a summary for your records.',
  partial: 'We completed part of your delivery. Here is what was delivered; we will be in touch about the rest.',
  unable: 'We were unable to complete your delivery. We will contact you to reschedule.',
  follow_up: 'We made your delivery and will follow up with you on an open item.',
}

export function deliveredEmail(d: DeliveredEmailData): RenderedEmail {
  const subject = `Delivery summary for ${d.orderNumber}: ${DELIVERY_OUTCOME_LABELS[d.outcome]}`
  const body = `<h1 style="font-size:22px;margin:0 0 8px">Delivery summary</h1>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">Hello ${esc(d.customerName)},</p>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">${esc(OUTCOME_INTRO[d.outcome])}</p>
${detailRows([
  ['Order', d.orderNumber],
  ['Date', longDate(d.deliveredOn)],
  ['Where', `${d.locationLabel}\n${d.address}`],
  ['Result', DELIVERY_OUTCOME_LABELS[d.outcome]],
])}
${itemTable(['Item', 'Ordered', 'Delivered'], d.items.map((i) => [i.description, i.ordered, i.delivered]))}
${d.assets.length ? `<h2 style="font-size:16px;margin:16px 0 0">Cylinders and equipment</h2>${itemTable(['Type', 'Dropped off', 'Picked up'], d.assets.map((a) => [a.name, a.delivered, a.returned]))}` : ''}
<p style="margin:8px 0 0;font-size:13px;color:#5c5c5c">If anything here looks wrong, reply to this email and we'll correct it before billing.</p>`
  const text = [
    `Hello ${d.customerName},`,
    '',
    OUTCOME_INTRO[d.outcome],
    '',
    `Order: ${d.orderNumber}`,
    `Date: ${longDate(d.deliveredOn)}`,
    `Where: ${d.locationLabel}, ${d.address}`,
    `Result: ${DELIVERY_OUTCOME_LABELS[d.outcome]}`,
    '',
    ...d.items.map((i) => `- ${i.description}: ordered ${i.ordered}, delivered ${i.delivered}`),
    ...(d.assets.length ? ['', 'Cylinders and equipment:', ...d.assets.map((a) => `- ${a.name}: dropped off ${a.delivered}, picked up ${a.returned}`)] : []),
  ].join('\n')
  return { subject, html: shell(subject, body), text }
}

// ── Staff: change requested ─────────────────────────────────────────────────

export interface ChangeRequestEmailData {
  customerName: string
  orderNumber: string
  date: string | null
  window: string | null
  note: string | null
  orderUrl: string
}

export function changeRequestEmail(d: ChangeRequestEmailData): RenderedEmail {
  const subject = `Change requested: ${d.orderNumber} (${d.customerName})`
  const body = `<h1 style="font-size:22px;margin:0 0 8px">Customer requested a change</h1>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5">${esc(d.customerName)} asked to change their scheduled delivery. Call them, then reschedule or mark it confirmed by phone.</p>
${detailRows([
  ['Order', d.orderNumber],
  ['Scheduled', `${longDate(d.date)}, ${windowLabel(d.window)}`],
  ['Their note', d.note ?? '(none)'],
])}
<div style="margin:16px 0 0">${button(d.orderUrl, 'Open the order', true)}</div>`
  const text = [
    `${d.customerName} requested a change to ${d.orderNumber}.`,
    `Scheduled: ${longDate(d.date)}, ${windowLabel(d.window)}`,
    `Their note: ${d.note ?? '(none)'}`,
    '',
    d.orderUrl,
  ].join('\n')
  return { subject, html: shell(subject, body), text }
}

// ── Public pages behind the email buttons ───────────────────────────────────

export interface LinkPageData {
  title: string
  message: string
  details?: [string, string][]
  /** A form that POSTs back to the same URL (the action is applied only on POST). */
  form?: { token: string; action: 'confirm' | 'change'; submitLabel: string; withNote: boolean }
}

/**
 * The page a customer sees after clicking an email button. GET never changes
 * anything (mail scanners open links); the visible button POSTs the action.
 */
export function linkPage(p: LinkPageData): string {
  const form = p.form
    ? `<form method="post" style="margin:20px 0 0">
<input type="hidden" name="t" value="${esc(p.form.token)}"><input type="hidden" name="a" value="${esc(p.form.action)}">
${p.form.withNote ? `<label for="note" style="display:block;font-weight:600;margin:0 0 6px">What should change? <span style="font-weight:400;color:#5c5c5c">(optional)</span></label><textarea id="note" name="note" maxlength="1000" rows="4" style="width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:10px;border:1px solid #8a8a8a;border-radius:6px;margin:0 0 12px"></textarea>` : ''}
<button type="submit" style="width:100%;min-height:52px;font:inherit;font-size:17px;font-weight:700;color:#fff;background:#000;border:0;border-radius:6px;box-shadow:inset 0 -4px 0 ${ACCENT};cursor:pointer">${esc(p.form.submitLabel)}</button>
</form>`
    : ''
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(p.title)} · Ohio Gas Supply</title></head>
<body style="margin:0;background:#f6f6f6;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0a0a0a">
<header style="background:#000;padding:16px 20px;border-bottom:4px solid ${ACCENT}"><span style="color:#fff;font-weight:800;letter-spacing:0.08em">OHIO GAS SUPPLY</span></header>
<main style="max-width:520px;margin:24px auto;padding:0 16px"><div style="background:#fff;border:1px solid #e4e4e4;border-radius:10px;padding:24px">
<h1 style="font-size:22px;margin:0 0 8px">${esc(p.title)}</h1>
<p style="margin:0;font-size:16px;line-height:1.5">${esc(p.message)}</p>
${p.details ? detailRows(p.details) : ''}${form}
</div></main></body></html>`
}
