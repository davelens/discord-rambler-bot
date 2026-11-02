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
  SlashCommandBuilder,
  time,
} from 'discord.js'
import { fetchGiveaway } from './gog.js'

const DATA_FILE = process.env.DATA_FILE ?? 'data.json'
const POLL_MS = 30 * 60 * 1000

// { [guildId]: { channelId, lastGiveaway } }
let guilds = {}
try {
  guilds = JSON.parse(readFileSync(DATA_FILE, 'utf8'))
} catch (err) {
  if (err.code !== 'ENOENT') throw err
}

function save() {
  // Write-then-rename so a crash mid-write can't corrupt the config.
  writeFileSync(`${DATA_FILE}.tmp`, JSON.stringify(guilds, null, 2))
  renameSync(`${DATA_FILE}.tmp`, DATA_FILE)
}

const command = new SlashCommandBuilder()
  .setName('gog-giveaways')
  .setDescription('Configure GOG giveaway announcements')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('set')
      .setDescription('Post GOG giveaways in a channel')
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel to post in')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) => sub.setName('off').setDescription('Stop posting GOG giveaways'))

// Last-resort net: log instead of letting a stray rejection kill the bot.
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err))

const client = new Client({ intents: [GatewayIntentBits.Guilds] })

// Without a listener, an emitted 'error' event throws and crashes the process.
client.on(Events.Error, (err) => console.error('Discord client error:', err))

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`)
  poll()
  setInterval(poll, POLL_MS)
  try {
    await c.application.commands.set([command])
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
  if (!interaction.isChatInputCommand() || interaction.commandName !== command.name) return
  const reply = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral })

  if (interaction.options.getSubcommand() === 'off') {
    delete guilds[interaction.guildId]
    save()
    return reply('GOG giveaway announcements are off.')
  }

  const channel = interaction.options.getChannel('channel', true)
  const perms = channel.permissionsFor(interaction.guild.members.me)
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return reply(`I need View Channel, Send Messages and Embed Links in ${channel}.`)
  }

  guilds[interaction.guildId] = { channelId: channel.id, lastGiveaway: null }
  save()
  await reply(`GOG giveaways will be posted in ${channel}.`)
  poll() // Announce a giveaway that's already running.
}

// Serialize polls so a /set during a running poll can't double-post.
let polling = Promise.resolve()
function poll() {
  // The catch keeps the chain alive; a rejected chain would skip every later poll.
  polling = polling.then(checkGiveaway).catch((err) => console.error('GOG giveaway check failed:', err))
}

async function checkGiveaway() {
  const giveaway = await fetchGiveaway()
  if (!giveaway) return

  const embed = new EmbedBuilder()
    .setColor(0x86328a)
    .setTitle(`Free on GOG: ${giveaway.title}`.slice(0, 256))
    .setURL(giveaway.url)
    .setDescription(
      `Claim it from the [GOG homepage](https://www.gog.com/).` +
        (giveaway.endDate ? `\nEnds ${time(giveaway.endDate, 'R')}.` : ''),
    )
    .setImage(giveaway.image)

  for (const [guildId, config] of Object.entries(guilds)) {
    if (config.lastGiveaway === giveaway.key) continue
    try {
      const channel = await client.channels.fetch(config.channelId)
      await channel.send({ embeds: [embed] })
      config.lastGiveaway = giveaway.key
      save()
    } catch (err) {
      console.error(`Posting to guild ${guildId} failed:`, err.message)
    }
  }
}

client.login(process.env.DISCORD_TOKEN)
