import { describe, expect, it } from 'vitest'
import { changeRequestEmail, confirmationEmail, deliveredEmail, esc, linkPage, longDate } from './templates'

const confirm = {
  reminder: false,
  customerName: 'Acme <Welding> & Co',
  orderNumber: 'OGS-00042',
  date: '2026-12-15',
  window: 'morning',
  locationLabel: 'Main',
  address: '1 Main St, Columbus, OH 43215',
  items: [{ description: 'Argon 300', qty: 2 }],
  confirmUrl: 'https://x.test/r?a=confirm&t=abc',
  changeUrl: 'https://x.test/r?a=change&t=abc',
}

describe('email templates', () => {
  it('escapes HTML in every value', () => {
    expect(esc(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;')
    const html = confirmationEmail(confirm).html
    expect(html).toContain('Acme &lt;Welding&gt; &amp; Co')
    expect(html).not.toContain('<Welding>')
  })

  it('formats business dates as calendar dates (no timezone shift)', () => {
    expect(longDate('2026-12-15')).toBe('Tuesday, December 15, 2026')
    expect(longDate(null)).toBe('Not set')
  })

  it('confirmation: date, window, location, items and both buttons', () => {
    const e = confirmationEmail(confirm)
    expect(e.subject).toBe('Please confirm your delivery on Tuesday, December 15, 2026 (OGS-00042)')
    for (const s of ['OHIO GAS SUPPLY', 'Tuesday, December 15, 2026, Morning', '1 Main St, Columbus, OH 43215', 'Argon 300', 'Confirm delivery', 'Request a change']) {
      expect(e.html).toContain(s)
    }
    expect(e.html).toContain('href="https://x.test/r?a=confirm&amp;t=abc"')
    expect(e.text).toContain('Confirm delivery: https://x.test/r?a=confirm&t=abc')
  })

  it('reminder has its own subject', () => {
    expect(confirmationEmail({ ...confirm, reminder: true }).subject).toMatch(/^Reminder: please confirm/)
  })

  it('delivery summary lists ordered vs delivered and asset counts', () => {
    const e = deliveredEmail({
      customerName: 'Acme',
      orderNumber: 'OGS-00042',
      deliveredOn: '2026-12-15',
      outcome: 'partial',
      locationLabel: 'Main',
      address: '1 Main St',
      items: [{ description: 'Argon 300', ordered: 2, delivered: 1 }],
      assets: [{ name: '300 cu ft cylinder', delivered: 1, returned: 2 }],
    })
    expect(e.subject).toBe('Delivery summary for OGS-00042: Partial')
    expect(e.text).toContain('Argon 300: ordered 2, delivered 1')
    expect(e.text).toContain('300 cu ft cylinder: dropped off 1, picked up 2')
  })

  it('change request (staff) carries the customer note and a link to the order', () => {
    const e = changeRequestEmail({ customerName: 'Acme', orderNumber: 'OGS-1', date: '2026-12-15', window: 'afternoon', note: 'Friday please', orderUrl: 'https://x.test/orders/o1' })
    expect(e.html).toContain('Friday please')
    expect(e.html).toContain('https://x.test/orders/o1')
  })

  it('the public page only changes anything through a POST form', () => {
    const html = linkPage({ title: 'Confirm your delivery', message: 'Tap', form: { token: 'tok"en', action: 'confirm', submitLabel: 'Confirm delivery', withNote: false } })
    expect(html).toContain('<form method="post"')
    expect(html).toContain('value="tok&quot;en"')
    expect(html).not.toContain('<script')
    expect(linkPage({ title: 'This schedule was updated', message: 'x' })).not.toContain('<form')
  })
})
