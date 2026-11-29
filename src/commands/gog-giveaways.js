// The /gog-giveaways command: turns GOG giveaway announcements on in a channel,
// or off. All the logic is in feed-command.js, and the texts are in feeds.js
// under 'gog'.
import { feedCommand } from '../feed-command.js'

export default feedCommand('gog')
