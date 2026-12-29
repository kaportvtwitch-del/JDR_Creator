// Flux RSS et réseaux sociaux depuis le panel : réservé aux administrateurs
const { PermissionFlagsBits: P } = require("discord.js");
const repo = require("../database/rssRepository");
const { setSocialRole } = require("../database/guildSettingsRepository");
const rss = require("../utils/rss");
const social = require("../utils/social");
const { record } = require("../utils/logs");

const MAX_FEEDS = 5, MAX_SOCIAL = 10;
const busy = new Set(); // un ajout ou un test à la fois par serveur : ces actions lisent un site extérieur

const canPing = (guild, role) => role.mentionable || !!guild.members.me?.permissions.has(P.MentionEveryone);
const view = (f) => ({ id: f.id, url: f.url, title: f.title, channelId: f.channelId, text: f.text, enabled: !!f.enabled, checkedAt: f.checkedAt ? Number(f.checkedAt) : null, error: f.error });

async function socialState(guild) {
  return {
    max: MAX_SOCIAL, networks: Object.entries(social.NETWORKS).map(([key, n]) => ({ key, label: n.label, icon: n.icon, text: n.text })),
    silent: guild.roles.cache.filter(r => !canPing(guild, r)).map(r => r.id),
    feeds: (await repo.listFeeds(guild.id, true)).map(f => ({ ...view(f), network: f.network, roleId: guild.roles.cache.has(f.roleId) ? f.roleId : "" }))
  };
}

async function state(guild) {
  const role = await rss.socialRole(guild);
  return {
    max: MAX_FEEDS, defaultText: rss.DEFAULT_TEXT,
    role: role ? { name: role.name, canPing: canPing(guild, role) } : null,
    feeds: (await repo.listFeeds(guild.id)).map(f => ({ ...view(f), mention: !!f.mention }))
  };
}

class Refus extends Error {}
function options(guild, b) {
  const channelId = String(b.channelId || ""), text = String(b.text || "").trim();
  if (!channelId) throw new Refus("Choisis un salon");
  const problem = rss.channelProblem(guild, channelId);
  if (problem) throw new Refus(problem);
  if (text.length > 300) throw new Refus("Message trop long (300 caractères au plus)");
  const roleId = b.roleId ? String(b.roleId) : null;
  if (roleId && (roleId === guild.id || !guild.roles.cache.has(roleId))) throw new Refus("Choisis un rôle du serveur");
  return { channelId, text, mention: b.mention === true, roleId };
}

// net : réseaux sociaux ; sinon flux RSS
async function act(guild, b, net) {
  const word = net ? "Compte" : "Flux", max = net ? MAX_SOCIAL : MAX_FEEDS;
  if (b.action === "add") {
    let url = String(b.url || "").trim();
    if (url && !/^[a-z]+:/i.test(url)) url = `https://${url}`;
    if (net && !social.has(b.network)) throw new Refus("Choisis un réseau");
    if (!net && (!url || url.length > 500)) throw new Refus("Colle l’adresse du flux RSS");
    const o = options(guild, b);
    if ((await repo.listFeeds(guild.id, net)).length >= max) throw new Refus(`${max} ${net ? "comptes" : "flux"} au maximum par serveur`);
    if (net) url = await social.feedUrl(b.network, b.url);
    const feed = await rss.readFeed(url);
    if (feed.url.length > 500) throw new Refus("Adresse trop longue");
    const id = await repo.addFeed({ guildId: guild.id, url: feed.url, title: feed.title, network: net ? b.network : "", ...o });
    if (!id) throw new Refus(`Ce ${word.toLowerCase()} est déjà suivi`);
    await rss.checkFeed(guild, { id, primed: 0 }, feed.items); // les articles déjà en ligne ne sont pas annoncés
    return [`${word} ajouté`, `${feed.title}\n${feed.url}\n📢 <#${o.channelId}>`, net ? "✅ Compte ajouté : les prochaines publications seront annoncées" : "✅ Flux ajouté : les prochains articles seront annoncés"];
  }
  const feed = await repo.getFeed(guild.id, Number(b.id) || 0);
  if (!feed || !!feed.network !== net) throw new Refus(`${word} introuvable : recharge la page`);
  if (b.action === "save") {
    const o = options(guild, b);
    await repo.saveFeed(feed.id, o);
    return [`${word} modifié`, `${feed.title}\n📢 <#${o.channelId}> · mention ${net ? o.roleId ? `<@&${o.roleId}>` : "désactivée" : o.mention ? "activée" : "désactivée"}`, "✅ Réglages enregistrés"];
  }
  if (b.action === "toggle") {
    const on = b.enabled === true;
    if (on !== !!feed.enabled) await repo.setEnabled(feed.id, on);
    return [`${word} ${on ? "repris" : "en pause"}`, feed.title, on ? `✅ ${word} repris : ce qui est paru pendant la pause ne sera pas annoncé` : `✅ ${word} en pause`];
  }
  if (b.action === "delete") {
    await repo.deleteFeed(feed.id);
    return [`${word} supprimé`, `${feed.title}\n${feed.url}`, `✅ ${word} supprimé`];
  }
  if (b.action === "test") {
    const problem = rss.channelProblem(guild, feed.channelId);
    if (problem) throw new Refus(problem);
    const { items } = await rss.readFeed(feed.url);
    if (!items.length) throw new Refus(net ? "Ce compte n’a encore aucune publication" : "Ce flux ne contient encore aucun article");
    await rss.announce(guild, feed, items[0], { test: true });
    return [null, null, "✅ Test envoyé, sans mention"];
  }
  throw new Refus("Action inconnue");
}

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const admin = (req, res, next) => req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" });
  const limit = (req, res, next) => rateLimited(req.session.uid) ? res.status(429).json({ error: "Trop de requêtes, patiente un instant" }) : next();

  for (const [path, net, read] of [["rss", false, state], ["social", true, socialState]]) {
    api.get(`/guilds/:gid/${path}`, guildCtx, admin, wrap(async (req, res) => res.json(await read(req.guild))));

    api.post(`/guilds/:gid/${path}`, guildCtx, admin, limit, wrap(async (req, res) => {
      const b = req.body || {}, slow = ["add", "test"].includes(b.action);
      if (slow && busy.has(req.guild.id)) return res.status(429).json({ error: "Un flux est déjà en cours de lecture, patiente un instant" });
      if (slow) busy.add(req.guild.id);
      try {
        const [title, text, message] = await act(req.guild, b, net);
        if (title) record(req.guild, "config", { title, text, userId: req.member.id, web: true });
        res.json({ message, ...await read(req.guild) });
      } catch (e) {
        if (e instanceof Refus || e instanceof rss.FetchError) return res.status(400).json({ error: e.message });
        if (e.status >= 400 && e.status < 500) return res.status(400).json({ error: "Discord a refusé le message : vérifie les droits du bot dans ce salon" });
        throw e;
      } finally { if (slow) busy.delete(req.guild.id); }
    }));
  }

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
