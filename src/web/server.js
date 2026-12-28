const sondage = require("../utils/sondage");
const presence = require("../utils/presence");
const journal = require("../utils/journal");
const notifyMj = require("../utils/notifyMj");
const roleMessage = require("../utils/roleMessage");
const messages = require("../utils/messages");
const recrut = require("../utils/recrutement");
const logs = require("../utils/logs");
const mjPerms = require("../utils/mjPerms");
const path = require("path");
const crypto = require("crypto");
const express = require("express");

const CFG = require("./config");
const S = require("./session");
const { MENUS, META, FIELDS } = require("./menus");
const { getAccess, visibleMenus, allowedCommands } = require("./access");
const G = require("./gateway");
const embed = require("./embed");
const siteLists = require("./siteLists");
const { getList } = require("../database/siteListRepository");
const contactRoute = require("./contact");
const { sessionName, nextNumber, played, isValid, INVALID } = require("../utils/sessionNumber");
const { getUpcomingSessions, getSession } = require("../database/sessionRepository");
const { getProfile } = require("../database/profileRepository");
const { getMonthSessions } = require("./weekData");
const { attachGroups } = require("../utils/groups");
const { listGroups, getGroupsByJdr } = require("../database/groupRepository");
const { getStyles } = require("../utils/styles");
const db = require("../database/mysql");
const { getGuild } = require("../database/guildRepository");
const { getCmRoles } = require("../database/sessionRepository");
const { getSpecRoles } = require("../database/specRepository");
const { getKindRoles, getCoMjs } = require("../database/accessRepository");
const { listStreamers } = require("../database/twitchRepository");
const { getAllJdr } = require("../database/jdrRepository");
const { getProfilesByGuild } = require("../database/profileRepository");

const DISCORD_API = "https://discord.com/api/v10";

const avatarUrl = (u) =>
  u.avatar
    ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`
    : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;

// ---------- valeurs déjà enregistrées, au format des champs du formulaire ----------
const parisInput = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

// timestamp -> "AAAA-MM-JJTHH:mm" (heure de Paris), format d'un champ datetime-local
function toDatetimeInput(ts) {
  const o = {};
  for (const p of parisInput.formatToParts(new Date(ts))) if (p.type !== "literal") o[p.type] = p.value;
  return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`;
}

// minutes -> "3h", "2h30", "45min" (formats acceptés par la commande)
function toDurationInput(min) {
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m}min`;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

// JDR proposés dans les listes selon la commande (profil, rappels, annonces : pas les MJ secondaires)
function jdrIdsFor(access, command) {
  const list = command.startsWith("jdr_mj2_") && command !== "jdr_mj2_list" ? access.owned
    : ["jdr_profil", "jdr_rappel", "jdr_annonce_salon"].includes(command) ? access.full
    : access.manageable;
  return new Set(list.map(j => j.id));
}

// petits limiteurs en mémoire : un simple compteur par clé, vidé à chaque nouvelle période (une minute par défaut)
function limiter(max, period = 60000) {
  let minute = 0;
  const hits = new Map();
  return (key) => {
    const now = Math.floor(Date.now() / period);
    if (now !== minute) { minute = now; hits.clear(); }
    const n = (hits.get(key) || 0) + 1;
    hits.set(key, n);
    return n > max;
  };
}
const rateLimited = limiter(60);    // écritures, par personne
const readLimited = limiter(240);   // lectures du panel, par personne
const publicLimited = limiter(300); // connexion et calendrier public, par adresse IP

// le panel ouvre avant que le bot soit connecté à Discord : on patiente quelques secondes plutôt que d'afficher « aucun serveur »
async function botReady(client, res) {
  for (let i = 0; i < 60 && !client.isReady(); i++) await new Promise(r => setTimeout(r, 250));
  if (client.isReady()) return true;
  res.status(503).json({ error: "Le bot démarre, réessaie dans quelques secondes" });
  return false;
}

const PANEL_PAGE = /^#\/\d{1,20}(\/[\w-]{1,40}){0,3}$/; // seulement une page du panel : jamais un autre site
const IMAGE = /\.(png|jpe?g|webp|gif|svg|ico)$/i;

module.exports = function startWeb(client) {
  if (!CFG.enabled) {
    console.log("[WEB] panel web désactivé (DISCORD_CLIENT_SECRET, WEB_SESSION_SECRET ou CLIENT_ID manquant)");
    return;
  }

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; " +
        "style-src 'self'; script-src 'self'; connect-src 'self'; " +
        "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    });
    if (CFG.SECURE) res.set("Strict-Transport-Security", "max-age=15552000");
    next();
  });

  app.use(["/auth", "/embed", "/liste"], (req, res, next) =>
    publicLimited(req.ip) ? res.status(429).send("Trop de requêtes, patiente un instant") : next());

  app.use(["/embed/:token/:data", "/liste/:token/:data"], async (req, res, next) => { if (await botReady(client, res)) next(); });

  app.use(express.json({ limit: "50kb" }));
  embed.publicRoutes(app, client);
  siteLists.publicRoutes(app, client);
  contactRoute(app, { limiter, baseUrl: CFG.BASE_URL });

  // ---------- structure du panel pour la page d'aide (publique : aucune donnée de serveur) ----------
  app.get("/help.json", (req, res) => {
    const command = (name) => ({
      name,
      label: META[name]?.label || name,
      description: client.commands.get(name)?.data.description || ""
    });
    res.json({
      menus: MENUS.map(m => ({
        ...m,
        sections: m.sections.map(s => ({ ...s, commands: s.commands.filter(c => !c.startsWith("__") && client.commands.has(c)).map(command) }))
      }))
    });
  });

  app.use(express.static(path.join(__dirname, "..", "..", "public"), {
    index: "index.html",
    extensions: ["html"], // /conditions, /confidentialite et /contact
    maxAge: 0,
    // les images changent rarement : une journée en cache ; le reste est revérifié à chaque visite
    setHeaders: (res, file) => { if (IMAGE.test(file)) res.set("Cache-Control", "public, max-age=86400"); }
  }));

  // ==================================================
  // CONNEXION DISCORD (OAuth2, scope « identify » seulement)
  // ==================================================
  const redirectUri = `${CFG.BASE_URL}/auth/callback`;

  app.get("/auth/login", (req, res) => {
    const state = crypto.randomBytes(16).toString("hex");
    S.setCookie(res, "jdr_oauth", state, 600);
    // page du panel à rouvrir après la connexion (lien « Je postule » d'un site)
    const next = String(req.query.vers || "");
    if (PANEL_PAGE.test(next)) S.setCookie(res, "jdr_next", next, 600); else S.clearCookie(res, "jdr_next");

    const url = new URL("https://discord.com/oauth2/authorize");
    url.search = new URLSearchParams({
      client_id: CFG.CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "identify",
      state,
      prompt: "none"
    }).toString();

    res.redirect(url.toString());
  });

  app.get("/auth/callback", async (req, res) => {
    const { code, state, error } = req.query;
    const expected = S.cookies(req).jdr_oauth;
    const saved = S.cookies(req).jdr_next || "";
    const next = PANEL_PAGE.test(saved) ? saved : "";
    S.clearCookie(res, "jdr_oauth");
    S.clearCookie(res, "jdr_next");

    if (error) return res.redirect(`/?erreur=refuse${next}`);
    if (!code || !state || !expected || state !== expected) return res.redirect(`/?erreur=etat${next}`);

    try {
      const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: CFG.CLIENT_ID,
          client_secret: CFG.CLIENT_SECRET,
          grant_type: "authorization_code",
          code: String(code),
          redirect_uri: redirectUri
        })
      });
      if (!tokenRes.ok) throw new Error(`jeton refusé (HTTP ${tokenRes.status})`);
      const token = await tokenRes.json();

      const meRes = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${token.access_token}` } });
      if (!meRes.ok) throw new Error(`profil refusé (HTTP ${meRes.status})`);
      const me = await meRes.json();

      // le jeton Discord n'est pas conservé : seule l'identité sert, les droits viennent du bot
      S.startSession(res, { id: me.id, name: me.global_name || me.username, avatar: avatarUrl(me) });
      return res.redirect(`/${next}`);
    } catch (err) {
      console.log("[WEB] connexion impossible :", err.message);
      return res.redirect(`/?erreur=connexion${next}`);
    }
  });

  // ==================================================
  // API
  // ==================================================
  const api = express.Router();

  // session obligatoire + protection CSRF (en-tête personnalisé + origine) sur les écritures
  api.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store"); // données personnelles : jamais gardées en cache
    const session = S.readSession(req);
    if (!session) return res.status(401).json({ error: "Non connecté" });

    if (req.method !== "GET") {
      const origin = req.headers.origin;
      if (req.headers["x-requested-with"] !== "jdr-panel" || (origin && origin !== CFG.BASE_URL)) {
        return res.status(403).json({ error: "Requête refusée" });
      }
    } else if (readLimited(session.uid)) {
      return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    }

    req.session = session;
    // une action du panel se voit tout de suite sur les listes affichées sur un site
    if (req.method !== "GET") res.on("finish", siteLists.clear);
    if (await botReady(client, res)) next();
  });

  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (err) {
      if (err instanceof G.UserError) return res.status(400).json({ error: err.message });
      console.log("[WEB] erreur API :", err);
      res.status(500).json({ error: "Erreur interne" });
    }
  };

  // charge le serveur + le membre : les droits sont ceux du membre sur Discord, calculés par le bot
  const guildCtx = wrap(async (req, res, next) => {
    const guild = client.guilds.cache.get(req.params.gid);
    if (!guild) return res.status(404).json({ error: "Serveur introuvable (le bot n’y est pas)" });

    const member = guild.members.cache.get(req.session.uid) || (await guild.members.fetch(req.session.uid).catch(() => null));
    if (!member) {
      // arrivé par « Je postule » depuis un site : on lui dit quel serveur rejoindre
      const site = await getList(guild.id, "recrut");
      return res.status(403).json({ error: "Tu n’es pas membre de ce serveur", join: site?.enabled ? { name: guild.name, invite: site.invite } : undefined });
    }

    req.guild = guild;
    req.member = member;
    req.access = await getAccess(guild, member);
    next();
  });

  api.get("/me", wrap(async (req, res) => {
    const guilds = (await Promise.all([...client.guilds.cache.values()].map(async g => {
      const member = g.members.cache.get(req.session.uid) || (await g.members.fetch(req.session.uid).catch(() => null));
      if (!member) return null;

      const a = await getAccess(g, member);
      return {
        id: g.id,
        name: g.name,
        icon: g.iconURL({ size: 128 }),
        badges: [a.admin && "Admin", a.staff && !a.admin && "Gestion", a.mj && "MJ", a.cm && "CM"].filter(Boolean)
      };
    }))).filter(Boolean);

    res.json({ user: { id: req.session.uid, name: req.session.name, avatar: req.session.avatar }, guilds });
  }));

  api.post("/logout", (req, res) => {
    S.clearCookie(res, S.SESSION_COOKIE);
    res.json({ ok: true });
  });

  // ---------- menus + formulaires + listes de choix ----------
  api.get("/guilds/:gid/context", guildCtx, wrap(async (req, res) => {
    const { guild, access } = req;
    const menus = visibleMenus(access);

    const commands = {};
    for (const name of allowedCommands(access)) {
      const cmd = client.commands.get(name);
      if (cmd) commands[name] = G.describeCommand(cmd);
    }
    if (access.staff) {
      const del = client.commands.get("jdr_delete");
      if (del) commands.jdr_delete = G.describeCommand(del);
    }

    res.json({
      guild: { id: guild.id, name: guild.name, icon: guild.iconURL({ size: 128 }) },
      access: { admin: access.admin, staff: access.staff, mj: access.mj, cm: access.cm },
      menus,
      commands,
      roles: access.mj ? G.listRoles(guild) : [],
      channels: access.mj ? G.listChannels(guild) : []
    });
  }));

  // ---------- JDR et sessions (vues spéciales) ----------
  api.get("/guilds/:gid/overview", guildCtx, wrap(async (req, res) => {
    const { guild, member, access } = req;
    const manageable = new Map(access.manageable.map(j => [j.id, j]));
    const mine = new Map(
      access.jdrs
        .filter(j => manageable.has(j.id) && !access.staff || member.roles.cache.has(j.playersRoleId) || member.roles.cache.has(j.mjRoleId) || j.ownerId === member.id)
        .map(j => [j.id, j])
    );

    const upcoming = await getUpcomingSessions(guild.id, Date.now());
    await attachGroups(upcoming);
    const shape = (s, jdr) => ({
      id: s.id, title: sessionName(s), description: s.description, startTs: s.startTs, durationMin: s.durationMin,
      jdrId: s.jdrId, jdrName: jdr?.name || "JDR supprimé", groupName: s.groupName || null
    });

    const ownerName = async (id) =>
      (guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null)))?.displayName || "—";

    res.json({
      jdrs: await Promise.all(access.manageable.map(async j => ({ id: j.id, name: j.name, ownerId: j.ownerId, ownerName: await ownerName(j.ownerId), canOwn: access.owned.some(o => o.id === j.id) }))),
      sessions: upcoming.filter(s => manageable.has(s.jdrId)).map(s => shape(s, manageable.get(s.jdrId))),
      mine: upcoming.filter(s => mine.has(s.jdrId)).slice(0, 15).map(s => shape(s, mine.get(s.jdrId)))
    });
  }));

  // ---------- calendrier « Semaine » : sessions de la grille d'un mois (gestionnaires, CM et MJ) ----------
  api.get("/guilds/:gid/week", guildCtx, wrap(async (req, res) => {
    if (!req.access.week) return res.status(403).json({ error: "Réservé aux gestionnaires, aux CM, aux MJ et aux joueurs" });

    const year = Number(req.query.year);
    const month = Number(req.query.month);
    if (!Number.isInteger(year) || year < 2024 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ error: "Mois invalide" });
    }

    // gestionnaires et CM : tout, descriptifs compris ; MJ : planning complet, descriptifs de leurs JDR seulement
    const ownIds = req.access.cm ? null : req.access.ownIds;
    const data = await getMonthSessions(req.guild.id, year, month, ownIds);
    if (!data) return res.status(400).json({ error: "Mois invalide" });

    res.json(data);
  }));

  // permissions des MJ (admin)
  api.get("/guilds/:gid/mjperms", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    const on = await mjPerms.getPerms(req.guild.id);
    res.json({ perms: mjPerms.LIST.map(([key, label]) => ({ key, label, on: on.includes(key) })) });
  }));
  api.post("/guilds/:gid/mjperms", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    if (!Array.isArray(req.body?.perms)) return res.status(400).json({ error: "Liste invalide" });
    await mjPerms.setPerms(req.guild.id, req.body.perms);
    res.json({ messages: await G.runCommand({ client, guild: req.guild, member: req.member, name: "jdr_mj_perms", input: {} }) });
  }));

  // joueur : ses sessions à venir (présence) et ses sondages de date
  api.get("/guilds/:gid/mes-sessions", guildCtx, wrap(async (req, res) => {
    const { guild, member, access } = req;
    if (!access.player) return res.status(403).json({ error: "Réservé aux joueurs" });
    const jdrs = new Map(access.players.map(j => [j.id, j]));
    const groups = await getGroupsByJdr(guild.id);
    const concerned = (x) => presence.canAnswer(member, jdrs.get(x.jdrId), x.groupId, groups.get(x.jdrId) || []);
    const groupName = (x) => (groups.get(x.jdrId) || []).find(g => g.id === Number(x.groupId))?.name || null;
    const name = async (id) => (guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null)))?.displayName || "Membre parti";
    const names = (ids) => Promise.all(ids.map(name));

    const sessions = (await getUpcomingSessions(guild.id, Date.now())).filter(s => jdrs.has(s.jdrId) && concerned(s)).slice(0, 30);
    const answers = await presence.answers(sessions.map(s => s.id));
    const polls = (await Promise.all(access.players.map(j => sondage.listOpen(guild.id, j.id)))).flat().filter(concerned);
    const shape = (x) => ({ id: x.id, title: sessionName(x), description: x.description, durationMin: x.durationMin, jdrName: jdrs.get(x.jdrId).name, groupName: groupName(x) });

    res.json({
      sessions: await Promise.all(sessions.map(async s => {
        const rows = answers.get(s.id); // absent = réponses désactivées par le MJ
        return { ...shape(s), startTs: s.startTs, mine: rows?.find(r => r.userId === member.id)?.status || null,
          choices: rows ? await Promise.all(presence.CHOICES.map(async ([key, icon, label]) => ({ key, icon, label, names: await names(rows.filter(r => r.status === key).map(r => r.userId)) }))) : null };
      })),
      polls: await Promise.all(polls.map(async p => ({ ...shape(p),
        dates: await Promise.all(p.dates.map(async d => ({ ts: d.ts, mine: d.users.includes(member.id), names: await names(d.users) }))) })))
    });
  }));
  api.post("/guilds/:gid/mes-sessions", guildCtx, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const { action, id, status, idx, on } = req.body || {};
    if (!Number.isInteger(id) || !["presence", "vote"].includes(action) || (action === "vote" && typeof on !== "boolean")) return res.status(400).json({ error: "Demande invalide" });
    const r = action === "presence" ? await presence.answer(req.guild, req.member, id, status) : await sondage.vote(req.guild, req.member, id, idx, on);
    if (r.error) return res.status(400).json({ error: r.error });
    // le message Discord suit, sans faire attendre le panel
    (action === "presence" ? presence.refreshMessages : sondage.refreshMessage)(req.guild, id);
    res.json({ message: r.text });
  }));

  // recrutements ouverts : voir et postuler
  api.get("/guilds/:gid/recrutements", guildCtx, wrap(async (req, res) => {
    if (!req.access.recrut) return res.status(403).json({ error: "Accès refusé" });
    const styles = await getStyles(req.guild.id);
    const list = await recrut.openFor(req.guild, req.member, req.access.jdrs);
    res.json({ jdrs: await Promise.all(list.map(async ({ jdr, profile, slots }) => {
      const style = styles.find(x => x.key === profile.style);
      return { id: jdr.id, name: jdr.name, description: await G.humanize(req.guild, profile.description || ""), style: style ? `${style.emoji} ${style.label}` : null,
        mj: (await req.guild.members.fetch(jdr.ownerId).catch(() => null))?.displayName || null, slots };
    })) });
  }));
  api.post("/guilds/:gid/recrutements", guildCtx, wrap(async (req, res) => {
    if (!req.access.recrut) return res.status(403).json({ error: "Accès refusé" });
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const { groupId, message } = req.body || {};
    const jdr = req.access.jdrs.find(j => j.id === req.body?.jdr);
    if (!jdr || !Number.isInteger(groupId)) return res.status(400).json({ error: "JDR introuvable" });
    if (typeof message !== "string" || message.length > 1000) return res.status(400).json({ error: "Message trop long (1000 caractères maximum)" });
    const r = await recrut.applyWeb(req.guild, req.member, jdr, groupId, message.trim());
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ message: r.text });
  }));

  // recrutement (MJ et MJ secondaires)
  api.get("/guilds/:gid/recrutement", guildCtx, wrap(async (req, res) => {
    const full = new Set(req.access.full.map(j => j.id));
    res.json({ jdrs: await Promise.all(req.access.manageable.map(async j => ({
      id: j.id, name: j.name, notify: await notifyMj.getChannel(`r:${j.id}`, req.member.id) || "",
      channels: [...req.guild.channels.cache.values()].filter(c => c.type === 0 && c.parentId === j.categoryId).map(c => ({ id: c.id, name: c.name })), 
      slots: await Promise.all((await recrut.state(j)).map(async s => ({ ...s,
        canToggle: s.id !== 0 || full.has(j.id),
        openedBy: s.openedBy ? (await req.guild.members.fetch(s.openedBy).catch(() => null))?.displayName || "Membre parti" : null }))),
      pending: await Promise.all((await recrut.pending(j.id)).map(async c => ({
        id: c.id, message: c.message, groupId: c.groupId, name: (await req.guild.members.fetch(c.userId).catch(() => null))?.displayName || "Membre parti" })))
    }))) });
  }));
  api.post("/guilds/:gid/recrutement", guildCtx, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const { action, groupId, places, id, open } = req.body || {};
    const jdr = req.access.manageable.find(j => j.id === req.body?.jdr);
    if (!jdr) return res.status(403).json({ error: "Accès refusé" });
    if (action === "notify") {
      const where = String(req.body.where || "");
      if (where && where !== "forum" && req.guild.channels.cache.get(where)?.parentId !== jdr.categoryId) return res.status(400).json({ error: "Salon hors de la catégorie du JDR" });
      await notifyMj.setChannel(`r:${jdr.id}`, req.member.id, where);
      return res.json({ messages: [{ content: "✅ Réglage enregistré" }] });
    }
    if (action === "toggle") {
      const slot = (await recrut.state(jdr)).find(s => s.id === Number(groupId));
      if (!slot) return res.status(400).json({ error: "Groupe introuvable" });
      if (!slot.id && !req.access.full.some(j => j.id === jdr.id)) return res.status(403).json({ error: "Réservé au MJ principal" });
      await recrut.setOpen(req.guild, jdr, slot.id, !!open, req.member.id, true);
      return res.json({ messages: [{ content: "✅ Recrutement mis à jour" }] });
    }
    if (action === "places") {
      const slot = (await recrut.slots(jdr)).find(s => s.id === Number(groupId));
      if (!slot || !Number.isInteger(places) || places < 0 || places > 99) return res.status(400).json({ error: "Nombre invalide (0 à 99)" });
      await recrut.setPlaces(jdr.id, slot.id, places);
      recrut.logPlaces(req.guild, jdr, slot, places, req.member.id, true);
      await require("../utils/forum").syncJdrPost(req.guild, jdr);
      return res.json({ messages: [{ content: "✅ Places enregistrées" }] });
    }
    if (!(await recrut.pending(jdr.id)).some(c => c.id === id)) return res.status(404).json({ error: "Candidature déjà traitée" });
    res.json({ messages: [{ content: await recrut.decide(req.guild, req.member, id, action === "ok", groupId, true) }] });
  }));

  // message des rôles à boutons (admin)
  api.get("/guilds/:gid/rolemsg", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    res.json(await roleMessage.state(req.guild));
  }));
  api.post("/guilds/:gid/rolemsg", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const action = req.body?.action;
    if (!["send", "edit", "delete"].includes(action)) return res.status(400).json({ error: "Action inconnue" });
    const message = action === "delete" ? await roleMessage.remove(req.guild) : await roleMessage.publish(req.guild, action, req.body);
    if (message.startsWith("✅")) logs.record(req.guild, "messages", { title: "Message des rôles", text: message, userId: req.member.id, web: true });
    res.json({ message });
  }));

  // journal de campagne (MJ et MJ secondaires)
  api.get("/guilds/:gid/journal", guildCtx, wrap(async (req, res) => {
    res.json({ jdrs: await Promise.all(req.access.manageable.map(async j => ({
      id: j.id, name: j.name, cfg: await journal.config(j.id), targets: await journal.targets(j.id), notify: await notifyMj.getChannel(j.id, req.member.id), entries: (await journal.entries(j.id)).map(e => ({ ...e, name: sessionName(e) })), played: await played(j.id),
      channels: [...req.guild.channels.cache.values()].filter(c => c.type === 0 && c.parentId === j.categoryId).map(c => ({ id: c.id, name: c.name }))
    }))) });
  }));
  api.post("/guilds/:gid/journal", guildCtx, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const b = req.body || {};
    const jdr = req.access.manageable.find(j => j.id === b.jdr);
    if (!jdr) return res.status(403).json({ error: "Accès refusé" });
    if (b.action === "cfg") {
      if (b.channelId && req.guild.channels.cache.get(b.channelId)?.parentId !== jdr.categoryId) return res.status(400).json({ error: "Salon hors de la catégorie du JDR" });
      if (b.notify && req.guild.channels.cache.get(b.notify)?.parentId !== jdr.categoryId) return res.status(400).json({ error: "Salon hors de la catégorie du JDR" });
      await journal.setConfig(jdr.id, b.channelId, b.reminder);
      if (Array.isArray(b.off)) await journal.setTargets(jdr.id, b.off);
      await notifyMj.setChannel(jdr.id, req.member.id, b.notify);
      journal.log(req.guild, jdr, null, "Réglages du journal", req.member.id, true);
      return res.json({ message: "✅ Réglages enregistrés" });
    }
    let e = b.id ? await journal.entry(Number(b.id)) : null;
    if (b.id && (!e || e.jdrId !== jdr.id)) return res.status(404).json({ error: "Résumé introuvable" });
    if (b.action === "delete" && e) { await journal.remove(req.guild, e); journal.log(req.guild, jdr, e, "Résumé supprimé", req.member.id, true); return res.json({ message: "✅ Résumé supprimé" }); }
    if (!String(b.title || "").trim() || !String(b.summary || "").trim()) return res.status(400).json({ error: "Titre et résumé obligatoires" });
    // null : aucun choix proposé (JDR sans groupe) ; 0 : tous les joueurs
    const groupId = Number(b.groupId) || null;
    if (groupId && groupId !== e?.groupId && !(await listGroups(jdr.id)).some(g => g.id === groupId)) return res.status(400).json({ error: "Groupe introuvable" });
    const num = b.num === "" || b.num === null || b.num === undefined ? null : Number(b.num);
    if (num !== null && !isValid(num)) return res.status(400).json({ error: INVALID.slice(2) });
    const id = e ? e.id : await journal.create(req.guild.id, jdr.id, groupId, num);
    await journal.setNum(id, num);
    if (b.groupId !== null && b.groupId !== undefined) await journal.setGroup(id, groupId);
    await journal.save(id, { title: b.title, summary: b.summary, note: String(b.note || "").slice(0, 1000), authorId: e?.authorId ? null : req.member.id });
    await journal.publish(req.guild, jdr, id);
    journal.log(req.guild, jdr, await journal.entry(id), e ? "Résumé modifié" : "Résumé publié", req.member.id, true);
    res.json({ message: "✅ Résumé publié" });
  }));

  // journal en lecture : joueurs (leurs JDR et groupes), MJ (leurs JDR), CM et plus (tout) ; jamais la note privée
  api.get("/guilds/:gid/journal-lecture", guildCtx, wrap(async (req, res) => {
    if (!req.access.week) return res.status(403).json({ error: "Accès refusé" });
    const mine = new Set(req.access.manageable.map(j => j.id));
    const list = [];
    const allGroups = await getGroupsByJdr(req.guild.id);
    for (const j of req.access.jdrs) {
      const full = req.access.cm || mine.has(j.id);
      if (!full && !req.member.roles.cache.has(j.playersRoleId)) continue;
      const groups = allGroups.get(j.id) || [];
      const entries = (await journal.entries(j.id)).filter(e => e.status === "published" &&
        (full || !e.groupId || groups.some(g => g.id === e.groupId && g.members.includes(req.member.id))));
      list.push({ id: j.id, name: j.name, entries: entries.map(e => ({
        title: sessionName(e), summary: e.summary, startTs: Number(e.startTs), group: groups.find(g => g.id === e.groupId)?.name || null })) });
    }
    res.json({ jdrs: list });
  }));

  // messages du bot (admin)
  api.get("/guilds/:gid/messages", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    const { roles, channels } = await roleMessage.state(req.guild);
    res.json({ messages: await messages.list(req.guild.id), roles, channels });
  }));
  api.post("/guilds/:gid/messages", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    const b = req.body || {};
    if (!["save", "send", "unpublish", "delete"].includes(b.action)) return res.status(400).json({ error: "Action inconnue" });
    console.log(`[MESSAGE] ${b.action} par ${req.member.id} (${req.guild.id})`);
    const name = String(b.name || "").trim().slice(0, 80) || `#${Number(b.id) || 0}`;
    const r = b.action === "save" ? await messages.save(req.guild, b)
      : b.action === "send" ? await messages.send(req.guild, b)
        : await messages.remove(req.guild, b.id, b.action === "delete");
    if (r.message.startsWith("✅")) logs.record(req.guild, "messages", { title: "Message du bot", text: `**${name}**\n${r.message}`, userId: req.member.id, web: true });
    res.json(r);
  }));

  // logs : salon et rubriques (admin)
  api.get("/guilds/:gid/logs", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    res.json(await logs.state(req.guild));
  }));
  api.post("/guilds/:gid/logs", guildCtx, wrap(async (req, res) => {
    if (!req.access.admin) return res.status(403).json({ error: "Admin uniquement" });
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });
    res.json({ message: await logs.save(req.guild, req.member.id, req.body || {}) });
  }));

  // ---------- lancer une commande ----------
  api.post("/guilds/:gid/run", guildCtx, wrap(async (req, res) => {
    if (rateLimited(req.session.uid)) return res.status(429).json({ error: "Trop de requêtes, patiente un instant" });

    const name = String(req.body?.command || "");
    const allowed = allowedCommands(req.access);
    if (req.access.staff) allowed.add("jdr_delete");

    if (!allowed.has(name)) return res.status(403).json({ error: "Commande non autorisée" });

    const messages = await G.runCommand({
      client,
      guild: req.guild,
      member: req.member,
      name,
      input: req.body?.values || {}
    });

    res.json({ messages });
  }));

  // ---------- autocomplétion (JDR, styles, streamers, sessions) ----------
  api.get("/guilds/:gid/autocomplete", guildCtx, wrap(async (req, res) => {
    const name = String(req.query.command || "");
    const option = String(req.query.option || "");
    const q = String(req.query.q || "").slice(0, 100);

    if (!allowedCommands(req.access).has(name) && !(req.access.staff && name === "jdr_delete")) {
      return res.status(403).json({ error: "Commande non autorisée" });
    }

    // sessions : liste #id — date — titre
    if (FIELDS[name]?.[option]?.kind === "session") {
      const manageable = new Map(req.access.manageable.map(j => [j.id, j]));
      const found = (await getUpcomingSessions(req.guild.id, Date.now()))
        .filter(s => manageable.has(s.jdrId))
        .filter(s => !q || `${s.id} ${sessionName(s)} ${manageable.get(s.jdrId).name}`.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 25);
      await attachGroups(found);

      const list = found.map(s => ({
        name: `#${s.id} · ${new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(s.startTs))} · ${sessionName(s)} (${manageable.get(s.jdrId).name}${s.groupName ? ` · ${s.groupName}` : ""})`.slice(0, 100),
        value: String(s.id)
      }));
      return res.json({ choices: list });
    }

    const choices = await G.autocomplete({
      client,
      guild: req.guild,
      member: req.member,
      name,
      option,
      q,
      manageableIds: jdrIdsFor(req.access, name),
      ctx: { jdr: String(req.query.ctx_jdr || "").slice(0, 40), id: String(req.query.ctx_id || "").slice(0, 20) }
    });

    res.json({ choices });
  }));

  // ---------- pré-remplissage des formulaires de modification ----------
  // Renvoie ce qui est déjà enregistré (profil d'un JDR, session) ; seuls les JDR que la personne peut gérer sont lisibles.
  api.get("/guilds/:gid/prefill", guildCtx, wrap(async (req, res) => {
    const name = String(req.query.command || "");
    const key = String(req.query.key || "");

    if (!allowedCommands(req.access).has(name)) return res.status(403).json({ error: "Commande non autorisée" });

    const manageable = new Map(req.access.manageable.map(j => [String(j.id), j]));

    if (name === "jdr_profil") {
      const jdr = req.access.full.find(j => String(j.id) === key);
      if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });

      const profile = await getProfile(jdr.id);
      const style = (await getStyles(req.guild.id)).find(x => x.key === profile?.style);

      return res.json({
        values: {
          style: style ? { value: style.key, label: `${style.emoji} ${style.label}` } : null,
          statut: profile?.status || "none",
          recrutement: profile?.recruitment || "none",
          description: profile?.description || ""
        }
      });
    }

    if (name === "jdr_session_edit") {
      const session = await getSession(req.guild.id, Number(key));
      if (!session || !manageable.has(String(session.jdrId))) {
        return res.status(404).json({ error: "Session introuvable ou accès refusé" });
      }

      const groups = await listGroups(session.jdrId);
      const g = session.groupId != null ? groups.find(x => x.id === session.groupId) : null;
      const groupe = groups.length
        ? (g ? { value: String(g.id), label: `👥 ${g.name}` } : { value: "all", label: "👥 Tous les joueurs" })
        : null;

      return res.json({
        values: {
          titre: session.title || "",
          numero: session.num ?? "",
          date: toDatetimeInput(session.startTs),
          duree: toDurationInput(session.durationMin),
          description: session.description || "",
          groupe
        }
      });
    }

    res.json({ values: {} });
  }));

  // ---------- n° proposé pour la prochaine session (null : il faut d'abord choisir le groupe) ----------
  api.get("/guilds/:gid/next-number", guildCtx, wrap(async (req, res) => {
    const jdr = req.access.manageable.find(j => String(j.id) === String(req.query.jdr));
    if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });
    const groups = await listGroups(jdr.id), group = String(req.query.group || "");
    if (groups.length && group !== "all" && !groups.some(g => String(g.id) === group)) return res.json({ next: null });
    res.json({ next: await nextNumber(jdr.id, groups.length && group !== "all" ? Number(group) : null) });
  }));

  // ---------- listes affichées en tableaux (joueurs d'un JDR, styles, rôles, streamers) ----------
  // Lecture seule : chaque liste exige le droit d'utiliser la commande « liste » correspondante.
  const TABLE_NEEDS = {
    players: "jdr_joueur_list", styles: "jdr_style_liste", gestion: "jdr_gestion_list",
    cm: "jdr_cm_list", spec: "jdr_spec_list", staff: "jdr_staff_list", modo: "jdr_modo_list", mjrole: "jdr_mjrole_list", comj: "jdr_mj2_list", streamers: "jdr_twitch_liste", groups: "jdr_groupe_list", sondages: "jdr_sondage_valider"
  };

  api.get("/guilds/:gid/table", guildCtx, wrap(async (req, res) => {
    const name = String(req.query.name || "");
    const need = TABLE_NEEDS[name];
    if (!need || !allowedCommands(req.access).has(need)) return res.status(403).json({ error: "Liste non autorisée" });

    const { guild, access } = req;
    const roleRows = (ids) => (ids || []).map(id => {
      const r = guild.roles.cache.get(String(id));
      return { id: String(id), name: r ? r.name : "Rôle supprimé", color: r && r.color ? r.hexColor : null };
    });

    if (name === "players") {
      const jdr = access.manageable.find(j => String(j.id) === String(req.query.jdr));
      if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });

      const [rows] = await db.execute("SELECT userId FROM jdr_players WHERE jdrId = ?", [jdr.id]);
      const list = await Promise.all(rows.map(async r => {
        const m = guild.members.cache.get(r.userId) || (await guild.members.fetch(r.userId).catch(() => null));
        return {
          id: r.userId,
          name: m ? m.displayName : "Membre parti du serveur",
          username: m ? m.user.username : null,
          avatar: m ? m.displayAvatarURL({ size: 64 }) : null
        };
      }));
      return res.json({ rows: list.sort((a, b) => a.name.localeCompare(b.name, "fr")) });
    }

    if (name === "sondages") {
      const jdr = access.manageable.find(j => String(j.id) === String(req.query.jdr));
      if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });
      const groups = await listGroups(jdr.id);
      const nameOf = async (id) => (guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null)))?.displayName || "Membre parti";
      const polls = await sondage.listOpen(guild.id, jdr.id);
      return res.json({ rows: await Promise.all(polls.map(async p => ({
        id: p.id, title: sessionName(p), durationMin: p.durationMin,
        groupName: groups.find(g => g.id === Number(p.groupId))?.name || null,
        dates: await Promise.all(p.dates.map(async d => ({ ts: d.ts, names: await Promise.all(d.users.map(nameOf)) })))
      }))) });
    }

    if (name === "groups") {
      const jdr = access.manageable.find(j => String(j.id) === String(req.query.jdr));
      if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });

      const groups = await listGroups(jdr.id);
      const rows = await Promise.all(groups.map(async g => ({
        id: String(g.id),
        name: g.name,
        hasText: !!g.textChannelId,
        hasVoice: !!g.voiceChannelId,
        hasThread: !!g.threadId,
        threadLinked: g.threadLinked,
        members: (await Promise.all(g.members.map(async uid => {
          const m = guild.members.cache.get(uid) || (await guild.members.fetch(uid).catch(() => null));
          return { id: uid, name: m ? m.displayName : "Membre parti", left: !m };
        }))).sort((a, b) => a.name.localeCompare(b.name, "fr"))
      })));
      return res.json({ rows });
    }

    if (name === "comj") {
      const jdr = access.owned.find(j => String(j.id) === String(req.query.jdr));
      if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });

      const rows = await Promise.all((await getCoMjs(jdr.id)).map(async id => {
        const m = guild.members.cache.get(id) || (await guild.members.fetch(id).catch(() => null));
        return {
          id,
          name: m ? m.displayName : "Membre parti du serveur",
          username: m ? m.user.username : null,
          avatar: m ? m.displayAvatarURL({ size: 64 }) : null
        };
      }));
      return res.json({ rows });
    }

    if (name === "styles") {
      const [styles, jdrs, profiles] = await Promise.all([getStyles(guild.id), getAllJdr(guild.id), getProfilesByGuild(guild.id)]);
      const counts = new Map();
      for (const j of jdrs) {
        const key = profiles.get(j.id)?.style;
        if (styles.some(x => x.key === key)) counts.set(key, (counts.get(key) || 0) + 1);
      }
      return res.json({ rows: styles.map(x => ({ key: x.key, emoji: x.emoji, label: x.label, count: counts.get(x.key) || 0 })) });
    }

    if (name === "gestion") {
      const g = await getGuild(guild.id);
      let ids = g.allowedRoles;
      if (typeof ids === "string") { try { ids = JSON.parse(ids); } catch { ids = []; } }
      return res.json({ rows: roleRows(ids) });
    }
    if (name === "staff" || name === "modo" || name === "mjrole") return res.json({ rows: roleRows(await getKindRoles(guild.id, name)) });
    if (name === "cm") return res.json({ rows: roleRows(await getCmRoles(guild.id)) });
    if (name === "spec") return res.json({ rows: roleRows(await getSpecRoles(guild.id)) });

    // streamers
    const rows = await listStreamers(guild.id);
    res.json({ rows: rows.map(r => ({ login: r.login, displayName: r.displayName || r.login })) });
  }));

  // ---------- recherche de membres (joueur, propriétaire…) ----------
  api.get("/guilds/:gid/members", guildCtx, wrap(async (req, res) => {
    if (!req.access.mj) return res.status(403).json({ error: "Accès refusé" });
    res.json({ members: await G.searchMembers(req.guild, req.query.q) });
  }));

  // ---------- réglages actuels (salons, rôle, terme) affichés par le panel ----------
  api.get("/guilds/:gid/settings", guildCtx, wrap(async (req, res) => {
    const { access, guild } = req;
    if (!access.staff) return res.status(403).json({ error: "Réservé aux gestionnaires" });
    const { getGuildSettings } = require("../database/guildSettingsRepository");
    const s = await getGuildSettings(guild.id);
    const out = { general: s.generalChannelId, twitchRole: s.twitchRoleId, sessionRole: s.sessionRoleId, recrutRole: await recrut.getRole(req.guild.id), socialRole: s.socialRoleId, term: s.twitchTerm };
    if (access.admin) {
      const { getCalendar } = require("../database/sessionRepository");
      const { getListMessage } = require("../database/profileRepository");
      out.calendar = (await getCalendar(guild.id))?.channelId || null;
      out.list = (await getListMessage(guild.id))?.channelId || null;
      out.forum = s.forumChannelId || null;
      const { getPlanning } = require("../database/planningRepository");
      out.planning = await getPlanning(guild.id);
    }
    res.json(out);
  }));

  // ---------- réglages d'un JDR (profil, rappels, salon d'annonces) : MJ complets et gestionnaires ----------
  api.get("/guilds/:gid/jdr-settings", guildCtx, wrap(async (req, res) => {
    const { access, guild } = req;
    const jdrs = access.full.map(j => ({ id: String(j.id), name: j.name }));
    const id = String(req.query.jdr || "") || (jdrs.length === 1 ? jdrs[0].id : "");
    if (!id) return res.json({ jdrs, jdr: "" });

    const jdr = access.full.find(j => String(j.id) === id);
    if (!jdr) return res.status(404).json({ error: "JDR introuvable ou accès refusé" });

    const { getSettings } = require("../database/sessionRepository");
    const { getStyles } = require("../utils/styles");
    const profile = await getProfile(jdr.id);
    const settings = await getSettings(jdr.id);

    res.json({
      jdrs, jdr: id,
      style: profile?.style || "",
      statut: profile?.status || "",
      recrutement: profile?.recruitment || "",
      description: profile?.description || "",
      etat: !settings || Number(settings.reminderEnabled) !== 0 ? "on" : "off",
      salon: settings?.announceChannelId || "",
      played: (await played(jdr.id)).map(({ name, n }) => ({ name, n })),
      styles: (await getStyles(guild.id)).map(s => ({ value: s.key, label: `${s.emoji} ${s.label}` })),
      // un MJ ne peut choisir qu'un salon de la catégorie de son JDR
      salons: [...guild.channels.cache.values()]
        .filter(c => c.type === 0 && (access.staff || c.parentId === jdr.categoryId))
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map(c => ({ value: c.id, label: `#${c.name}`, group: c.parent?.name || "Sans catégorie" }))
    });
  }));

  embed.apiRoutes(api, guildCtx, wrap);
  siteLists.apiRoutes(api, guildCtx, wrap, rateLimited);
  require("./rss").apiRoutes(api, guildCtx, wrap, rateLimited);
  require("./transfer").apiRoutes(api, guildCtx, wrap, rateLimited);

  app.use("/api", api);
  app.use("/api", (req, res) => res.status(404).json({ error: "Introuvable" }));

  // dernier recours : jamais de trace technique envoyée au navigateur (JSON illisible, adresse mal encodée…)
  app.use((err, req, res, next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.log("[WEB] erreur :", err);
    if (res.headersSent) return next(err);
    res.status(status).json({ error: status === 500 ? "Erreur interne" : "Requête invalide" });
  });

  app.listen(CFG.PORT, () => console.log(`[WEB] panel web en ligne sur le port ${CFG.PORT} (${CFG.BASE_URL})`));
};
