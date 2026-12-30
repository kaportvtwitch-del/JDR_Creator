// MJ › Accès aux salons : réservé aux MJ principaux et aux gestionnaires (comme le profil du JDR)
const access = require("../utils/channelAccess");
const { record } = require("../utils/logs");

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const find = (req, res, id) => {
    const jdr = req.access.full.find(j => String(j.id) === String(id));
    if (!jdr) res.status(403).json({ error: "Tu ne gères pas ce JDR" });
    return jdr;
  };
  api.get("/guilds/:gid/access", guildCtx, wrap(async (req, res) => {
    if (!req.query.jdr) return res.json({ jdrs: req.access.full.map(j => ({ id: String(j.id), name: j.name })) });
    const jdr = find(req, res, req.query.jdr);
    if (jdr) res.json(await access.view(req.guild, jdr));
  }));
  api.post("/guilds/:gid/access", guildCtx, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const jdr = find(req, res, req.body?.jdr);
    if (!jdr) return;
    const r = await access.save(req.guild, jdr, req.body);
    if (r.error) return res.status(400).json({ error: r.error });
    record(req.guild, "profil", { title: "Accès aux salons d’un JDR", text: r.isCategory ? r.message : `<#${req.body.target}>`, userId: req.member.id, web: true, jdr: jdr.name });
    res.json({ message: r.message, ...await access.view(req.guild, jdr) });
  }));
}

module.exports = { apiRoutes };
