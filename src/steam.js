// Games (category1=998) that are free (maxprice=free) because of a discount (specials=1).
const SEARCH_URL =
  'https://store.steampowered.com/search/results/?maxprice=free&specials=1&category1=998&json=1&cc=us&l=english'
// The popups the Steam client shows, which include free weekend announcements.
const MESSAGES_URL =
  'https://api.steampowered.com/IMarketingMessagesService/GetActiveMarketingMessages/v1/?input_json=' +
  encodeURIComponent(JSON.stringify({ country: 'US', anonymous_user: true }))
const FREE_WEEKEND_TYPE = 14 // k_EMarketingMessageFreeWeekend
const APP_ASSOCIATION = 1 // k_EMarketingMessageAppAssociation
const TIMEOUT_MS = 30_000

async function getJson(fetchFn, url) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Steam request failed: ${res.status} ${url}`)
  return res.json()
}

const app = (appId, title) => ({
  title,
  url: `https://store.steampowered.com/app/${appId}/`,
  image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
})

// Returns the games that are 100% off right now.
// Throws when Steam's response doesn't look like we expect.
export async function fetchGiveaways(fetchFn = fetch) {
  const body = await getJson(fetchFn, SEARCH_URL)
  if (!Array.isArray(body?.items)) throw new Error('Steam search has no items list')

  return body.items.flatMap((item) => {
    // The search JSON has no app ID field, but every app's logo lives under /apps/<id>/.
    const appId = typeof item?.logo === 'string' ? item.logo.match(/\/steam\/apps\/(\d+)\//)?.[1] : null
    if (!appId || typeof item.name !== 'string' || !item.name) {
      console.warn(`Skipping unrecognized Steam search item: ${JSON.stringify(item).slice(0, 500)}`)
      return []
    }
    return [{ key: appId, ...app(appId, item.name), endDate: null }]
  })
}

// Free weekend messages seen so far, so each one is logged in full once.
const loggedFreeWeekends = new Set()

// Returns the games that are free to play for a limited time right now.
// Throws when Steam's response doesn't look like we expect.
export async function fetchFreeWeekends(fetchFn = fetch) {
  const body = await getJson(fetchFn, MESSAGES_URL)
  if (!body?.response) throw new Error('Steam marketing messages have no response')
  // Protobuf-JSON leaves out empty lists, so no messages means no key at all.
  const messages = body.response.messages ?? []
  if (!Array.isArray(messages)) throw new Error('Steam marketing messages are not a list')

  const freeWeekends = new Map()
  for (const msg of messages) {
    if (msg?.type !== FREE_WEEKEND_TYPE) continue
    // shortcut: no free weekend message was available to test against, so log them all until the format is confirmed.
    if (!loggedFreeWeekends.has(msg.gid)) {
      console.log(`Steam free weekend message: ${JSON.stringify(msg).slice(0, 2000)}`)
      loggedFreeWeekends.add(msg.gid)
    }

    const appId = msg.associated_id
    if (msg.association_type !== APP_ASSOCIATION || !Number.isInteger(appId) || appId <= 0 ||
        typeof msg.associated_name !== 'string' || !msg.associated_name || !Number.isInteger(msg.end_date)) {
      console.warn(`Skipping unrecognized Steam free weekend message: ${JSON.stringify(msg).slice(0, 500)}`)
      continue
    }
    // Several messages (e.g. per region) may announce the same free weekend.
    const key = `${appId}:${msg.end_date}`
    freeWeekends.set(key, { key, ...app(appId, msg.associated_name), endDate: new Date(msg.end_date * 1000) })
  }
  return [...freeWeekends.values()]
}
