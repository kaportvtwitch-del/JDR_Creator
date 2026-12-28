// Admin › Transfert du serveur : réservé aux administrateurs Discord, vérifié à chaque requête
const transfer = require("../utils/transfer");
const { UserError } = require("./gateway");

function apiRoutes(api, guildCtx, wrap, rateLimited) {
  const admin = (req, res, next) => (req.access.admin ? next() : res.status(403).json({ error: "Réservé aux administrateurs" }));
  const run = (fn) => wrap(async (req, res) => {
    try { res.json(await fn(req)); } catch (err) {
      if (err instanceof transfer.PlanError) throw new UserError(err.message);
      throw err;
    }
  });

  api.get("/guilds/:gid/transfert", guildCtx, admin, run((req) => transfer.state(req.guild)));
  api.get("/guilds/:gid/transfert/suivi", guildCtx, admin, run(async (req) => ({ transfer: await transfer.summary(req.guild) })));

  api.post("/guilds/:gid/transfert", guildCtx, admin, (req, res, next) => (rateLimited(req.session.uid)
    ? res.status(429).json({ error: "Trop de requêtes, patiente un instant" }) : next()), run(async (req) => {
    const { action, plan, confirmed } = req.body || {};
    if (action === "preview") {
      const { plan: _, ...result } = await transfer.compile(req.guild, req.member, plan);
      return result;
    }
    if (action === "start") await transfer.start(req.guild, req.member, plan, confirmed);
    else if (action === "resume") await transfer.resume(req.guild, req.member);
    else if (action === "undo") await transfer.undo(req.guild, req.member);
    else if (action === "stop") transfer.stop(req.guild);
    else throw new UserError("Action inconnue");
    return { transfer: await transfer.summary(req.guild) };
  }));
}

module.exports = { apiRoutes };
