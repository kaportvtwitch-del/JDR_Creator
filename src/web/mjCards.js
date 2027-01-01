// Fiches des MJ et images des JDR depuis le panel
const express = require("express");
const repo = require("../database/mjCardRepository");
const cards = require("../utils/mjCards");
const { jpegSize } = require("../utils/welcomeImage");
const { record } = require("../utils/logs");
const { humanize } = require("./gateway");

// dimensions lues dans l'en-tête ; le panel a déjà réduit l'image, et retiré ses données cachées (lieu, appareil)
function read(b) {
  if (!Buffer.isBuffer(b)) return null;
  const png = b.length > 32 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && b.toString("latin1", 12, 16) === "IHDR";
  const s = png ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : jpegSize(b);
  return s && { type: png ? "png" : "jpg", w: s.width, h: s.height, image: b };
}
const validPhoto = (i) => i && i.type === "jpg" && i.w === i.h && i.w >= 64 && i.w <= 1024;
const validJdr = (i) => i && Math.min(i.w, i.h) >= 32 && Math.max(i.w, i.h) <= 1600 && Math.max(i.w / i.h, i.h / i.w) <= 6;

// adresse publique de chaque image, impossible à deviner ; une image changée prend une nouvelle adresse
function publicRoutes(app, limited) {
  app.get("/image/:file", async (req, res) => {
    const m = /^([a-f0-9]{32})\.(jpg|png)$/.exec(req.params.file);
    if (!m) return res.status(404).send("Image introuvable");
    if (limited(req.ip)) return res.status(429).send("Trop de requêtes, patiente un instant");
    try {
      const f = await repo.getFile(m[1]);
      if (!f) return res.status(404).send("Image introuvable");
      res.set({ "Cache-Control": "public, max-age=2592000, immutable", "Cross-Origin-Resource-Policy": "cross-origin" });
      res.type(f.type === "png" ? "image/png" : "image/jpeg").send(f.image);
    } catch (e) { console.log("[IMAGE]", e.message); res.status(500).send("Image momentanément indisponible"); }
  });
}

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const limit = (req, res, next) => (rateLimited(req.session.uid) ? res.status(429).json({ error: "Trop de requêtes, patiente un instant" }) : next());
  const raw = express.raw({ type: ["image/jpeg", "image/png"], limit: "2mb" });
  const admin = (req, res, next) => (req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" }));
  // sa propre fiche ; un gestionnaire peut aussi corriger celle d'un autre MJ
  const target = wrap(async (req, res, next) => {
    if (!req.access.mj) return res.status(403).json({ error: "Réservé aux MJ" });
    const id = String(req.query.user || req.body?.user || req.member.id);
    req.mjs = await cards.roster(req.guild);
    if (id !== req.member.id && !(req.access.staff && req.mjs.has(id))) return res.status(403).json({ error: "Tu ne peux modifier que ta fiche" });
    req.mj = id;
    next();
  });
  const note = (req, text) => record(req.guild, "profil", { title: "Fiche d’un MJ", text: req.mj === req.member.id ? text : `${text}\nFiche de <@${req.mj}>`, userId: req.member.id, web: true });
  const changed = (req) => cards.cardChanged(req.guild, req.mj).catch(e => console.log("[FICHE MJ]", e.message));

  const view = async (req) => {
    const { guild, mj } = req, [card, photo] = await Promise.all([repo.getCard(guild.id, mj), repo.getImage(repo.mjKey(guild.id, mj))]);
    const name = async (id) => (guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null)))?.displayName || "Membre parti";
    const games = req.mjs.get(mj) || { main: [], co: [] };
    return { user: mj, mine: mj === req.member.id, text: card?.text || "", site: card ? !!card.site : true, photo: photo?.path || null, max: cards.MAX.text, main: games.main, co: games.co, isMj: req.mjs.has(mj),
      mjs: req.access.staff ? (await Promise.all([...new Set([req.member.id, ...req.mjs.keys()])].map(async id => ({ id, name: await name(id) })))).sort((a, b) => a.name.localeCompare(b.name, "fr")) : [] };
  };

  api.get("/guilds/:gid/mj-card", guildCtx, target, wrap(async (req, res) => res.json(await view(req))));
  api.post("/guilds/:gid/mj-card", guildCtx, limit, target, wrap(async (req, res) => {
    const { action, text, site } = req.body || {}, key = repo.mjKey(req.guild.id, req.mj);
    let message;
    if (action === "nophoto") { await repo.deleteImage(key); message = "✅ Photo retirée"; note(req, "Photo retirée"); }
    else if (action === "save") {
      if (typeof text !== "string" || typeof site !== "boolean") return res.status(400).json({ error: "Demande invalide" });
      if (text.trim().length > cards.MAX.text) return res.status(400).json({ error: `Présentation trop longue : ${cards.MAX.text} caractères maximum` });
      await repo.saveCard(req.guild.id, req.mj, text.trim(), site);
      message = "✅ Fiche enregistrée"; note(req, text.trim() ? "Présentation enregistrée" : "Présentation vidée");
    } else return res.status(400).json({ error: "Action inconnue" });
    changed(req);
    res.json({ message, ...await view(req) });
  }));
  api.post("/guilds/:gid/mj-card/photo", guildCtx, limit, target, raw, wrap(async (req, res) => {
    const image = read(req.body);
    if (!validPhoto(image)) return res.status(400).json({ error: "Photo invalide" });
    await repo.saveImage(req.guild.id, repo.mjKey(req.guild.id, req.mj), image);
    note(req, "Photo changée"); changed(req);
    res.json({ message: "✅ Photo enregistrée", ...await view(req) });
  }));

  // ---------- image d'un JDR : mêmes droits que son profil ----------
  const jdrOf = (req, res, next) => {
    req.jdr = req.access.full.find(j => String(j.id) === String(req.query.jdr || ""));
    return req.jdr ? next() : res.status(403).json({ error: "JDR introuvable ou accès refusé" });
  };
  const done = (req, res, text, message) => {
    record(req.guild, "profil", { title: "Image d’un JDR", text: `**${req.jdr.name}** : ${text}`, userId: req.member.id, web: true });
    require("../utils/forum").syncJdrPost(req.guild, req.jdr);
    return repo.getImage(repo.jdrKey(req.jdr.id)).then(i => res.json({ message, image: i?.path || null }));
  };
  api.get("/guilds/:gid/jdr-image", guildCtx, jdrOf, wrap(async (req, res) => res.json({ image: (await repo.getImage(repo.jdrKey(req.jdr.id)))?.path || null })));
  api.post("/guilds/:gid/jdr-image", guildCtx, limit, jdrOf, raw, wrap(async (req, res) => {
    if (req.query.retirer) { await repo.deleteImage(repo.jdrKey(req.jdr.id)); return done(req, res, "image retirée", "✅ Image retirée"); }
    const image = read(req.body);
    if (!validJdr(image)) return res.status(400).json({ error: "Image invalide : elle est trop petite, ou trop étirée" });
    await repo.saveImage(req.guild.id, repo.jdrKey(req.jdr.id), image);
    return done(req, res, "image changée", "✅ Image enregistrée");
  }));

  // ---------- où publier les fiches (admins) ----------
  const settings = async (guild) => {
    const [cfg, { posted }, mjs, shown] = await Promise.all([cards.config(guild.id), repo.getSettings(guild.id), cards.roster(guild), cards.visible(guild)]);
    return { cfg, max: cards.MAX, total: mjs.size, ready: shown.map(c => c.name), thread: posted?.threadId ? `https://discord.com/channels/${guild.id}/${posted.threadId}` : null, intro: await humanize(guild, cfg.text) };
  };
  api.get("/guilds/:gid/mj-settings", guildCtx, admin, wrap(async (req, res) => res.json(await settings(req.guild))));
  api.post("/guilds/:gid/mj-settings", guildCtx, admin, limit, wrap(async (req, res) => {
    const r = await cards.saveSettings(req.guild, req.body);
    if (r.error) return res.status(400).json({ error: r.error });
    record(req.guild, "config", { title: "Fiches des MJ", text: r.message, userId: req.member.id, web: true });
    res.json({ message: r.message, ...await settings(req.guild) });
  }));
}

module.exports = { publicRoutes, apiRoutes };
