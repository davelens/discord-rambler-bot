// The list of feeds that the bot can post, and the settings of each feed.
//
// Its responsibility:
// - Give each feed a key (its name in data.json), the name of its slash
//   command, the texts and color of its embeds, and its fetch function.
//
// The fetch functions are in gog.js and steam/feeds.js. index.js uses this
// list to poll and post, and feed-command.js uses it to build the commands.
// To add a feed, add an entry here and a command file in commands/.
import { fetchGiveaway as fetchGogGiveaway } from './gog.js'
import {
  fetchEvents as fetchSteamEvents,
  fetchFreeWeekends as fetchSteamFreeWeekends,
  fetchGiveaways as fetchSteamGiveaways,
} from './steam/feeds.js'

// Keys are the feed names in data.json; `what` is the plural used in command
// texts.
export const FEEDS = {
  gog: {
    command: 'gog-giveaways',
    what: 'GOG giveaways',
    heading: 'Free on GOG',
    color: 0x86328a,
    fetch: async () => [await fetchGogGiveaway()].filter(Boolean),
    claim: 'Claim it from the [GOG homepage](https://www.gog.com/).',
  },
  steam: {
    command: 'steam-giveaways',
    what: 'Steam giveaways',
    heading: 'Free on Steam',
    color: 0x1b2838,
    fetch: fetchSteamGiveaways,
    claim: 'Add it to your account from its store page.',
  },
  'steam-free-weekends': {
    command: 'steam-free-weekends',
    what: 'Steam free weekends',
    heading: 'Free weekend on Steam',
    color: 0x1b2838,
    fetch: fetchSteamFreeWeekends,
    claim: 'Play it for free from its store page. You do not keep it afterwards.',
  },
  'steam-events': {
    command: 'steam-events',
    what: 'Steam events',
    heading: 'Now on Steam',
    color: 0x1b2838,
    fetch: fetchSteamEvents,
    claim: 'See the deals on the Steam store.',
  },
}
