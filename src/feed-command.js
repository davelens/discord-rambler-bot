// Builds the slash command that a guild uses to manage its subscription to one
// feed. All feed commands are the same except for their names and texts, so
// each file in `commands/` for a feed only calls feedCommand(feed).
//
// - data: the /<command> definition, with `set channel:` and `off`
//   subcommands, for members with Manage Server only.
// - execute: `off` turns the subscription off. `set` makes sure that the bot
//   can post in the channel, asks which kinds to post when the feed has kinds,
//   subscribes the channel, and polls at once so that the channel gets what is
//   already running.
//
// The texts and the command name come from FEEDS in feeds.js. Posting the
// announcements is not done here, but in index.js.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js'
import { FEEDS } from './feeds.js'

const ANSWER_MS = 5 * 60 * 1000

export const feedCommand = (feed) => {
  const { command, what, always, kinds = {} } = FEEDS[feed]

  // Asks which kinds to post in the channel, besides the announcements without
  // a kind. Returns the chosen kinds, or null when there was no answer.
  const askKinds = async (reply, channel) => {
    const message = await reply({
      content: `What should I post in ${channel}? ${always}`,
      components: [
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('kinds')
            .setPlaceholder('Also post...')
            .setMinValues(0)
            .setMaxValues(Object.keys(kinds).length)
            .addOptions(Object.entries(kinds).map(([kind, label]) => ({ label: label[0].toUpperCase() + label.slice(1), value: kind }))),
        ),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('save').setLabel('Save').setStyle(ButtonStyle.Primary),
        ),
      ],
    })
    let chosen = []

    for (;;) {
      let click

      try {
        click = await message.awaitMessageComponent({ time: ANSWER_MS })
      } catch {
        return null // Timed out.
      }
      // Answer within Discord's 3 seconds; the caller edits the reply.
      await click.deferUpdate()

      if (click.customId === 'save') return chosen
      chosen = click.values
    }
  }

  return {
    data: new SlashCommandBuilder()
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

    execute: async (interaction, { subs, poll }) => {
      // Subscription changes wait for a running announce, which can take longer
      // than the 3 seconds Discord waits.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral })
      const reply = (content) => interaction.editReply(content)

      if (interaction.options.getSubcommand() === 'off') {
        await subs.off(interaction.guildId, feed)
        return reply(`${what} announcements are off.`)
      }

      const channel = interaction.options.getChannel('channel', true)
      const perms = channel.permissionsFor(interaction.guild.members.me)

      if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return reply(`I need View Channel, Send Messages and Embed Links in ${channel}.`)
      }

      const chosen = Object.keys(kinds).length ? await askKinds(reply, channel) : []

      if (!chosen) return reply({ content: 'No answer, so nothing changed.', components: [] })

      await subs.subscribe(interaction.guildId, feed, channel.id, chosen)
      const extra = chosen.length ? ` (with ${chosen.map((kind) => kinds[kind]).join(' and ')})` : ''
      await reply({ content: `${what}${extra} will be posted in ${channel}.`, components: [] })
      poll() // Announce what's already running.
    },
  }
}
