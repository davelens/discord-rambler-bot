# Discord Rambler Bot

A Discord bot that posts free games, free weekends and store events to the channels that guilds pick.

## Language

**Store**:
A shop that the bot reads, such as GOG or Steam.

**Feed**:
One source of announcements from a store, such as Steam free weekends. A store can have more than one feed.
_Avoid_: Store (for a feed)

**Announcement**:
One item that a feed gives, such as a free game or a running sale. The bot posts it one time in each subscribed channel.
_Avoid_: Giveaway (for items that are not free to keep)

**Steam event**:
A sale, Fest or Next Fest that Steam runs.
_Avoid_: Sale (for a Fest)

**Third-party sales event**:
A sale or Fest on Steam that a publisher or partner hosts, not Valve. It is not on the Steam calendar.
_Avoid_: Steam event (for a third-party sales event)

**Steam calendar**:
Valve's list of announced Steam events with their dates.

**Subscription**:
The choice of a guild to get one feed in one channel. A subscription can be off.
_Avoid_: Config
