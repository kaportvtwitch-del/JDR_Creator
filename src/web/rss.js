// Flux RSS depuis le panel : réservé aux administrateurs
const { PermissionFlagsBits: P } = require("discord.js");
const repo = require("../database/rssRepository");
const { setSocialRole } = require("../database/guildSettingsRepository");
const rss = require("../utils/rss");
const { record } = require("../utils/logs");

const MAX_FEEDS = 5;
const busy = new Set(); // un ajout ou un test à la fois par serveur : ces actions lisent un site extérieur

async function state(guild) {
  const role = await rss.socialRole(guild);
  return {
    max: MAX_FEEDS, defaultText: rss.DEFAULT_TEXT,
    role: role ? { name: role.name, canPing: role.mentionable || !!guild.members.me?.permissions.has(P.MentionEveryone) } : null,
    feeds: (await repo.listFeeds(guild.id)).map(f => ({ id: f.id, url: f.url, title: f.title, channelId: f.channelId, text: f.text, mention: !!f.mention, enabled: !!f.enabled, checkedAt: f.checkedAt ? Number(f.checkedAt) : null, error: f.error }))
  };
}

class Refus extends Error {}
function options(guild, b) {
  const channelId = String(b.channelId || ""), text = String(b.text || "").trim();
  if (!channelId) throw new Refus("Choisis un salon");
  const problem = rss.channelProblem(guild, channelId);
  if (problem) throw new Refus(problem);
  if (text.length > 300) throw new Refus("Message trop long (300 caractères au plus)");
  return { channelId, text, mention: b.mention === true };
}

async function act(guild, b) {
  if (b.action === "add") {
    let url = String(b.url || "").trim();
    if (url && !/^[a-z]+:/i.test(url)) url = `https://${url}`;
    if (!url || url.length > 500) throw new Refus("Colle l’adresse du flux RSS");
    const o = options(guild, b);
    if ((await repo.listFeeds(guild.id)).length >= MAX_FEEDS) throw new Refus(`${MAX_FEEDS} flux au maximum par serveur`);
    const feed = await rss.readFeed(url);
    if (feed.url.length > 500) throw new Refus("Adresse trop longue");
    const id = await repo.addFeed({ guildId: guild.id, url: feed.url, title: feed.title, ...o });
    if (!id) throw new Refus("Ce flux est déjà suivi");
    await rss.checkFeed(guild, { id, primed: 0 }, feed.items); // les articles déjà en ligne ne sont pas annoncés
    return ["Flux ajouté", `${feed.title}\n${feed.url}\n📢 <#${o.channelId}>`, "✅ Flux ajouté : les prochains articles seront annoncés"];
  }
  const feed = await repo.getFeed(guild.id, Number(b.id) || 0);
  if (!feed) throw new Refus("Flux introuvable : recharge la page");
  if (b.action === "save") {
    const o = options(guild, b);
    await repo.saveFeed(feed.id, o);
    return ["Flux modifié", `${feed.title}\n📢 <#${o.channelId}> · mention ${o.mention ? "activée" : "désactivée"}`, "✅ Réglages enregistrés"];
  }
  if (b.action === "toggle") {
    const on = b.enabled === true;
    if (on !== !!feed.enabled) await repo.setEnabled(feed.id, on);
    return [on ? "Flux repris" : "Flux en pause", feed.title, on ? "✅ Flux repris : les articles parus pendant la pause ne seront pas annoncés" : "✅ Flux en pause"];
  }
  if (b.action === "delete") {
    await repo.deleteFeed(feed.id);
    return ["Flux supprimé", `${feed.title}\n${feed.url}`, "✅ Flux supprimé"];
  }
  if (b.action === "test") {
    const problem = rss.channelProblem(guild, feed.channelId);
    if (problem) throw new Refus(problem);
    const { items } = await rss.readFeed(feed.url);
    if (!items.length) throw new Refus("Ce flux ne contient encore aucun article");
    await rss.announce(guild, feed, items[0], { test: true });
    return [null, null, "✅ Test envoyé, sans mention"];
  }
  throw new Refus("Action inconnue");
}

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const admin = (req, res, next) => req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" });
  const limit = (req, res, next) => rateLimited(req.session.uid) ? res.status(429).json({ error: "Trop de requêtes, patiente un instant" }) : next();

  api.get("/guilds/:gid/rss", guildCtx, admin, wrap(async (req, res) => res.json(await state(req.guild))));

  api.post("/guilds/:gid/rss", guildCtx, admin, limit, wrap(async (req, res) => {
    const b = req.body || {}, slow = ["add", "test"].includes(b.action);
    if (slow && busy.has(req.guild.id)) return res.status(429).json({ error: "Un flux est déjà en cours de lecture, patiente un instant" });
    if (slow) busy.add(req.guild.id);
    try {
      const [title, text, message] = await act(req.guild, b);
      if (title) record(req.guild, "config", { title, text, userId: req.member.id, web: true });
      res.json({ message, ...await state(req.guild) });
    } catch (e) {
      if (e instanceof Refus || e instanceof rss.FetchError) return res.status(400).json({ error: e.message });
      if (e.status >= 400 && e.status < 500) return res.status(400).json({ error: "Discord a refusé le message : vérifie les droits du bot dans ce salon" });
      throw e;
    } finally { if (slow) busy.delete(req.guild.id); }
  }));

  // rôle mentionné pour les réseaux sociaux (Admin › Notifications)
  api.post("/guilds/:gid/social-role", guildCtx, admin, limit, wrap(async (req, res) => {
    const id = req.body?.role ? String(req.body.role) : null;
    if (id && (id === req.guild.id || !req.guild.roles.cache.has(id))) return res.status(400).json({ error: "Choisis un rôle du serveur" });
    await setSocialRole(req.guild.id, id);
    record(req.guild, "config", { title: "Rôle notifié : réseaux sociaux", text: id ? `🔔 <@&${id}>` : "🔕 Aucun rôle", userId: req.member.id, web: true });
    res.json({ message: id ? "✅ Rôle réseaux sociaux enregistré" : "✅ Plus de rôle réseaux sociaux" });
  }));
}

module.exports = { apiRoutes };
