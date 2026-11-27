// Games (category1=998) that are free (maxprice=free) because of a discount (specials=1).
const SEARCH_URL =
  'https://store.steampowered.com/search/results/?maxprice=free&specials=1&category1=998&json=1&cc=us&l=english'
const TIMEOUT_MS = 30_000

// Returns the games that are 100% off right now.
// Throws when Steam's response doesn't look like we expect.
export async function fetchGiveaways(fetchFn = fetch) {
  const res = await fetchFn(SEARCH_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Steam request failed: ${res.status} ${SEARCH_URL}`)
  const body = await res.json()
  if (!Array.isArray(body?.items)) throw new Error('Steam search has no items list')

  return body.items.flatMap((item) => {
    // The search JSON has no app ID field, but every app's logo lives under /apps/<id>/.
    const appId = typeof item?.logo === 'string' ? item.logo.match(/\/steam\/apps\/(\d+)\//)?.[1] : null
    if (!appId || typeof item.name !== 'string' || !item.name) {
      console.warn(`Skipping unrecognized Steam search item: ${JSON.stringify(item).slice(0, 500)}`)
      return []
    }
    return [{
      key: appId,
      title: item.name,
      url: `https://store.steampowered.com/app/${appId}/`,
      image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
      endDate: null,
    }]
  })
}
