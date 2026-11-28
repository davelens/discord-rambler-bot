import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchCalendar, fetchEvents, fetchFreeWeekends, fetchGiveaways } from '../src/steam.js'

const fakeFetch = (body, status = 200) => async () => ({ ok: status === 200, status, json: async () => body })
const logo = (path) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/${path}/capsule_sm_120.jpg?t=1`

test('returns no giveaways for an empty search', async () => {
  assert.deepEqual(await fetchGiveaways(fakeFetch({ desc: '', items: [] })), [])
})

test('returns free games with their app ID', async () => {
  const items = [{ name: 'Some Game', logo: logo('apps/42/abc123') }]
  assert.deepEqual(await fetchGiveaways(fakeFetch({ items })), [{
    key: '42',
    title: 'Some Game',
    url: 'https://store.steampowered.com/app/42/',
    image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/42/header.jpg',
    endDate: null,
  }])
})

test('skips items that are not apps or have no name', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const items = [
    { name: 'Some Bundle', logo: logo('subs/94174') },
    { name: '', logo: logo('apps/1') },
    { logo: logo('apps/2') },
    null,
    { name: 'Kept', logo: logo('apps/3') },
  ]
  assert.deepEqual((await fetchGiveaways(fakeFetch({ items }))).map((g) => g.key), ['3'])
})

test('throws on HTTP errors', async () => {
  await assert.rejects(fetchGiveaways(fakeFetch(null, 503)), /Steam request failed: 503/)
})

test('throws when the search has no items list', async () => {
  await assert.rejects(fetchGiveaways(fakeFetch({})), /no items list/)
})

const freeWeekend = (fields) => ({
  gid: '1', title: 'Internal name', type: 14, association_type: 1,
  associated_id: 42, associated_name: 'Some Game', start_date: 1795456800, end_date: 1795716000, ...fields,
})

test('returns no free weekends when Steam leaves out the messages list', async () => {
  assert.deepEqual(await fetchFreeWeekends(fakeFetch({ response: {} })), [])
})

test('returns free weekends and ignores other marketing messages', async (t) => {
  t.mock.method(console, 'log', () => {})
  const messages = [freeWeekend(), freeWeekend({ gid: '2' }), freeWeekend({ gid: '3', type: 1, associated_id: 7 })]
  assert.deepEqual(await fetchFreeWeekends(fakeFetch({ response: { messages } })), [{
    key: '42:1795716000',
    title: 'Some Game',
    url: 'https://store.steampowered.com/app/42/',
    image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/42/header.jpg',
    endDate: new Date(1795716000 * 1000),
  }])
})

test('skips free weekends that are not for an app or have no name or end', async (t) => {
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'warn', () => {})
  const messages = [
    freeWeekend({ association_type: 2 }),
    freeWeekend({ associated_id: 0 }),
    freeWeekend({ associated_name: '' }),
    freeWeekend({ end_date: undefined }),
    freeWeekend({ associated_id: 3 }),
  ]
  const result = await fetchFreeWeekends(fakeFetch({ response: { messages } }))
  assert.deepEqual(result.map((g) => g.key), ['3:1795716000'])
})

test('throws on an unexpected marketing messages response', async () => {
  await assert.rejects(fetchFreeWeekends(fakeFetch({})), /no response/)
  await assert.rejects(fetchFreeWeekends(fakeFetch({ response: { messages: {} } })), /not a list/)
  await assert.rejects(fetchFreeWeekends(fakeFetch(null, 500)), /Steam request failed: 500/)
})

const fakePage = (html) => async () => ({ ok: true, status: 200, text: async () => html })
const row = (days, name) => `<tr><td>${days}</td><td>${name}</td><td><a href="#">Registration details</a></td></tr>`
// Trimmed copy of the real page's formats.
const EVENTS_PAGE = `<div class="documentation_bbcode">Intro.<h2 class="bb_section">Seasonal Sales</h2>Text.<br>
<h2 class="bb_subsection"><strong>Winter Sale 2026</strong> | 17 December, 2026 - 4 January, 2027</h2>
<h2 class="bb_subsection"><strong>Autumn Sale 2027</strong> | TBD</h2>
<h2 class="bb_section">Black Friday 2026</h2>Steam is not hosting it. From November 26th 10AM PT through November 30th 10AM PT, the Discounts &amp; Events page is the hub.
<h2 class="bb_subsection"><strong>2026 Fests</strong></h2><table><tr><th>Event Dates</th><th>Theme</th></tr>
${row('Nov 16<br>Nov 23', 'Auto-Battler RPG Fest')}${row('Dec 28<br>Jan 4', 'Couch &amp; Co-Op Fest')}${row('Soon<br>Later', 'Odd Fest')}</table>
<h2 class="bb_section">Next Fest</h2>Text.<h2 class="bb_subsection"><u>2027</u></h2>
<h2 class="bb_subsection">Next Fest | June 14 - 21, 2027</h2><strong>Registration</strong>: <a href="#">View</a></div>`

test('returns the calendar events that have not ended, by start date', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const events = await fetchCalendar(fakePage(EVENTS_PAGE), new Date('2026-11-27T12:00:00Z'))
  const day = (d) => d?.toISOString().slice(0, 10) ?? null
  assert.deepEqual(events.map((e) => [e.name, day(e.start), day(e.end)]), [
    ['Black Friday 2026', '2026-11-26', '2026-11-30'],
    ['Winter Sale 2026', '2026-12-17', '2027-01-04'],
    ['Couch & Co-Op Fest', '2026-12-28', '2027-01-04'],
    ['Next Fest', '2027-06-14', '2027-06-21'],
    ['Autumn Sale 2027', null, null],
  ])
  assert.equal(console.warn.mock.callCount(), 1)
})

test('throws when the Steam calendar page has no events', async () => {
  await assert.rejects(fetchCalendar(fakePage('<h2>Something else</h2>')), /no events/)
  await assert.rejects(fetchCalendar(async () => ({ ok: false, status: 404 })), /Steam request failed: 404/)
})

// Answers the marketing messages URL with `messages`, and appdetails URLs from `apps`.
const fakeSteam = (messages, apps) => async (url) => {
  if (url.includes('GetActiveMarketingMessages')) return { ok: true, status: 200, json: async () => ({ response: { messages } }) }
  const appId = new URL(url).searchParams.get('appids')
  if (!(appId in apps)) return { ok: false, status: 500 }
  return { ok: true, status: 200, json: async () => ({ [appId]: { success: true, data: apps[appId] } }) }
}
const eventMessage = (fields) => ({
  gid: '1', title: 'Internal name', type: 1, association_type: 1, associated_id: 900,
  associated_name: 'Wrong name', start_date: 1795716000, end_date: 1796061600,
  template_vars_json: '{"linkurl": "http://store.steampowered.com/specials/"}', ...fields,
})

test('returns Steam events from popups for advertising apps, with their artwork', async (t) => {
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'warn', () => {})
  const messages = [
    eventMessage(),
    eventMessage({ gid: '2' }), // Same event again.
    eventMessage({ associated_id: 901, template_vars_json: '{"linkurl": "https://evil.example/"}' }),
    eventMessage({ associated_id: 902 }), // A game, not an event.
    eventMessage({ associated_id: 903 }), // Lookup fails.
    eventMessage({ associated_id: 900, type: 14 }), // A free weekend.
    eventMessage({ association_type: 0, associated_id: 0 }),
  ]
  const apps = {
    900: { type: 'advertising', name: 'Steam Black Friday 2026', header_image: 'https://cdn.example/bf.jpg' },
    901: { type: 'advertising', name: 'Next Fest' },
    902: { type: 'game', name: 'Some Game' },
  }
  assert.deepEqual(await fetchEvents(fakeSteam(messages, apps)), [
    {
      key: '900:1796061600', title: 'Steam Black Friday 2026', image: 'https://cdn.example/bf.jpg',
      url: 'http://store.steampowered.com/specials/', endDate: new Date(1796061600 * 1000),
    },
    {
      key: '901:1796061600', title: 'Next Fest', image: null,
      url: 'https://store.steampowered.com/app/901/', endDate: new Date(1796061600 * 1000),
    },
  ])
  assert.equal(console.warn.mock.callCount(), 1)
})
