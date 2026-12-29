// Tickets depuis le panel : réglages (admins), tickets ouverts et archives (rôles qui gèrent les tickets, et admins)
const { PermissionFlagsBits: P } = require("discord.js");
const repo = require("../database/ticketRepository");
const tickets = require("../utils/tickets");
const { record } = require("../utils/logs");

const row = (t) => ({ id: t.id, num: t.num, user: t.userName, userId: t.userId, subject: t.subject, title: t.title, channelId: t.channelId, claimed: t.claimedName, createdAt: Number(t.createdAt),
  closedAt: Number(t.closedAt) || null, closed: t.closedName, reason: t.reason, messages: t.messages });

async function settings(guild) {
  const { data, messageId } = await tickets.config(guild);
  const everyone = guild.roles.everyone;
  return {
    cfg: data, published: !!messageId, keep: tickets.KEEP, max: tickets.MAX_SUBJECTS, missing: tickets.missing(guild, data),
    readable: await tickets.canReadMessages(guild.client).catch(e => { console.log("[TICKET]", e.message); return null; }),
    categories: guild.channels.cache.filter(c => c.type === 4).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({ id: c.id, name: c.name })),
    silent: guild.roles.cache.filter(r => !r.mentionable && !guild.members.me.permissions.has(P.MentionEveryone)).map(r => r.id),
    open: guild.channels.cache.filter(c => [0, 5].includes(c.type) && c.permissionsFor(everyone)?.has(P.ViewChannel)).map(c => c.id) // salons vus par tout le monde
  };
}

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const need = (level) => (req, res, next) => req.access[level] ? next() : res.status(403).json({ error: level === "admin" ? "Réservé aux administrateurs" : "Réservé à l’équipe qui gère les tickets" });
  const limit = (req, res, next) => rateLimited(req.session.uid) ? res.status(429).json({ error: "Trop de requêtes, patiente un instant" }) : next();

  api.get("/guilds/:gid/tickets/settings", guildCtx, need("admin"), wrap(async (req, res) => res.json(await settings(req.guild))));
  api.post("/guilds/:gid/tickets/settings", guildCtx, need("admin"), limit, wrap(async (req, res) => {
    const b = req.body || {};
    if (!["save", "publish", "unpublish"].includes(b.action)) return res.status(400).json({ error: "Action inconnue" });
    let r;
    try { r = b.action === "unpublish" ? await tickets.unpublish(req.guild) : await tickets.save(req.guild, b.cfg, b.action === "publish"); }
    catch (e) {
      if (!(e.status >= 400 && e.status < 500)) throw e;
      console.log("[TICKET]", e.message);
      return res.status(400).json({ error: "Réglages enregistrés, mais Discord a refusé le message : vérifie les droits du bot et les émojis" });
    }
    if (r.error) return res.status(400).json({ error: r.error });
    record(req.guild, "tickets", { title: "Réglages des tickets", text: r.message, userId: req.member.id, web: true });
    res.json({ message: r.message, ...await settings(req.guild) });
  }));

  api.get("/guilds/:gid/tickets/open", guildCtx, need("ticket"), wrap(async (req, res) => res.json({ rows: (await tickets.openTickets(req.guild)).map(row) })));
  api.get("/guilds/:gid/tickets/archives", guildCtx, need("ticket"), wrap(async (req, res) => {
    const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1);
    const r = await repo.archives(req.guild.id, String(req.query.q || "").trim().slice(0, 100), page);
    res.json({ ...r, page, admin: req.access.admin, rows: r.rows.map(row) });
  }));
  const closed = async (req) => { const t = await repo.get(req.guild.id, Number(req.params.id) || 0); return t?.status === "closed" ? t : null; };
  api.get("/guilds/:gid/tickets/archives/:id", guildCtx, need("ticket"), wrap(async (req, res) => {
    const t = await closed(req);
    if (!t) return res.status(404).json({ error: "Archive introuvable" });
    res.json({ ...row(t), log: await repo.getLog(t.id) });
  }));
  api.post("/guilds/:gid/tickets/archives/:id/delete", guildCtx, need("admin"), limit, wrap(async (req, res) => {
    const t = await closed(req);
    if (!t) return res.status(404).json({ error: "Archive introuvable" });
    await repo.remove(t.id);
    record(req.guild, "tickets", { title: "Archive de ticket supprimée", text: `**#${t.num} · ${t.subject}**`, userId: req.member.id, web: true });
    res.json({ message: "✅ Archive supprimée" });
  }));
}

module.exports = { apiRoutes };
