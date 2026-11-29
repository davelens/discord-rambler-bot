// Builds the slash command that a guild uses to manage its subscription to one
// feed. All feed commands are the same except for their names and texts, so
// each file in `commands/` for a feed only calls feedCommand(feed).
//
// Its responsibility:
// - data: the /<command> definition, with `set channel:` and `off`
//   subcommands, for members with Manage Server only.
// - execute: `off` turns the subscription off. `set` makes sure that the bot
//   can post in the channel, subscribes the channel, and polls at once so that
//   the channel gets what is already running.
//
// The texts and the command name come from FEEDS in feeds.js. Posting the
// announcements is not done here, but in index.js.
import { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import { FEEDS } from './feeds.js'

export const feedCommand = (feed) => {
  const { command, what } = FEEDS[feed]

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

      await subs.subscribe(interaction.guildId, feed, channel.id)
      await reply(`${what} will be posted in ${channel}.`)
      poll() // Announce what's already running.
    },
  }
}
