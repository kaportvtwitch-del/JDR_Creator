// Événements depuis le panel : administrateurs et gestionnaires
const events = require("../utils/events");

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const staff = (req, res, next) => req.access.staff ? next() : res.status(403).json({ error: "Réservé aux gestionnaires" });
  const state = async (guild) => ({ max: events.MAX, events: (await events.listEvents(guild.id)).map(e => ({ id: e.id, title: e.title, place: e.placeText, description: e.description, startTs: e.startTs, durationMin: e.durationMin, discord: e.discord, voiceId: e.voiceId, voiceName: e.voiceName, remind: e.remind, announce: e.announce, mention: e.mention })), info: await events.info(guild) });

  api.get("/guilds/:gid/events", guildCtx, staff, wrap(async (req, res) => res.json(await state(req.guild))));
  api.post("/guilds/:gid/events", guildCtx, staff, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    try {
      const { message } = await events.act(req.guild.client, req.guild, req.member.id, req.body || {}, true);
      res.json({ message, ...await state(req.guild) });
    } catch (e) {
      if (e instanceof events.Refus) return res.status(400).json({ error: e.message.replace(/`/g, "") });
      throw e;
    }
  }));
}

module.exports = { apiRoutes };
