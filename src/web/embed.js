const path = require("path");
const crypto = require("crypto");
const CFG = require("./config");
const { humanize } = require("./gateway");
const { getMonthSessions } = require("./weekData");
const repo = require("../database/embedRepository");
const ics = require("./ics");
const { record } = require("../utils/logs");

const TTL = 3600e3; // 1 heure
const cache = new Map();
const TOKEN = /^[a-f0-9]{48}$/;

async function build(client, token, year, month) {
  const cfg = await repo.getEmbedByToken(token);
  const guild = cfg && client.guilds.cache.get(cfg.guildId);
  if (!guild) return null;

  const data = await getMonthSessions(guild.id, year, month);
  if (!data) return null;

  const sessions = await Promise.all(data.sessions.map(async (s) => ({
    title: await humanize(guild, s.title),
    description: cfg.showDescriptions ? await humanize(guild, s.description) : "",
    startTs: s.startTs,
    durationMin: s.durationMin,
    jdrName: s.jdrName,
    groupName: s.groupName,
    ...(s.event ? { event: true, place: await humanize(guild, s.place) } : {})
  })));
  return { name: guild.name, sessions };
}

// routes publiques (lecture seule, affichables dans une iframe)
function publicRoutes(app, client) {
  icsRoutes(app, client);
  app.get("/embed/:token", (req, res) => {
    res.removeHeader("X-Frame-Options");
    res.set("Content-Security-Policy",
      "default-src 'self'; img-src 'self' https://cdn.discordapp.com; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors *; base-uri 'none'; form-action 'none'");
    res.set("Referrer-Policy", "no-referrer");
    res.sendFile(path.join(__dirname, "..", "..", "public", "embed.html"));
  });

  app.get("/embed/:token/data", async (req, res) => {
    try {
      const { token } = req.params;
      const year = Number(req.query.year), month = Number(req.query.month);
      const now = new Date();
      const offset = (year - now.getUTCFullYear()) * 12 + month - 1 - now.getUTCMonth();
      // un an autour d'aujourd'hui : évite de remplir le cache à l'infini
      if (!TOKEN.test(token) || !Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || Math.abs(offset) > 12) {
        return res.status(400).json({ error: "Demande invalide" });
      }

      const key = `${token}:${year}-${month}`;
      let hit = cache.get(key);
      if (!hit || Date.now() - hit.at > TTL) {
        const data = await build(client, token, year, month);
        if (!data) return res.status(404).json({ error: "Ce calendrier n’est plus disponible" });
        hit = { at: Date.now(), data };
        cache.set(key, hit);
      }
      res.set("Cache-Control", "no-store");
      res.json(hit.data);
    } catch (err) {
      console.log("[EMBED] erreur :", err.message);
      res.status(500).json({ error: "Calendrier momentanément indisponible" });
    }
  });
}

function icsRoutes(app, client) {
  const route = (suffix, send) => app.get(`/embed/:token/${suffix}`, async (req, res) => {
    try {
      const cfg = TOKEN.test(req.params.token) && await repo.getEmbedByToken(req.params.token);
      const guild = cfg && client.guilds.cache.get(cfg.guildId);
      if (!guild) return res.status(404).send("Calendrier indisponible");
      await send(req, res, guild, cfg);
    } catch (err) {
      console.log("[ICS] erreur :", err.message);
      res.status(500).send("Calendrier momentanément indisponible");
    }
  });
  route("filtres", async (req, res, guild) => res.json(await ics.filters(guild)));
  route("sessions.ics", async (req, res, guild, cfg) => {
    res.attachment("sessions-jdr.ics").type("text/calendar; charset=utf-8");
    res.send(await ics.calendar(guild, String(req.query.s || ""), !!cfg.showDescriptions));
  });
}

// réglages depuis le panel : réservés aux administrateurs
function apiRoutes(api, guildCtx, wrap) {
  const shape = (c) => c
    ? { enabled: true, showDescriptions: !!c.showDescriptions, url: `${CFG.BASE_URL}/embed/${c.token}` }
    : { enabled: false, showDescriptions: false };
  const adminOnly = (req, res, next) => (req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" }));

  // export agenda depuis le panel (tout membre connecté au panel)
  api.get("/guilds/:gid/ics/filtres", guildCtx, wrap(async (req, res) => {
    if (!req.access.week) return res.status(403).json({ error: "Accès refusé" });
    const cfg = await repo.getEmbed(req.guild.id);
    res.json({ jdrs: await ics.filters(req.guild, req.member), publicUrl: cfg ? `${CFG.BASE_URL}/embed/${cfg.token}/sessions.ics` : null });
  }));
  api.get("/guilds/:gid/ics/sessions.ics", guildCtx, wrap(async (req, res) => {
    if (!req.access.week) return res.status(403).json({ error: "Accès refusé" });
    const cfg = await repo.getEmbed(req.guild.id);
    res.attachment("sessions-jdr.ics").type("text/calendar; charset=utf-8");
    res.send(await ics.calendar(req.guild, String(req.query.s || ""), !!cfg?.showDescriptions, req.access.cm ? null : req.access.ownIds, req.member));
  }));

  api.get("/guilds/:gid/embed", guildCtx, adminOnly, wrap(async (req, res) => {
    res.json(shape(await repo.getEmbed(req.guild.id)));
  }));

  api.post("/guilds/:gid/embed", guildCtx, adminOnly, wrap(async (req, res) => {
    const { disable, regenerate, showDescriptions } = req.body || {};
    if (disable) {
      await repo.deleteEmbed(req.guild.id);
    } else {
      const old = await repo.getEmbed(req.guild.id);
      const token = old && !regenerate ? old.token : crypto.randomBytes(24).toString("hex");
      await repo.saveEmbed(req.guild.id, token, showDescriptions === true);
    }
    cache.clear();
    record(req.guild, "config", { title: "Calendrier public", text: disable ? "🔕 Lien désactivé" : regenerate ? "✅ Nouveau lien créé" : "✅ Réglage enregistré", userId: req.member.id, web: true });
    res.json(shape(await repo.getEmbed(req.guild.id)));
  }));
}

module.exports = { publicRoutes, apiRoutes, forget: () => cache.clear() };
