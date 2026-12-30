// Vocaux temporaires depuis le panel : réglages du hub (admins)
const { ChannelType } = require("discord.js");
const voice = require("../utils/voiceHub");
const { shape, channelsIn } = require("../utils/channelOrder");
const { record } = require("../utils/logs");

async function view(guild) {
  const { hubs } = await voice.config(guild.id);
  return {
    max: voice.MAX_HUBS, defaultName: voice.DEFAULT_NAME, open: voice.openRooms(guild.id), missing: [...new Set((hubs.length ? hubs : [null]).flatMap(h => voice.missing(guild, h)))],
    hubs: hubs.map(h => ({ ...h, gone: !guild.channels.cache.has(h.channelId) })),
    voices: channelsIn(guild, c => c.type === ChannelType.GuildVoice && !voice.isRoom(c.id)).map(shape),
    categories: guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({ id: c.id, name: c.name }))
  };
}

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const admin = (req, res, next) => req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" });
  api.get("/guilds/:gid/voice", guildCtx, admin, wrap(async (req, res) => res.json(await view(req.guild))));
  api.post("/guilds/:gid/voice", guildCtx, admin, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const r = await voice.save(req.guild, req.body);
    if (r.error) return res.status(400).json({ error: r.error });
    const { hubs } = await voice.config(req.guild.id);
    record(req.guild, "config", { title: "Vocaux temporaires", text: `${r.message}\n${hubs.map(h => `🔊 <#${h.channelId}>`).join("\n")}`, userId: req.member.id, web: true });
    res.json({ message: r.message, ...await view(req.guild) });
  }));
}

module.exports = { apiRoutes };
