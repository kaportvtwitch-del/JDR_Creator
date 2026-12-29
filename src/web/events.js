// Événements depuis le panel : administrateurs et gestionnaires
const events = require("../utils/events");
const polls = require("../utils/eventPoll");

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const staff = (req, res, next) => req.access.staff ? next() : res.status(403).json({ error: "Réservé aux gestionnaires" });
  const nameOf = async (guild, id) => (guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null)))?.displayName || "Membre parti";
  const state = async (guild) => ({ max: events.MAX, events: (await events.listEvents(guild.id)).map(e => ({ id: e.id, title: e.title, place: e.placeText, description: e.description, startTs: e.startTs, durationMin: e.durationMin, discord: e.discord, voiceId: e.voiceId, voiceName: e.voiceName, remind: e.remind, announce: e.announce, mention: e.mention, private: e.private, channelId: e.channelId })),
    polls: await Promise.all((await polls.listOpen(guild.id)).map(async p => ({ id: p.id, title: p.title, place: p.placeText, durationMin: p.durationMin, private: p.private,
      dates: await Promise.all(p.votes.map(async d => ({ ts: d.ts, names: await Promise.all(d.users.map(u => nameOf(guild, u))) }))) }))),
    info: await events.info(guild) });

  api.get("/guilds/:gid/events", guildCtx, staff, wrap(async (req, res) => res.json(await state(req.guild))));
  api.post("/guilds/:gid/events", guildCtx, staff, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    try {
      const { message } = await (String(req.body?.action).startsWith("poll") ? polls : events).act(req.guild.client, req.guild, req.member.id, req.body || {}, true);
      res.json({ message, ...await state(req.guild) });
    } catch (e) {
      if (e instanceof events.Refus) return res.status(400).json({ error: e.message.replace(/`/g, "") });
      throw e;
    }
  }));
}

module.exports = { apiRoutes };
