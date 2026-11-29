// Any and all links in here are dependent on Steam not changing their endpoints.

// Games (category1=998) that are free (maxprice=free) because of a discount (specials=1).
const SEARCH_URL =
  'https://store.steampowered.com/search/results/?maxprice=free&specials=1&category1=998&json=1&cc=us&l=english'
// The popups the Steam client shows, which include free weekend announcements.
const MESSAGES_URL =
  'https://api.steampowered.com/IMarketingMessagesService/GetActiveMarketingMessages/v1/?input_json=' +
  encodeURIComponent(JSON.stringify({ country: 'US', anonymous_user: true }))
const FREE_WEEKEND_TYPE = 14 // k_EMarketingMessageFreeWeekend
const APP_ASSOCIATION = 1 // k_EMarketingMessageAppAssociation
// Valve's list of upcoming sales, Fests and Next Fests. It is meant for developers, but public.
export const CALENDAR_URL = 'https://partner.steamgames.com/doc/marketing/upcoming_events'
const TIMEOUT_MS = 30_000

async function get(fetchFn, url) {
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

async function fetchMessages(fetchFn) {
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
export async function fetchFreeWeekends(fetchFn = fetch) {
  const freeWeekends = new Map()
  for (const msg of await fetchMessages(fetchFn)) {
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

// { title, image } of Steam's own event apps, null for other apps; by app ID.
const eventApps = new Map()

// Steam's own sales and Fests are apps of type 'advertising', with the event's artwork as header image.
async function eventApp(fetchFn, appId) {
  if (!eventApps.has(appId)) {
    const body = await getJson(fetchFn, `https://store.steampowered.com/api/appdetails?appids=${appId}&cc=us&l=english`)
    const data = body?.[appId]?.success ? body[appId].data : null
    const isEvent = data?.type === 'advertising' && typeof data.name === 'string' && data.name
    eventApps.set(appId, isEvent ? { title: data.name, image: typeof data.header_image === 'string' ? data.header_image : null } : null)
  }
  return eventApps.get(appId)
}

function linkUrl(msg) {
  try {
    const url = JSON.parse(msg.template_vars_json).linkurl
    return /^https?:\/\/store\.steampowered\.com\//.test(url) ? url : null
  } catch {
    return null
  }
}

// Returns Steam's own events (sales, Fests, Next Fest) that are running right now.
// shortcut: only seen with Black Friday 2026; Fests are assumed to get a popup too. Compare with /steam-calendar.
// Throws when Steam's response doesn't look like we expect.
export async function fetchEvents(fetchFn = fetch) {
  const events = new Map()
  for (const msg of await fetchMessages(fetchFn)) {
    const appId = msg?.associated_id
    if (msg?.type === FREE_WEEKEND_TYPE || msg?.association_type !== APP_ASSOCIATION || !Number.isInteger(appId) ||
        appId <= 0 || !Number.isInteger(msg.end_date)) continue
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
    events.set(key, { key, ...eventInfo, url, endDate: new Date(msg.end_date * 1000) })
  }
  return [...events.values()]
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const ENTITIES = { amp: '&', quot: '"', '#39': "'", nbsp: ' ', lt: '<', gt: '>' }
const stripTags = (html) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&(\w+|#\d+);/g, (m, e) => ENTITIES[e] ?? m).replace(/\s+/g, ' ').trim()

// "17 December, 2026", "November 26th 10AM PT" or "21, 2027" to its parts; missing parts are undefined.
function parseDay(text) {
  const month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, 'i').test(text))
  return {
    month: month < 0 ? undefined : month,
    day: Number(text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/)?.[1]) || undefined,
    year: Number(text.match(/\b(\d{4})\b/)?.[1]) || undefined,
  }
}

// "February 22 - March 1, 2027", "June 14 - 21, 2027" or "Dec 28 - Jan 4" (in `defaultYear`) to UTC dates.
function parseRange(text, defaultYear) {
  const [a, b = a] = text.split(/\s+(?:-|–|through)\s+/i)
  const start = parseDay(a)
  const end = parseDay(b)
  end.month ??= start.month
  start.year ??= end.year ?? defaultYear
  if (start.month === undefined || !start.day || !end.day || !start.year) return null

  const date = ({ year, month, day }) => new Date(Date.UTC(year, month, day))
  const range = { start: date(start), end: date({ ...end, year: end.year ?? start.year }) }
  if (range.end >= range.start) return range
  // A range over New Year where only one side has a year.
  if (!end.year) range.end.setUTCFullYear(start.year + 1)
  else if (!a.match(/\d{4}/)) range.start.setUTCFullYear(end.year - 1)
  else return null
  return range
}

// Returns the announced events that have not ended yet, by start date; events without dates (TBD) come last.
// Throws when the page doesn't look like we expect.
export async function fetchCalendar(fetchFn = fetch, now = new Date()) {
  const html = await (await get(fetchFn, CALENDAR_URL)).text()
  const events = []
  const add = (name, dates, year) => {
    if (/^TBD$/i.test(dates)) return events.push({ name, start: null, end: null })
    const range = parseRange(dates, year)
    if (range) events.push({ name, ...range })
    else console.warn(`Skipping Steam event with unrecognized dates: ${name} | ${dates}`)
  }

  // Each <h2> starts a section: "Winter Sale 2026 | <dates>", "Black Friday 2026" or "2027 Fests" (a table).
  for (const section of html.split(/(?=<h2[\s>])/).slice(1)) {
    const heading = stripTags(section.match(/<h2[^>]*>(.*?)<\/h2>/s)?.[1] ?? '')
    const body = section.replace(/<h2[^>]*>.*?<\/h2>/s, '')
    const year = Number(heading.match(/\b(\d{4})\b/)?.[1]) || undefined
    const [name, dates] = heading.split(/\s*\|\s*/)
    if (dates) add(name, dates, year)
    for (const [, days, fest] of body.matchAll(/<tr>\s*<td>(.*?)<\/td>\s*<td>(.*?)<\/td>/gs)) {
      add(stripTags(fest), stripTags(days.replace(/<br\s*\/?>/g, ' - ')), year)
    }
    const period = stripTags(body).match(/\bfrom (.+?) through (.+?)[,.]/i)
    if (!dates && period) add(heading, `${period[1]} - ${period[2]}`, year)
  }
  if (!events.length) throw new Error('Steam events page has no events')

  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return events
    .filter((e) => !e.end || e.end >= today)
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))
}
