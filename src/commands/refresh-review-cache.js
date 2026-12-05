// The /refresh-review-cache command: reads the review index again at once,
// for members with Manage Server only. Otherwise index.js refreshes it each 24
// hours.
import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'

export default {
  data: new SlashCommandBuilder()
    .setName('refresh-review-cache')
    .setDescription('Read the Rambling Reviews index again for /review and /tier-list')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild),

  execute: async (interaction, { reviews }) => {
    // Fetching can take longer than the 3 seconds Discord waits for a reply.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })

    try {
      await interaction.editReply(`Read ${await reviews.refresh()} games from the review index.`)
    } catch (err) {
      console.error('Review index refresh failed:', err)
      await interaction.editReply('Could not read the review index, so the old cache stays. Try again later.')
    }
  },
}
