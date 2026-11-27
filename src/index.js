import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
  time,
} from 'discord.js'
import { fetchGiveaway as fetchGogGiveaway } from './gog.js'
import {
  EVENTS_URL as STEAM_EVENTS_URL,
  fetchEvents as fetchSteamEvents,
  fetchFreeWeekends as fetchSteamFreeWeekends,
  fetchGiveaways as fetchSteamGiveaways,
} from './steam.js'

const DATA_FILE = process.env.DATA_FILE ?? 'data.json'
const POLL_MS = 30 * 60 * 1000
// Enough to never re-post a giveaway that is still running, small enough to keep data.json short.
const MAX_POSTED = 50

// Keys are the store names in data.json; `what` is the plural used in command texts.
const STORES = {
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
}

// Not a store: one message per guild that is edited when the calendar changes.
const CALENDAR = 'steam-events'
const FEATURES = { ...STORES, [CALENDAR]: { command: CALENDAR, what: 'Steam event calendar' } }

// { [guildId]: { [store]: { channelId, posted: [giveawayKey] }, [CALENDAR]: { channelId, messageId, description } } }
let guilds = {}
try {
  guilds = JSON.parse(readFileSync(DATA_FILE, 'utf8'))
} catch (err) {
  if (err.code !== 'ENOENT') throw err
}
// Older versions only knew GOG: { [guildId]: { channelId, lastGiveaway } }.
for (const [guildId, config] of Object.entries(guilds)) {
  if ('channelId' in config) {
    guilds[guildId] = { gog: { channelId: config.channelId, posted: config.lastGiveaway ? [config.lastGiveaway] : [] } }
  }
}

function save() {
  // Write-then-rename so a crash mid-write can't corrupt the config.
  writeFileSync(`${DATA_FILE}.tmp`, JSON.stringify(guilds, null, 2))
  renameSync(`${DATA_FILE}.tmp`, DATA_FILE)
}

const commands = Object.values(FEATURES).map(({ command, what }) =>
  new SlashCommandBuilder()
    .setName(command)
    .setDescription(`Configure ${what} announcements`)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('set')
        .setDescription(`Post ${what} in a channel`)
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Channel to post in')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName('off').setDescription(`Stop posting ${what}`)),
)

// Last-resort net: log instead of letting a stray rejection kill the bot.
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err))

const client = new Client({ intents: [GatewayIntentBits.Guilds] })

// Without a listener, an emitted 'error' event throws and crashes the process.
client.on(Events.Error, (err) => console.error('Discord client error:', err))

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`)
  save() // Persist the migration of an older data.json.
  poll()
  setInterval(poll, POLL_MS)
  try {
    await c.application.commands.set(commands)
  } catch (err) {
    console.error('Registering slash commands failed:', err)
  }
})

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    await handleCommand(interaction)
  } catch (err) {
    console.error('Handling interaction failed:', err)
  }
})

async function handleCommand(interaction) {
  if (!interaction.isChatInputCommand()) return
  const store = Object.keys(FEATURES).find((key) => FEATURES[key].command === interaction.commandName)
  if (!store) return
  const { what } = FEATURES[store]
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral })

  if (interaction.options.getSubcommand() === 'off') {
    delete guilds[interaction.guildId]?.[store]
    save()
    return reply(`${what} announcements are off.`)
  }

  const channel = interaction.options.getChannel('channel', true)
  const perms = channel.permissionsFor(interaction.guild.members.me)
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return reply(`I need View Channel, Send Messages and Embed Links in ${channel}.`)
  }

  guilds[interaction.guildId] ??= {}
  guilds[interaction.guildId][store] = { channelId: channel.id }
  save()
  await reply(`${what} will be posted in ${channel}.`)
  poll() // Announce a running giveaway, or post the calendar.
}

// Serialize polls so a /set during a running poll can't double-post.
let polling = Promise.resolve()
function poll() {
  polling = polling.then(async () => {
    for (const store of Object.keys(STORES)) {
      // Catch per store, so one failing store neither skips the others nor breaks the chain.
      await checkGiveaways(store).catch((err) => console.error(`${STORES[store].what} check failed:`, err))
    }
    await updateCalendars().catch((err) => console.error('Steam event calendar update failed:', err))
  })
}

const day = (date) => date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

async function updateCalendars() {
  const configs = Object.entries(guilds).filter(([, stores]) => stores[CALENDAR])
  if (!configs.length) return

  const now = new Date()
  const description = (await fetchSteamEvents())
    .map(({ name, start, end }) => {
      if (!start) return `**${name}**: TBD`
      const dates = end > start ? `${day(start)} – ${day(end)}` : day(start)
      return `**${name}**: ${dates}${start <= now ? ' (now)' : ''}`
    })
    .join('\n')
    .slice(0, 4096)
  const embed = new EmbedBuilder()
    .setColor(0x1b2838)
    .setTitle('Steam event calendar')
    .setURL(STEAM_EVENTS_URL)
    .setDescription(description || 'Nothing announced.')
    .setFooter({ text: 'Events usually start and end at 10AM Pacific.' })

  for (const [guildId, stores] of configs) {
    const config = stores[CALENDAR]
    if (config.description === description) continue
    try {
      const channel = await client.channels.fetch(config.channelId)
      try {
        if (config.messageId) await channel.messages.edit(config.messageId, { embeds: [embed] })
      } catch (err) {
        // Someone deleted the calendar, so post a new one.
        if (err.code !== RESTJSONErrorCodes.UnknownMessage) throw err
        config.messageId = null
      }
      config.messageId ??= (await channel.send({ embeds: [embed] })).id
      config.description = description
      save()
    } catch (err) {
      console.error(`Updating the Steam event calendar in guild ${guildId} failed:`, err.message)
    }
  }
}

async function checkGiveaways(store) {
  const { heading, color, fetch, claim } = STORES[store]
  for (const giveaway of await fetch()) {
    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(`${heading}: ${giveaway.title}`.slice(0, 256))
      .setURL(giveaway.url)
      .setDescription(claim + (giveaway.endDate ? `\nEnds ${time(giveaway.endDate, 'R')}.` : ''))
      .setImage(giveaway.image)

    for (const [guildId, stores] of Object.entries(guilds)) {
      const config = stores[store]
      if (!config || config.posted?.includes(giveaway.key)) continue
      try {
        const channel = await client.channels.fetch(config.channelId)
        await channel.send({ embeds: [embed] })
        config.posted = [...(config.posted ?? []), giveaway.key].slice(-MAX_POSTED)
        save()
      } catch (err) {
        console.error(`Posting to guild ${guildId} failed:`, err.message)
      }
    }
  }
}

client.login(process.env.DISCORD_TOKEN)
