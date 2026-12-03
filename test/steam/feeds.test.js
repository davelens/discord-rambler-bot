import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchEvents, fetchFreeWeekends, fetchGiveaways } from '../../src/steam/feeds.js'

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
    kind: null,
  }])
})

test('marks DLC and software by the category they were found in', async () => {
  const byCategory = {
    998: [{ name: 'Game', logo: logo('apps/1/a') }],
    21: [{ name: 'Costume Pack', logo: logo('apps/2/b') }, { name: 'Game', logo: logo('apps/1/a') }],
    994: [{ name: 'Tool', logo: logo('apps/3/c') }],
  }
  const fetchFn = async (url) => ({
    ok: true, status: 200, json: async () => ({ items: byCategory[new URL(url).searchParams.get('category1')] }),
  })
  const result = (await fetchGiveaways(fetchFn)).map(({ key, kind }) => [key, kind])
  assert.deepEqual(result, [['1', null], ['2', 'dlc'], ['3', 'software']])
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

// Answers the marketing messages URL with `messages`, and appdetails URLs from
// `apps`.
const CALENDAR = 'Intro.<h2>Black Friday 2026</h2>From November 26th through November 30th.<h2>Next Fest | June 14 - 21, 2027</h2>'
const SALE_PAGES = {
  'https://store.steampowered.com/sale/vr': '<div data-partnereventstore="[{&quot;event_name&quot;:&quot;VR Forever Festival 2026&quot;}]"></div>',
  'https://store.steampowered.com/sale/odd': '<div>No event data.</div>',
}
const fakeSteam = (messages, apps) => async (url) => {
  if (url.includes('partner.steamgames.com')) return { ok: true, status: 200, text: async () => CALENDAR }
  if (url in SALE_PAGES) return { ok: true, status: 200, text: async () => SALE_PAGES[url] }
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

test('returns events from popups for advertising apps, with their artwork and sale page name; events not on the calendar are third-party', async (t) => {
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
    eventMessage({ associated_id: 904, template_vars_json: '{"linkurl": "https://store.steampowered.com/sale/vr"}' }),
    eventMessage({ associated_id: 905, template_vars_json: '{"linkurl": "https://store.steampowered.com/sale/odd"}' }),
  ]
  const apps = {
    900: { type: 'advertising', name: 'Steam Black Friday 2026', header_image: 'https://cdn.example/bf.jpg' },
    901: { type: 'advertising', name: 'Steam Next Fest: June 2027 Edition' },
    902: { type: 'game', name: 'Some Game' },
    904: { type: 'advertising', name: 'VR Forever Advertising App' },
    905: { type: 'advertising', name: 'Odd Sale' },
  }
  assert.deepEqual(await fetchEvents(fakeSteam(messages, apps)), [
    {
      key: '900:1796061600', title: 'Steam Black Friday 2026', image: 'https://cdn.example/bf.jpg',
      url: 'http://store.steampowered.com/specials/', endDate: new Date(1796061600 * 1000), kind: null,
    },
    {
      key: '901:1796061600', title: 'Steam Next Fest: June 2027 Edition', image: null,
      url: 'https://store.steampowered.com/app/901/', endDate: new Date(1796061600 * 1000), kind: null,
    },
    {
      key: '904:1796061600', title: 'VR Forever Festival 2026', image: null,
      url: 'https://store.steampowered.com/sale/vr', endDate: new Date(1796061600 * 1000), kind: 'third-party',
    },
    {
      key: '905:1796061600', title: 'Odd Sale', image: null,
      url: 'https://store.steampowered.com/sale/odd', endDate: new Date(1796061600 * 1000), kind: 'third-party',
    },
  ])
  assert.equal(console.warn.mock.callCount(), 2)
})
