// Accueil et départs depuis le panel (admins) : réglages, image de fond, aperçu et essais
const express = require("express");
const { PermissionFlagsBits: P } = require("discord.js");
const repo = require("../database/welcomeRepository");
const welcome = require("../utils/welcome");
const image = require("../utils/welcomeImage");
const { record } = require("../utils/logs");

const kindOf = (v) => (v === "bye" ? "bye" : "hi"), NAMES = { hi: "Arrivée", bye: "Départ" };

async function view(guild) {
  const cfg = await welcome.config(guild), everyone = guild.roles.everyone;
  return { cfg, max: welcome.MAX, images: image.available(), background: !!await repo.getBackground(guild.id), byeBackground: !!await repo.getBackground(guild.id, "bye"), size: [image.W, image.H],
    hidden: guild.channels.cache.filter(c => [0, 5].includes(c.type) && !c.permissionsFor(everyone)?.has(P.ViewChannel)).map(c => c.id) }; // salons qu'un nouveau membre ne voit pas
}

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const admin = (req, res, next) => req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" });
  const limit = (req, res, next) => rateLimited(req.session.uid) ? res.status(429).json({ error: "Trop de requêtes, patiente un instant" }) : next();

  api.get("/guilds/:gid/welcome", guildCtx, admin, wrap(async (req, res) => res.json(await view(req.guild))));
  api.post("/guilds/:gid/welcome", guildCtx, admin, limit, wrap(async (req, res) => {
    const { action, cfg } = req.body || {}, kind = kindOf(req.body?.kind);
    if (action === "preview") {
      const file = await welcome.render(req.member, welcome.clean(req.guild, cfg), kind);
      return file ? res.json({ image: `data:image/jpeg;base64,${file.toString("base64")}` }) : res.status(400).json({ error: "Aperçu impossible pour l’instant" });
    }
    if (action === "nobg") {
      await repo.deleteBackground(req.guild.id, kind);
      record(req.guild, "config", { title: "Accueil et départs", text: `${NAMES[kind]} : image de fond d’origine remise`, userId: req.member.id, web: true });
      return res.json({ message: "✅ Fond d’origine remis", ...await view(req.guild) });
    }
    if (action !== "save" && action !== "test") return res.status(400).json({ error: "Action inconnue" });
    let r;
    try { r = action === "save" ? await welcome.save(req.guild, cfg) : await welcome.test(req.guild, req.member, cfg, kind); }
    catch (e) {
      if (!(e.status >= 400 && e.status < 500)) throw e;
      console.log("[ACCUEIL]", e.message);
      return res.status(400).json({ error: "Discord a refusé le message : vérifie les droits du bot dans ce salon" });
    }
    if (r.error) return res.status(400).json({ error: r.error });
    if (action === "save") record(req.guild, "config", { title: "Accueil et départs", text: r.message, userId: req.member.id, web: true });
    res.json({ message: r.message });
  }));
  api.post("/guilds/:gid/welcome/background", guildCtx, admin, limit, express.raw({ type: "image/jpeg", limit: "2mb" }), wrap(async (req, res) => {
    if (!image.validBackground(req.body)) return res.status(400).json({ error: "Image invalide" });
    const kind = kindOf(req.query.kind);
    await repo.saveBackground(req.guild.id, req.body, kind);
    record(req.guild, "config", { title: "Accueil et départs", text: `${NAMES[kind]} : image de fond changée`, userId: req.member.id, web: true });
    res.json({ message: "✅ Image de fond enregistrée" });
  }));
}

module.exports = { apiRoutes };
