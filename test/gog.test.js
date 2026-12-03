import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchGiveaway } from '../src/gog.js'

const fakeFetch = (responses) => async (url) => {
  const body = responses.find(([match]) => url.includes(match))?.[1]
  return { ok: !!body, status: body ? 200 : 404, json: async () => body, text: async () => body }
}

const LIVE_HOMEPAGE = ['www.gog.com/en', '<div id="giveaway"></div>']

test('returns null without a giveaway section', async () => {
  const fetchFn = fakeFetch([['/pages/2f?', { sections: [{ sectionType: 'PRODUCTS_SECTION', sectionId: 'x' }] }]])
  assert.equal(await fetchGiveaway(fetchFn), null)
})

test('returns the giveaway product', async () => {
  const fetchFn = fakeFetch([
    ['/sections/abc', {
      properties: {
        endDate: '2026-11-05T13:00:00.000Z',
        product: { id: '42', title: 'Some Game', slug: 'some_game', coverHorizontal: 'https://img/x.png' },
      },
    }],
    ['/pages/2f?', { sections: [{ sectionType: 'GIVEAWAY_SECTION', sectionId: 'abc' }] }],
    LIVE_HOMEPAGE,
  ])

  assert.deepEqual(await fetchGiveaway(fetchFn), {
    key: '42:2026-11-05T13:00:00.000Z',
    title: 'Some Game',
    url: 'https://www.gog.com/en/game/some_game',
    image: 'https://img/x.png',
    endDate: new Date('2026-11-05T13:00:00.000Z'),
  })
})

test('throws on HTTP errors', async () => {
  await assert.rejects(fetchGiveaway(fakeFetch([])), /GOG request failed: 404/)
})

const withSection = (properties, homepage = LIVE_HOMEPAGE) => fakeFetch([
  ['/sections/abc', { properties }],
  ['/pages/2f?', { sections: [{ sectionType: 'GIVEAWAY_SECTION', sectionId: 'abc' }] }],
  homepage,
])

test('returns null while the homepage does not show the giveaway yet', async () => {
  const properties = { product: { id: '42', title: 'Some Game', slug: 'some_game' } }
  assert.equal(await fetchGiveaway(withSection(properties, ['www.gog.com/en', '<html></html>'])), null)
})

test('throws when the page has no sections list', async () => {
  await assert.rejects(fetchGiveaway(fakeFetch([['/pages/2f?', {}]])), /no sections list/)
})

test('throws on an unrecognized giveaway section', async () => {
  const product = { id: '42', title: 'Some Game', slug: 'some_game' }
  for (const properties of [
    {},
    { product: { ...product, title: undefined } },
    { product: { ...product, slug: '' } },
    { product: { ...product, id: undefined } },
    { product, endDate: 'not a date' },
  ]) {
    await assert.rejects(fetchGiveaway(withSection(properties)), /Unrecognized GOG giveaway section/)
  }
})

test('normalizes or drops unusable cover images', async () => {
  const giveaway = async (coverHorizontal) =>
    fetchGiveaway(withSection({ product: { id: 1, title: 'T', slug: 's', coverHorizontal } }))
  assert.equal((await giveaway('//img/x.png')).image, 'https://img/x.png')
  assert.equal((await giveaway('/relative.png')).image, null)
  assert.equal((await giveaway(undefined)).image, null)
  assert.equal((await giveaway(undefined)).endDate, null)
})
