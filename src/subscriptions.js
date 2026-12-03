// The storage of the subscriptions: which guild gets which feed in which
// channel, and which announcements each channel already got.
//
// - Read and write data.json. Each write goes to a temporary file first, so a
//   crash cannot corrupt the file.
// - Subscribe a channel, turn a subscription off, and forget a guild.
// - announce(): call send for each subscribed channel that did not get an
//   announcement yet, and record it, so that nothing is posted two times.
// - Run all calls one at a time, so that two calls cannot overwrite each
//   other.
//
// This module does not know Discord. index.js gives it the send function.
import { readFileSync, writeFileSync, renameSync } from 'node:fs'

// Enough to never re-post an announcement that is still running, small enough
// to keep the file short.
const MAX_POSTED = 50

// Stored as:
// { [guildId]: { [feed]: { channelId, posted: [announcementKey], kinds?, off? } } }
export const openSubscriptions = (file) => {
  let guilds = {}
  try {
    guilds = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }

  const save = () => {
    // Write-then-rename so a crash mid-write can't corrupt the file.
    writeFileSync(`${file}.tmp`, JSON.stringify(guilds, null, 2))
    renameSync(`${file}.tmp`, file)
  }

  // One call at a time, so a subscribe during a send can't lose what was
  // posted.
  let queue = Promise.resolve()
  const queued = (fn) => (...args) => {
    const run = queue.then(() => fn(...args))
    queue = run.catch(() => {})
    return run
  }

  return {
    // kinds: the kinds of announcements to get besides those without a kind.
    subscribe: queued((guildId, feed, channelId, kinds = []) => {
      const old = guilds[guildId]?.[feed]
      guilds[guildId] ??= {}
      // A new channel gets the running announcements; the same channel already
      // has them.
      guilds[guildId][feed] = { channelId, posted: old?.channelId === channelId ? old.posted : [] }
      if (kinds.length) guilds[guildId][feed].kinds = kinds
      save()
    }),

    // Keeps the channel and what was posted, so turning it on again doesn't
    // re-post.
    off: queued((guildId, feed) => {
      const sub = guilds[guildId]?.[feed]

      if (!sub) return
      sub.off = true
      save()
    }),

    forget: queued((guildId) => {
      if (!(guildId in guilds)) return
      delete guilds[guildId]
      save()
    }),

    // Calls send(channelId, announcement) for each subscription that didn't get
    // it yet.
    // send returns 'gone' when the channel no longer exists, which turns the
    // subscription off.
    announce: queued(async (feed, announcements, send) => {
      for (const announcement of announcements) {
        for (const [guildId, feeds] of Object.entries(guilds)) {
          const sub = feeds[feed]

          if (!sub || sub.off || sub.posted.includes(announcement.key)) continue
          if (announcement.kind && !sub.kinds?.includes(announcement.kind)) continue
          try {
            if ((await send(sub.channelId, announcement)) === 'gone') {
              console.warn(`Channel ${sub.channelId} of guild ${guildId} is gone, turning ${feed} off.`)
              sub.off = true
            } else {
              sub.posted = [...sub.posted, announcement.key].slice(-MAX_POSTED)
            }
            save()
          } catch (err) {
            console.error(`Posting to guild ${guildId} failed:`, err.message)
          }
        }
      }
    }),
  }
}
