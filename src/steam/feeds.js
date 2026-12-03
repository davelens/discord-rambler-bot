// The Steam feeds: finds the free games, free weekends and Steam events that
// run now.
//
// - fetchGiveaways(): read the Steam store search for games, DLC and software
//   that are 100% off.
// - fetchFreeWeekends(): read the popups of the Steam client for free
//   weekends.
// - fetchEvents(): read the same popups for sales and Fests, with the event
//   name from their sale page when they have one. Events that are not on the
//   Steam calendar get the kind 'third-party'.
// - Return each as announcements { key, title, url, image, endDate }, and
//   throw when the response of Steam has an unknown format.
// - Give get() to calendar.js, so all Steam requests use the same timeout.
//
// Any and all links in here are dependent on Steam not changing their
// endpoints. See the README for how each feed works.
import { decodeEntities, fetchCalendar } from './calendar.js'

// Items that are free (maxprice=free) because of a discount (specials=1), per
// store category: games, DLC and software. Games have no kind; subscriptions
// opt in to the other kinds.
const SEARCH_URL =
  'https://store.steampowered.com/search/results/?maxprice=free&specials=1&json=1&cc=us&l=english&category1='
const CATEGORIES = [[998, null], [21, 'dlc'], [994, 'software']]
// The popups the Steam client shows, which include free weekend announcements.
const MESSAGES_URL =
  'https://api.steampowered.com/IMarketingMessagesService/GetActiveMarketingMessages/v1/?input_json=' +
  encodeURIComponent(JSON.stringify({ country: 'US', anonymous_user: true }))
const FREE_WEEKEND_TYPE = 14 // k_EMarketingMessageFreeWeekend
const APP_ASSOCIATION = 1 // k_EMarketingMessageAppAssociation
const TIMEOUT_MS = 30_000

export const get = async (fetchFn, url) => {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })

  if (!res.ok) throw new Error(`Steam request failed: ${res.status} ${url}`)
  return res
}
const getJson = async (fetchFn, url) => (await get(fetchFn, url)).json()

const app = (appId, title) => ({
  title,
  url: `https://store.steampowered.com/app/${appId}/`,
  image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
})

// Returns the games, DLC and software that are 100% off right now.
// Throws when Steam's response doesn't look like we expect.
export const fetchGiveaways = async (fetchFn = fetch) => {
  const giveaways = new Map()

  for (const [category, kind] of CATEGORIES) {
    for (const giveaway of await search(fetchFn, category)) {
      if (!giveaways.has(giveaway.key)) giveaways.set(giveaway.key, { ...giveaway, kind })
    }
  }

  return [...giveaways.values()]
}

const search = async (fetchFn, category) => {
  const body = await getJson(fetchFn, SEARCH_URL + category)

  if (!Array.isArray(body?.items)) throw new Error('Steam search has no items list')

  return body.items.flatMap((item) => {
    // The search JSON has no app ID field, but every app's logo lives under
    // /apps/<id>/.
    const appId = typeof item?.logo === 'string' ? item.logo.match(/\/steam\/apps\/(\d+)\//)?.[1] : null

    if (!appId || typeof item.name !== 'string' || !item.name) {
      console.warn(`Skipping unrecognized Steam search item: ${JSON.stringify(item).slice(0, 500)}`)
      return []
    }
    return [{ key: appId, ...app(appId, item.name), endDate: null }]
  })
}

const fetchMessages = async (fetchFn) => {
  const body = await getJson(fetchFn, MESSAGES_URL)

  if (!body?.response) throw new Error('Steam marketing messages have no response')
  // Protobuf-JSON leaves out empty lists, so no messages means no key at all.
  const messages = body.response.messages ?? []

  if (!Array.isArray(messages)) throw new Error('Steam marketing messages are not a list')
  return messages
}

// Free weekend messages seen so far, so each one is logged in full once.
const loggedFreeWeekends = new Set()

// Returns the games that are free to play for a limited time right now.
// Throws when Steam's response doesn't look like we expect.
export const fetchFreeWeekends = async (fetchFn = fetch) => {
  const freeWeekends = new Map()

  for (const msg of await fetchMessages(fetchFn)) {
    if (msg?.type !== FREE_WEEKEND_TYPE) continue

    // shortcut: no free weekend message was available to test against, so log
    // them all until the format is confirmed.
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

// { title, image } of Steam's own event apps, null for other apps; by app ID.
const eventApps = new Map()

// Steam's own sales and Fests are apps of type 'advertising', with the event's
// artwork as header image.
const eventApp = async (fetchFn, appId) => {
  if (!eventApps.has(appId)) {
    const body = await getJson(fetchFn, `https://store.steampowered.com/api/appdetails?appids=${appId}&cc=us&l=english`)
    const data = body?.[appId]?.success ? body[appId].data : null
    const isEvent = data?.type === 'advertising' && typeof data.name === 'string' && data.name
    eventApps.set(appId, isEvent ? { title: data.name, image: typeof data.header_image === 'string' ? data.header_image : null } : null)
  }

  return eventApps.get(appId)
}

// Event names of sale pages, null for pages without one; by URL.
const saleNames = new Map()

// A /sale/ page has its event, with the real name ("VR Forever Festival
// 2026"), as JSON in an HTML attribute. The app name can be an internal one
// ("VR Forever Advertising App").
const saleName = async (fetchFn, url) => {
  if (!saleNames.has(url)) {
    const html = await (await get(fetchFn, url)).text()
    let name = null

    try {
      name = JSON.parse(decodeEntities(html.match(/data-partnereventstore="([^"]*)"/)[1]))[0].event_name
    } catch {}
    if (typeof name !== 'string' || !name) {
      console.warn(`Steam sale page ${url} has no event name`)
      name = null
    }
    saleNames.set(url, name)
  }

  return saleNames.get(url)
}

const linkUrl = (msg) => {
  try {
    const url = JSON.parse(msg.template_vars_json).linkurl
    return /^https?:\/\/store\.steampowered\.com\//.test(url) ? url : null
  } catch {
    return null
  }
}

// "Dinos vs. Robots Fest" to "dinos vs robots fest".
const normalize = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Returns the sales and Fests that are running right now: Steam's own events,
// and third-party sales events (kind 'third-party').
// shortcut: only seen with Black Friday 2026 and VR Forever; Fests are assumed
// to get a popup too. Compare with /steam-calendar.
// shortcut: an event is official when its app name contains the name of an
// event on the Steam calendar ("Steam Black Friday 2026" has "Black Friday
// 2026"); match on dates when Valve names them differently.
// Throws when Steam's response or the calendar doesn't look like we expect.
export const fetchEvents = async (fetchFn = fetch) => {
  const events = new Map()
  const official = (await fetchCalendar(fetchFn)).map(({ name }) => normalize(name))

  for (const msg of await fetchMessages(fetchFn)) {
    const appId = msg?.associated_id

    // Only messages for one app with an end date can be a Steam event; free
    // weekends have their own feed.
    if (
      msg?.type === FREE_WEEKEND_TYPE ||
        msg?.association_type !== APP_ASSOCIATION ||
        !Number.isInteger(appId) ||
        appId <= 0 ||
        !Number.isInteger(msg.end_date)
    ) continue

    // Next Fest reuses its app, so the end date tells the editions apart.
    const key = `${appId}:${msg.end_date}`

    if (events.has(key)) continue

    let eventInfo

    try {
      eventInfo = await eventApp(fetchFn, appId)
    } catch (err) {
      console.warn(`Looking up Steam app ${appId} failed:`, err.message)
      continue
    }

    if (!eventInfo) continue

    const url = linkUrl(msg) ?? `https://store.steampowered.com/app/${appId}/`
    let title = eventInfo.title

    if (/^https?:\/\/store\.steampowered\.com\/sale\//.test(url)) {
      try {
        title = (await saleName(fetchFn, url)) ?? title
      } catch (err) {
        console.warn(`Reading Steam sale page ${url} failed:`, err.message)
      }
    }

    // Either name can be the one that matches the calendar.
    const names = [eventInfo.title, title].map(normalize)
    const isOfficial = official.some((name) => names.some((n) => ` ${n} `.includes(` ${name} `)))
    events.set(key, { key, ...eventInfo, title, url, endDate: new Date(msg.end_date * 1000), kind: isOfficial ? null : 'third-party' })
  }

  return [...events.values()]
}
