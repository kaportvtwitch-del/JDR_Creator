// Listes publiques à intégrer sur un site (WordPress…) : tous les JDR, ceux qui recrutent, les streamers, les fiches des MJ, ou les rôles Discord
const path = require("path");
const crypto = require("crypto");
const CFG = require("./config");
const { humanize } = require("./gateway");
const repo = require("../database/siteListRepository");
const { listStreamers } = require("../database/twitchRepository");
const { publicState } = require("../utils/twitch");
const { getAllJdr } = require("../database/jdrRepository");
const { getProfilesByGuild } = require("../database/profileRepository");
const { getCoMjsByJdr } = require("../database/accessRepository");
const { getStyles } = require("../utils/styles");
const { STATUS, RECRUIT } = require("../utils/jdrStatus");
const { played } = require("../utils/sessionNumber");
const { record } = require("../utils/logs");
const recrut = require("../utils/recrutement");
const cards = require("../utils/mjCards");
const imageRepo = require("../database/mjCardRepository");

const TTL = 10e3; // 10 secondes : à jour, sans relire la base à chaque visiteur
const cache = new Map();
const TOKEN = /^[a-f0-9]{48}$/;
const INVITE = /^https:\/\/(discord\.gg|discord\.com\/invite)\/[\w-]{2,40}$/;
const NAMES = { jdr: "Liste des JDR sur un site", recrut: "Recrutements sur un site", streamers: "Streamers sur un site", mj: "Fiches des MJ sur un site", roles: "Rôles Discord pour le site" };

async function build(client, token) {
  const cfg = await repo.getListByToken(token);
  const guild = cfg && client.guilds.cache.get(cfg.guildId);
  if (!guild) return null;

  if (cfg.kind === "streamers") {
    const rows = await listStreamers(guild.id);
    return { kind: "streamers", streamers: rows.map(r => ({ login: r.login, name: r.displayName || r.login, ...publicState(guild.id, r.login) })) };
  }

  // noms et identifiants seulement, pour que le site propose les rôles par leur nom ; ni @everyone, ni les rôles des bots
  if (cfg.kind === "roles") {
    const roles = [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position);
    return { kind: "roles", roles: roles.map(r => ({ id: r.id, name: r.name })) };
  }

  // fiches remplies, et que le MJ accepte de montrer sur le site
  if (cfg.kind === "mj") {
    const list = (await cards.visible(guild)).filter(c => c.site);
    return { kind: "mj", mjs: await Promise.all(list.map(async c => ({
      id: crypto.createHash("sha256").update(`${token}:${c.userId}`).digest("hex").slice(0, 12), // repère pour les liens, sans donner l'identifiant Discord
      name: c.name, photo: cards.url(c.photo) || c.member.displayAvatarURL({ extension: "png", size: 256 }), text: await humanize(guild, c.text), main: c.main, co: c.co
    }))) };
  }

  const images = await imageRepo.getImages(guild.id);
  const [jdrs, profiles, styles, coMjs] = await Promise.all([getAllJdr(guild.id), getProfilesByGuild(guild.id), getStyles(guild.id), getCoMjsByJdr(guild.id)]);
  const name = async (id) => (guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null)))?.displayName;
  const base = async (j) => {
    const p = profiles.get(j.id);
    const style = styles.find(s => s.key === p?.style);
    return {
      id: j.id, name: j.name, image: cards.url(images.get(imageRepo.jdrKey(j.id))),
      style: style ? `${style.emoji} ${style.label}` : null,
      status: STATUS[p?.status] ? { key: p.status, ...STATUS[p.status] } : null,
      description: await humanize(guild, p?.description || ""),
      mj: cfg.showMj ? (await Promise.all([j.ownerId, ...(coMjs.get(j.id) || [])].map(name))).filter(Boolean) : []
    };
  };
  const sorted = [...jdrs].sort((a, b) => a.name.localeCompare(b.name, "fr"));

  if (cfg.kind === "recrut") {
    const open = await recrut.openFor(guild, null, sorted);
    return { kind: "recrut", invite: cfg.invite, jdrs: await Promise.all(open.map(async ({ jdr, slots }) => ({
      ...await base(jdr),
      apply: `${CFG.BASE_URL}/#/${guild.id}/recrut/ouverts/${encodeURIComponent(jdr.id)}`,
      slots: slots.map(({ name, places, used, free }) => ({ name, places, used, free }))
    }))) };
  }
  return { kind: "jdr", jdrs: await Promise.all(sorted.map(async j => {
    const p = profiles.get(j.id);
    return { ...await base(j), recruitment: RECRUIT[p?.recruitment] ? { key: p.recruitment, ...RECRUIT[p.recruitment] } : null, played: await played(j.id) };
  })) };
}

// routes publiques (lecture seule, affichables dans une iframe)
function publicRoutes(app, client) {
  app.get("/liste/:token", (req, res) => {
    res.removeHeader("X-Frame-Options");
    res.set("Content-Security-Policy",
      "default-src 'self'; img-src 'self' https://static-cdn.jtvnw.net https://cdn.discordapp.com; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors *; base-uri 'none'; form-action 'none'");
    res.set("Referrer-Policy", "no-referrer");
    res.sendFile(path.join(__dirname, "..", "..", "public", "liste.html"));
  });

  app.get("/liste/:token/data", async (req, res) => {
    const { token } = req.params;
    if (!TOKEN.test(token)) return res.status(400).json({ error: "Lien invalide" });
    res.set("Cache-Control", "no-store");
    try {
      let hit = cache.get(token);
      if (!hit || Date.now() - hit.at > TTL) {
        hit = { at: Date.now(), data: build(client, token) }; // promesse partagée par les visiteurs simultanés
        cache.set(token, hit);
      }
      const data = await hit.data;
      if (!data) {
        cache.delete(token); // lien inconnu : ne remplit pas la mémoire
        return res.status(404).json({ error: "Cette liste n’est pas disponible pour le moment" });
      }
      res.json(data);
    } catch (err) {
      cache.delete(token);
      console.log("[LISTE] erreur :", err.message);
      res.status(500).json({ error: "Liste momentanément indisponible" });
    }
  });
}

// réglages depuis le panel : réservés aux administrateurs
function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const shape = (c) => ({ enabled: !!c?.enabled, showMj: c ? !!c.showMj : true, invite: c?.invite || "", url: c?.enabled ? `${CFG.BASE_URL}/liste/${c.token}` : null });
  const check = (req, res, next) => {
    if (!req.access.admin) return res.status(403).json({ error: "Réservé aux administrateurs" });
    if (!Object.hasOwn(NAMES, req.params.kind)) return res.status(404).json({ error: "Liste inconnue" });
    next();
  };

  api.get("/guilds/:gid/site/:kind", guildCtx, check, wrap(async (req, res) => {
    res.json(shape(await repo.getList(req.guild.id, req.params.kind)));
  }));

  api.post("/guilds/:gid/site/:kind", guildCtx, check, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const { kind } = req.params;
    const { enabled, showMj, regenerate } = req.body || {};
    const invite = kind === "recrut" ? String(req.body?.invite || "").trim() : "";
    if (typeof enabled !== "boolean") return res.status(400).json({ error: "Demande invalide" });
    if (invite && !INVITE.test(invite)) return res.status(400).json({ error: "Lien d’invitation invalide (exemple : https://discord.gg/abcdef)" });

    const old = await repo.getList(req.guild.id, kind);
    const token = old && !regenerate ? old.token : crypto.randomBytes(24).toString("hex");
    await repo.saveList(req.guild.id, kind, { token, enabled, showMj: showMj === true, invite });
    cache.clear();
    record(req.guild, "config", { title: NAMES[kind], text: !enabled ? "🔕 Désactivée" : regenerate ? "✅ Nouveau lien créé" : old?.enabled ? "✅ Réglage enregistré" : "✅ Activée", userId: req.member.id, web: true });
    res.json(shape(await repo.getList(req.guild.id, kind)));
  }));
}

module.exports = { publicRoutes, apiRoutes, clear: () => cache.clear() };
