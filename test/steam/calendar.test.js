import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchCalendarText } from '../../src/steam/calendar.js'

const fakePage = (html) => async () => ({ ok: true, status: 200, text: async () => html })
const row = (days, name) => `<tr><td>${days}</td><td>${name}</td><td><a href="#">Registration details</a></td></tr>`
const now = new Date('2026-11-27T12:00:00Z')
// Trimmed copy of the real page's formats.
const EVENTS_PAGE = `<div class="documentation_bbcode">Intro.<h2 class="bb_section">Seasonal Sales</h2>Text.<br>
<h2 class="bb_subsection"><strong>Winter Sale 2026</strong> | 17 December, 2026 - 4 January, 2027</h2>
<h2 class="bb_subsection"><strong>Autumn Sale 2027</strong> | TBD</h2>
<h2 class="bb_section">Black Friday 2026</h2>Steam is not hosting it. From November 26th 10AM PT through November 30th 10AM PT, the Discounts &amp; Events page is the hub.
<h2 class="bb_subsection"><strong>2026 Fests</strong></h2><table><tr><th>Event Dates</th><th>Theme</th></tr>
${row('Nov 16<br>Nov 23', 'Auto-Battler RPG Fest')}${row('Dec 28<br>Jan 4', 'Couch &amp; Co-Op Fest')}${row('Soon<br>Later', 'Odd Fest')}</table>
<h2 class="bb_section">Next Fest</h2>Text.<h2 class="bb_subsection"><u>2027</u></h2>
<h2 class="bb_subsection">Next Fest | June 14 - 21, 2027</h2><strong>Registration</strong>: <a href="#">View</a></div>`

test('lists the Steam events that have not ended, by start date', async (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.equal(await fetchCalendarText(fakePage(EVENTS_PAGE), now), [
    '**Black Friday 2026**: Thu, Nov 26 – Mon, Nov 30 (now)',
    '**Winter Sale 2026**: Thu, Dec 17 – Mon, Jan 4',
    '**Couch & Co-Op Fest**: Mon, Dec 28 – Mon, Jan 4',
    '**Next Fest**: Mon, Jun 14 – Mon, Jun 21',
    '**Autumn Sale 2027**: TBD',
  ].join('\n'))
  assert.equal(console.warn.mock.callCount(), 1)
})

test('shows a one-day event as one date', async () => {
  assert.equal(await fetchCalendarText(fakePage('Intro.<h2>One Day Sale | March 3, 2027</h2>'), now), '**One Day Sale**: Wed, Mar 3')
})

test('says nothing is announced when every event has ended', async () => {
  assert.equal(await fetchCalendarText(fakePage('Intro.<h2>Old Sale | June 1 - 5, 2026</h2>'), now), 'Nothing announced.')
})

test('throws when the Steam calendar page has no events', async () => {
  await assert.rejects(fetchCalendarText(fakePage('<h2>Something else</h2>')), /no events/)
  await assert.rejects(fetchCalendarText(async () => ({ ok: false, status: 404 })), /Steam request failed: 404/)
})
