// ==================================================
// Transfert d'un serveur existant (Admin › Transfert du serveur, panel web uniquement)
// Ancien rôle -> nouveau rôle, joueurs / MJ d'un JDR ou groupe, ou suppression.
// cleanup : une fois le nouveau rôle reçu, l'ancien est retiré, puis supprimé quand plus personne n'en a besoin (tout est noté pour pouvoir annuler).
//   compile() : vérifie la configuration et calcule ce qui va changer (aucune modification)
//   start() / resume() / stop() / undo() : travail en arrière-plan, repris tout seul après un redémarrage
// ==================================================
const { PermissionsBitField } = require("discord.js");
const db = require("../database/mysql");
const repo = require("../database/transferRepository");
const { getAllJdr } = require("../database/jdrRepository");
const { getGuild } = require("../database/guildRepository");
const { getGuildSettings, setTwitchRole, setSessionRole, setSocialRole } = require("../database/guildSettingsRepository");
const { getCmRoles } = require("../database/sessionRepository");
const { getSpecRoles } = require("../database/specRepository");
const { getKindRoles } = require("../database/accessRepository");
const events = require("../database/eventRepository");
const messages = require("./messages");
const { listGroups, addMember, removeMember } = require("../database/groupRepository");
const { giveGroupRole, ensureGroupRole, joinGroupThread, leaveGroupThread } = require("./groupRoles");
const { refreshMjRole } = require("./mjRole");
const { getRole: getRecrutRole, setRole: setRecrutRole } = require("./recrutement");
const { DANGER, reservedRoles } = require("./safeRoles");
const { syncJdrPost } = require("./forum");
const { isAdmin } = require("./permissions");
const { record } = require("./logs");

const REASON = "Transfert du serveur (panel)";
const CATEGORY = 4;
const MAX_ERRORS = 60;

// fonction d'un rôle dans le bot : libellé, commande qui l'ajoute, celle qui le retire, rôles actuels
// single : un seul rôle possible, l'ancien réglage est remis en cas d'annulation
const PERMS_FR = { Administrator: "Administrateur", ManageGuild: "Gérer le serveur", ManageRoles: "Gérer les rôles", ManageChannels: "Gérer les salons", ManageMessages: "Gérer les messages", ManageWebhooks: "Gérer les webhooks", KickMembers: "Expulser", BanMembers: "Bannir", ModerateMembers: "Exclure temporairement", MentionEveryone: "Mentionner tout le monde", ManageNicknames: "Gérer les pseudos", ViewAuditLog: "Voir les logs du serveur", ManageThreads: "Gérer les fils", MoveMembers: "Déplacer des membres", MuteMembers: "Rendre muet", DeafenMembers: "Mettre en sourdine", ManageEvents: "Gérer les événements", ManageGuildExpressions: "Gérer les émojis", ViewGuildInsights: "Voir les statistiques" };
const FUNCTIONS = {
  gestion: { label: "Gestionnaire", add: "jdr_gestion_add", del: "jdr_gestion_del", power: true, list: async (g) => (await getGuild(g)).allowedRoles },
  staff: { label: "Staff", add: "jdr_staff_add", del: "jdr_staff_del", power: true, list: (g) => getKindRoles(g, "staff") },
  modo: { label: "Modérateur", add: "jdr_modo_add", del: "jdr_modo_del", power: true, list: (g) => getKindRoles(g, "modo") },
  cm: { label: "CM", add: "jdr_cm_add", del: "jdr_cm_del", power: true, list: getCmRoles },
  spec: { label: "Spectateur", add: "jdr_spec_add", del: "jdr_spec_del", list: getSpecRoles },
  live: { label: "Notifié : live Twitch", add: "jdr_notification_twitch", single: setTwitchRole, list: async (g) => [(await getGuildSettings(g)).twitchRoleId].filter(Boolean) },
  session: { label: "Notifié : début de session", add: "jdr_notification_session", single: setSessionRole, list: async (g) => [(await getGuildSettings(g)).sessionRoleId].filter(Boolean) },
  recrut: { label: "Notifié : recrutement", add: "jdr_notification_recrutement", single: setRecrutRole, list: async (g) => [await getRecrutRole(g)].filter(Boolean) },
  social: { label: "Notifié : réseaux sociaux", single: setSocialRole, list: async (g) => [(await getGuildSettings(g)).socialRoleId].filter(Boolean) } // réglé dans le panel, sans commande
};

class PlanError extends Error {}

// ---------- lecture du serveur ----------
// tous les membres une seule fois : le bot tient ensuite la liste à jour, et Discord limite cette demande
async function loadMembers(guild) {
  if (guild.members.cache.size < guild.memberCount) await guild.members.fetch();
}

// JDR, groupes, rôles et salons qui appartiennent déjà au bot
async function botWorld(guild) {
  const jdrs = await getAllJdr(guild.id);
  const groups = [];
  for (const j of jdrs) for (const g of await listGroups(j.id)) groups.push({ ...g, jdr: j });
  const categories = new Set(jdrs.map(j => j.categoryId || j.id));
  return {
    jdrs, groups,
    roleIds: new Set([...jdrs.flatMap(j => [j.playersRoleId, j.mjRoleId]), ...groups.map(g => g.roleId)].filter(Boolean)),
    isJdrChannel: (c) => categories.has(c.id) || categories.has(c.parentId)
  };
}

const publicChannels = (guild, world) => [...guild.channels.cache.values()].filter(c => !c.isThread?.() && !world.isJdrChannel(c));
// permissions que le bot peut donner : toutes s'il est administrateur
const grantable = (guild) => { const p = guild.members.me.permissions; return p.has("Administrator") ? PermissionsBitField.All : p.bitfield; };
const powers = (role) => DANGER.some(p => role.permissions.has(p, false));

async function state(guild) {
  await loadMembers(guild);
  const world = await botWorld(guild);
  const byPosition = [...guild.roles.cache.values()].filter(r => r.id !== guild.id).sort((a, b) => b.position - a.position);
  const order = (c) => { const top = c.type === CATEGORY ? c : c.parent; return [top ? top.rawPosition : -1, c.type === CATEGORY ? -1 : c.rawPosition]; };
  return {
    // rôles des JDR et des groupes : déjà gérés par le bot, ils ne sont pas des « anciens rôles »
    roles: byPosition.filter(r => !world.roleIds.has(r.id)).map(r => ({
      id: r.id, name: r.name, color: r.color ? r.hexColor : null, count: r.members.size, target: !r.managed && r.editable, removable: !r.managed && r.editable
    })),
    jdrs: world.jdrs.map(j => ({ id: j.id, name: j.name, groups: world.groups.filter(g => g.jdr.id === j.id).map(g => ({ id: g.id, name: g.name })) })),
    channels: publicChannels(guild, world).sort((a, b) => { const x = order(a), y = order(b); return x[0] - y[0] || x[1] - y[1]; })
      .map(c => ({ id: c.id, name: c.name, type: c.type, parent: c.parent?.name || null })),
    functions: Object.entries(FUNCTIONS).map(([key, f]) => ({ key, label: f.label })),
    transfer: await summary(guild)
  };
}

// ---------- configuration reçue du panel : on ne garde que ce qui est connu ----------
function clean(raw) {
  const id = (v) => (/^\d{17,20}$/.test(String(v)) ? String(v) : null);
  const roles = [];
  for (const r of Array.isArray(raw?.roles) ? raw.roles.slice(0, 250) : []) {
    const from = id(r?.from), kind = r?.to?.kind;
    let to = null;
    if (kind === "role") to = { kind, id: id(r.to.id) };
    else if (kind === "new") to = { kind, name: String(r.to.name || "").trim().slice(0, 100) };
    else if (kind === "keep" || kind === "delete") to = { kind };
    else if (kind === "players" || kind === "mj") to = { kind, jdr: id(r.to.jdr) };
    else if (kind === "group") to = { kind, id: Number(r.to.id) || 0 };
    if (!from || !to) throw new PlanError("Configuration invalide : recharge la page");
    const fn = ["role", "new", "keep"].includes(kind) && Object.hasOwn(FUNCTIONS, r.fn) ? r.fn : null;
    roles.push({ from, to, fn });
  }
  const channels = [];
  for (const c of Array.isArray(raw?.channels) ? raw.channels.slice(0, 500) : []) {
    const cid = id(c?.id);
    if (!cid) throw new PlanError("Configuration invalide : recharge la page");
    const name = String(c.name || "").trim().slice(0, 100) || null, jdr = id(c.jdr);
    if (name || jdr) channels.push({ id: cid, name, jdr });
  }
  if (new Set(roles.map(r => r.from)).size !== roles.length || new Set(channels.map(c => c.id)).size !== channels.length) {
    throw new PlanError("Un même rôle ou salon apparaît deux fois");
  }
  return { roles, channels, copyAccess: raw?.copyAccess !== false, copyPerms: raw?.copyPerms !== false, cleanup: raw?.cleanup === true };
}

// destination d'une ligne : { roleId, label, jdr, group } ; error si elle n'existe plus
function resolve(guild, world, row, created = {}) {
  const { to } = row;
  if (to.kind === "keep") return { roleId: row.from, label: guild.roles.cache.get(row.from)?.name };
  if (to.kind === "delete") return { roleId: null, label: "supprimé" };
  if (to.kind === "new") return { roleId: created[row.from] || null, label: to.name };
  if (to.kind === "role") {
    const role = to.id && guild.roles.cache.get(to.id);
    return role ? { roleId: role.id, label: role.name } : { error: "le nouveau rôle n’existe plus" };
  }
  if (to.kind === "group") {
    const group = world.groups.find(g => g.id === to.id);
    return group ? { roleId: group.roleId, label: `${group.jdr.name} › ${group.name}`, jdr: group.jdr, group } : { error: "groupe introuvable" };
  }
  const jdr = world.jdrs.find(j => j.id === to.jdr);
  if (!jdr) return { error: "JDR introuvable" };
  const roleId = to.kind === "mj" ? jdr.mjRoleId : jdr.playersRoleId;
  if (!guild.roles.cache.has(roleId)) return { error: `le rôle ${to.kind === "mj" ? "MJ" : "joueurs"} de « ${jdr.name} » n’existe plus` };
  return { roleId, jdr, label: `${to.kind === "mj" ? "MJ" : "Joueurs"} de ${jdr.name}` };
}

// lignes qui donnent un nouveau rôle
const gives = (row) => row.to.kind !== "keep" && row.to.kind !== "delete";
// lignes dont l'ancien rôle doit disparaître
const removes = (plan, row) => row.to.kind === "delete" || (plan.cleanup && gives(row));

// pourquoi cet ancien rôle ne peut pas être retiré ni supprimé (null : possible)
// keepsAdmin : la personne qui lance garde ses droits d'administration grâce au nouveau rôle
function undeletable(guild, member, role, keepsAdmin = false) {
  if (role.managed) return "il est géré par Discord ou par un autre bot";
  if (!role.editable) return "place le rôle du bot au-dessus de lui dans la liste des rôles Discord";
  if (guild.members.me.roles.cache.has(role.id)) return "le bot porte ce rôle";
  if (guild.ownerId === member.id) return null;
  if (role.position >= member.roles.highest.position) return "il est au niveau de ton propre rôle ou au-dessus : seul quelqu’un de plus haut placé peut le supprimer";
  if (!keepsAdmin && role.permissions.has("Administrator", false) && member.roles.cache.has(role.id) && !member.roles.cache.some(r => r.id !== role.id && r.permissions.has("Administrator", false))) return "tu perdrais tes droits d’administration";
  return null;
}
// fonctions du bot qui reposent encore sur l'ancien rôle, sans que le nouveau les ait
async function stillUsed(guild, roleId, targetId) {
  const out = [];
  for (const [key, f] of Object.entries(FUNCTIONS)) {
    const ids = await f.list(guild.id);
    if (ids.includes(roleId) && !(targetId && ids.includes(targetId))) out.push(key);
  }
  return out;
}

// membres concernés ; les bots ne deviennent ni joueurs ni MJ
const membersOf = (guild, row) => [...(guild.roles.cache.get(row.from)?.members.values() || [])].filter(m => !m.user.bot || row.to.kind === "role" || row.to.kind === "new");

// salons publics où l'ancien rôle a un réglage à recopier (les salons rangés dans un JDR prennent les accès du JDR)
function copySources(guild, world, plan, row) {
  if (!plan.copyAccess || !gives(row)) return [];
  const moved = new Set(plan.channels.filter(c => c.jdr).map(c => c.id));
  return publicChannels(guild, world).filter(c => !moved.has(c.id) && c.permissionOverwrites?.cache.has(row.from));
}

// droits du nouveau rôle dans un salon : les siens + ceux de l'ancien (un « autoriser » l'emporte)
function merged(channel, from, target) {
  const a = channel.permissionOverwrites.cache.get(from), b = target && channel.permissionOverwrites.cache.get(target);
  const allow = (a?.allow.bitfield || 0n) | (b?.allow.bitfield || 0n);
  return { allow, deny: ((a?.deny.bitfield || 0n) | (b?.deny.bitfield || 0n)) & ~allow, same: !!b && allow === b.allow.bitfield && (((a?.deny.bitfield || 0n) | b.deny.bitfield) & ~allow) === b.deny.bitfield };
}

function toOptions(allow, deny) {
  const out = {};
  for (const n of new PermissionsBitField(allow).toArray()) out[n] = true;
  for (const n of new PermissionsBitField(deny).toArray()) out[n] = false;
  return out;
}

// ---------- simulation : aucun changement ----------
async function compile(guild, member, raw) {
  const plan = clean(raw);
  await loadMembers(guild);
  const world = await botWorld(guild);
  const me = guild.members.me;
  const reserved = await reservedRoles(guild);
  const blockers = [], warnings = [], sensitive = [], roles = [], channels = [], removals = [];
  const [posts, coming, accounts, desk] = [await messages.list(guild.id), await events.eventsAfter(guild.id, Date.now(), events.ALL), await require("../database/rssRepository").listFeeds(guild.id, true), (await require("./tickets").config(guild)).data];
  const owner = guild.ownerId === member.id;
  const sources = new Set(plan.roles.filter(r => r.to.kind !== "keep").map(r => r.from));
  const single = new Map();

  if (!plan.roles.length && !plan.channels.length) blockers.push("Rien à transférer : choisis au moins une correspondance");
  if (!me.permissions.has("ManageRoles")) blockers.push("Le bot n’a pas la permission « Gérer les rôles »");

  for (const row of plan.roles) {
    const from = guild.roles.cache.get(row.from);
    const name = from?.name || "Rôle supprimé";
    const block = (text) => blockers.push(`« ${name} » : ${text}`);
    if (!from || from.id === guild.id || world.roleIds.has(from.id)) { block("cet ancien rôle ne peut pas être transféré"); continue; }
    const t = resolve(guild, world, row);
    if (t.error) { block(t.error); continue; }

    const target = t.roleId && guild.roles.cache.get(t.roleId);
    if (row.to.kind === "keep" && !row.fn) block("choisis sa fonction dans le bot, ou « Ne rien faire »");
    if (row.to.kind === "new" && !row.to.name) block("donne un nom au nouveau rôle");
    if (gives(row) && target) {
      if (target.id === from.id) block("l’ancien et le nouveau rôle sont le même");
      // sinon les membres passeraient d'un rôle à l'autre en chaîne
      else if (sources.has(target.id)) block(`« ${target.name} » est aussi un ancien rôle à transférer`);
      if (target.managed || target.id === guild.id) block(`« ${target.name} » ne peut pas être donné par le bot`);
      else if (!target.editable) block(`place le rôle du bot au-dessus de « ${target.name} » dans la liste des rôles Discord`);
      if (row.to.kind === "role" && !owner && target.position >= member.roles.highest.position) block(`« ${target.name} » est au-dessus de ton propre rôle : seul quelqu’un de plus haut placé peut le distribuer`);
    }
    if (row.fn && FUNCTIONS[row.fn].single) {
      if (single.has(row.fn)) block(`la fonction « ${FUNCTIONS[row.fn].label} » est déjà choisie pour « ${single.get(row.fn)} »`);
      single.set(row.fn, name);
    }

    const people = gives(row) ? membersOf(guild, row) : [];
    const give = people.filter(m => !target || !m.roles.cache.has(target.id)).length;
    const access = copySources(guild, world, plan, row);
    if (access.length && !me.permissions.has("Administrator")) {
      const stuck = access.filter(c => {
        const x = merged(c, from.id, target?.id), mine = c.permissionsFor(me);
        return !mine?.has("ManageRoles") || ((x.allow | x.deny) & ~mine.bitfield) !== 0n;
      });
      if (stuck.length) warnings.push(`« ${name} » : accès non recopiables par le bot dans ${stuck.map(c => `#${c.name}`).slice(0, 8).join(", ")}${stuck.length > 8 ? "…" : ""} (droits du bot insuffisants)`);
    }

    const newPowers = row.to.kind === "new" && plan.copyPerms && powers(from);
    if (row.to.kind === "new" && plan.copyPerms && (from.permissions.bitfield & ~grantable(guild)) !== 0n) {
      warnings.push(`« ${t.label} » : certaines permissions de « ${name} » ne seront pas reprises, le bot ne les possède pas`);
    }
    if (row.to.kind === "new" && guild.roles.cache.some(r => !(plan.cleanup && sources.has(r.id)) && r.name.toLowerCase() === row.to.name.toLowerCase())) {
      warnings.push(`Un rôle « ${row.to.name} » existe déjà : tu en auras deux du même nom jusqu’au ménage`);
    }
    if (row.to.kind === "mj" || FUNCTIONS[row.fn]?.power || newPowers || (target && gives(row) && (powers(target) || reserved.has(target.id)))) {
      sensitive.push({ from: name, to: t.label, count: !gives(row) ? from.members.size : people.length });
    }
    let removal = null;
    if (removes(plan, row)) {
      const erase = row.to.kind === "delete";
      const next = target ? target.permissions.bitfield : row.to.kind === "new" && plan.copyPerms ? from.permissions.bitfield & grantable(guild) : 0n;
      const used = (await stillUsed(guild, from.id, target?.id)).filter(k => k !== row.fn).map(k => FUNCTIONS[k].label);
      const reason = undeletable(guild, member, from, (next & 8n) !== 0n) || (used.length ? `il sert encore au bot (${used.join(", ")})` : null);
      const bots = erase || ["role", "new"].includes(row.to.kind) ? 0 : from.members.filter(m => m.user.bot).size;
      if (reason && erase) block(`impossible de le supprimer, ${reason}`);
      else if (reason) warnings.push(`« ${name} » sera gardé, et ses membres aussi garderont ce rôle : ${reason}${used.length ? ". Choisis cette fonction sur sa ligne pour la donner au nouveau rôle" : ""}`);
      else if (bots) warnings.push(`« ${name} » : ${bots} bot(s) garderont ce rôle, il ne sera pas supprimé`);
      removal = reason ? "kept" : bots ? "removed" : "deleted";
      if (!reason) {
        const lost = erase ? [] : DANGER.filter(p => from.permissions.has(p, false) && (next & (p | 8n)) === 0n);
        if (lost.length) warnings.push(`« ${name} » → « ${t.label} » : les membres perdront des permissions du serveur (${new PermissionsBitField(lost).toArray().map(n => PERMS_FR[n] || n).join(", ")})`);
        const seen = publicChannels(guild, world).filter(c => c.permissionOverwrites?.cache.get(from.id)?.allow.has("ViewChannel"));
        if (seen.length && (erase || !plan.copyAccess)) warnings.push(`« ${name} » donne accès à ${seen.length} salon(s) (${seen.slice(0, 6).map(c => `#${c.name}`).join(", ")}${seen.length > 6 ? "…" : ""}) : ses membres pourront les perdre`);
        const places = [...posts.filter(p => p.data.roles?.includes(from.id)).map(p => `message « ${p.name} »`), ...coming.filter(e => e.mention === from.id).map(e => `événement « ${e.title} »`), ...accounts.filter(f => f.roleId === from.id).map(f => `réseau social « ${f.title} »`),
          ...([...desk.managers, desk.mention, ...desk.subjects.map(s => s.mention)].includes(from.id) ? ["tickets"] : [])];
        if (places.length) warnings.push(`« ${name} » est utilisé ailleurs dans le bot : ${places.join(", ")}. Choisis-y le nouveau rôle après le transfert`);
        removals.push({ from: name, count: from.members.size - bots, erase, stays: bots > 0 });
      }
    }
    roles.push({ removal, from: name, to: t.label, kind: row.to.kind, fn: row.fn ? FUNCTIONS[row.fn].label : null, people: people.length, give, access: access.map(c => c.name) });
  }

  if ((plan.channels.length) && !me.permissions.has("ManageChannels")) blockers.push("Le bot n’a pas la permission « Gérer les salons »");
  const incoming = new Map();
  for (const c of plan.channels) {
    const ch = guild.channels.cache.get(c.id);
    if (!ch || world.isJdrChannel(ch) || ch.isThread?.()) { blockers.push(`Salon « ${ch?.name || c.id} » introuvable ou déjà dans un JDR`); continue; }
    const jdr = c.jdr && world.jdrs.find(j => j.id === c.jdr);
    const category = jdr && guild.channels.cache.get(jdr.categoryId || jdr.id);
    if (c.jdr && !category) { blockers.push(`« ${ch.name} » : JDR ou catégorie introuvable`); continue; }
    if (c.jdr && ch.type === CATEGORY) { blockers.push(`« ${ch.name} » est une catégorie : range plutôt ses salons un par un`); continue; }
    if (ch.manageable === false) warnings.push(`#${ch.name} : le bot n’a pas les droits pour modifier ce salon`);
    if (jdr) incoming.set(jdr, (incoming.get(jdr) || 0) + 1);
    channels.push({ from: ch.name, to: c.name && c.name !== ch.name ? c.name : null, jdr: jdr?.name || null });
  }
  for (const [jdr, n] of incoming) {
    const now = guild.channels.cache.filter(x => x.parentId === (jdr.categoryId || jdr.id)).size;
    if (now + n > 50) blockers.push(`« ${jdr.name} » : 50 salons maximum par catégorie (${now} déjà présents, ${n} à ranger)`);
  }
  const fresh = plan.roles.filter(r => r.to.kind === "new").length;
  if (guild.roles.cache.size + fresh > 250) blockers.push("Discord limite un serveur à 250 rôles : fais d’abord un peu de ménage");

  return { plan, blockers, warnings, sensitive, removals, roles, channels, totals: { created: fresh, give: roles.reduce((n, r) => n + r.give, 0), access: roles.reduce((n, r) => n + r.access.length, 0), channels: channels.length } };
}

// ---------- travail en arrière-plan ----------
const jobs = new Map(); // guildId -> { stop, progress } : un seul travail à la fois par serveur

function tracker(id, total = 0) {
  let saved = 0;
  const p = { done: 0, total, failed: 0, errors: [], step: "" };
  return {
    p,
    fail(text) { p.failed++; if (p.errors.length < MAX_ERRORS && !p.errors.includes(text)) p.errors.push(text); },
    async save(force) {
      if (!force && Date.now() - saved < 3000) return;
      saved = Date.now();
      await repo.setProgress(id, p);
    }
  };
}

const why = (err) => ({ 50013: "droits du bot insuffisants (position de son rôle ?)", 50001: "le bot n’a pas accès", 10007: "membre parti", 10011: "rôle supprimé", 10003: "salon supprimé", 30005: "250 rôles atteints" })[err.code] || err.message;

// note l'action avant de la faire : après une coupure, tout ce qui a pu être fait reste annulable
async function logged(id, kind, a, b, data, fn) {
  const fresh = await repo.addLog(id, kind, a, b, data);
  try { return await fn(); } catch (err) {
    if (fresh) await repo.removeLog(id, kind, a, b);
    throw err;
  }
}

const insertPlayer = (jdrId, userId) => db.execute(`INSERT IGNORE INTO jdr_players (jdrId, userId) VALUES (?, ?)`, [jdrId, userId]);
const isPlayer = async (jdrId, userId) => (await db.execute(`SELECT 1 FROM jdr_players WHERE jdrId = ? AND userId = ?`, [jdrId, userId]))[0].length > 0;

// lance une vraie commande du bot au nom de l'admin : mêmes contrôles, mêmes synchronisations
async function command(guild, member, name, values) {
  const { runCommand } = require("../web/gateway");
  const text = (await runCommand({ client: guild.client, guild, member, name, input: values })).map(m => m.content).filter(Boolean).join("\n");
  if (!/^(✅|🔔|🔕|ℹ️|🗑️)/.test(text)) throw new Error(text.replace(/^[❌⛔⚠️ ]+/u, "") || "commande refusée");
}

async function forward(guild, t, job) {
  const { plan, created, id } = t;
  const track = job.track;
  const member = await guild.members.fetch({ user: t.userId, force: true }).catch(() => null);
  if (!member || !isAdmin({ member })) { track.fail("La personne qui a lancé le transfert n’est plus administratrice : transfert en pause"); return false; }
  await loadMembers(guild);
  let world = await botWorld(guild);
  const attempt = async (label, fn) => { try { await fn(); return true; } catch (err) { console.log("[TRANSFERT]", label, err.message); track.fail(`${label} : ${why(err)}`); return false; } };
  const unsafe = new Set(); // anciens rôles à garder : un accès ou une fonction n'a pas pu être repris
  const received = new Set(); // « ancien rôle:membre » : a bien tout reçu
  const step = async (text) => { track.p.step = text; await track.save(true); };
  const nameOf = (rid) => guild.roles.cache.get(rid)?.name || "rôle supprimé";

  // 1. nouveaux rôles : même couleur et mêmes réglages que l'ancien
  await step("Création des rôles");
  for (const row of plan.roles.filter(r => r.to.kind === "new")) {
    if (job.stop) return false;
    if (guild.roles.cache.has(created[row.from])) continue;
    const from = guild.roles.cache.get(row.from);
    if (!from) { if (row.from in created) continue; track.fail(`« ${row.to.name} » : l’ancien rôle n’existe plus`); continue; }
    await attempt(`Création de « ${row.to.name} »`, async () => {
      const role = await guild.roles.create({
        name: row.to.name, color: from.color, hoist: from.hoist, mentionable: from.mentionable, reason: REASON,
        permissions: plan.copyPerms ? from.permissions.bitfield & grantable(guild) : []
      });
      created[row.from] = role.id;
      await repo.setCreated(id, created);
      await repo.addLog(id, "create", role.id);
      // juste sous l'ancien, si le bot peut aller aussi haut ; l'ordre est secondaire
      const top = Math.min(from.position, guild.members.me.roles.highest.position - 1);
      if (top > 1) await role.setPosition(top).catch(() => {});
    });
  }

  // 2. fonctions dans le bot
  await step("Fonctions dans le bot");
  for (const row of plan.roles.filter(r => r.fn)) {
    if (job.stop) return false;
    const { roleId } = resolve(guild, world, row, created);
    if (!roleId || !guild.roles.cache.has(roleId)) continue;
    const f = FUNCTIONS[row.fn];
    const done = await attempt(`Fonction « ${f.label} » pour « ${nameOf(roleId)} »`, async () => {
      const before = await f.list(guild.id);
      if (before.includes(roleId)) return;
      await logged(id, "fn", row.fn, roleId, { before: before[0] || null }, () => f.add ? command(guild, member, f.add, { role: roleId }) : f.single(guild.id, roleId));
    });
    if (!done) unsafe.add(row.from);
  }

  // 3. salons : nouveau nom, rangement dans un JDR
  await step("Salons");
  for (const c of plan.channels) {
    if (job.stop) return false;
    const ch = guild.channels.cache.get(c.id);
    if (!ch) { track.fail("Un salon à modifier a été supprimé"); continue; }
    const jdr = c.jdr && world.jdrs.find(j => j.id === c.jdr);
    if (c.jdr && !jdr) { track.fail(`#${ch.name} : JDR introuvable`); continue; }
    const parent = jdr && (jdr.categoryId || jdr.id);
    const edit = {};
    if (c.name && c.name !== ch.name) edit.name = c.name;
    if (parent && ch.parentId !== parent) Object.assign(edit, { parent, lockPermissions: true });
    if (!Object.keys(edit).length) continue;
    const before = { name: ch.name, parent: ch.parentId, moved: !!parent, overwrites: [...ch.permissionOverwrites.cache.values()].map(o => ({ id: o.id, type: o.type, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) })) };
    await attempt(`#${ch.name}`, () => logged(id, "channel", ch.id, "", before, () => ch.edit({ ...edit, reason: REASON })));
    await track.save();
  }

  // 4. accès aux salons publics
  await step("Accès aux salons");
  world = await botWorld(guild);
  for (const row of plan.roles) {
    for (const ch of copySources(guild, world, plan, row)) {
      if (job.stop) return false;
      const target = resolve(guild, world, row, created);
      const roleId = target.group && !guild.roles.cache.has(target.roleId) ? (await ensureGroupRole(guild, target.group, target.jdr))?.id : target.roleId;
      if (!roleId || !guild.roles.cache.has(roleId)) break;
      const x = merged(ch, row.from, roleId);
      if (x.same) continue;
      const old = ch.permissionOverwrites.cache.get(roleId);
      const done = await attempt(`Accès de « ${nameOf(roleId)} » à #${ch.name}`, () => logged(id, "access", ch.id, roleId,
        old ? { allow: String(old.allow.bitfield), deny: String(old.deny.bitfield) } : null,
        () => ch.permissionOverwrites.create(roleId, toOptions(x.allow, x.deny), { reason: REASON })));
      if (!done) unsafe.add(row.from);
      await track.save();
    }
  }

  // 5. membres : on ajoute d'abord, rien n'est retiré à cette étape
  const work = plan.roles.filter(r => gives(r) && guild.roles.cache.has(r.from)).map(row => ({ row, people: membersOf(guild, row) }));
  track.p.total = work.reduce((n, w) => n + w.people.length, 0);
  await step("Attribution des rôles");
  const touched = new Map();
  for (const { row, people } of work) {
    const target = resolve(guild, world, row, created);
    if (target.error || (row.to.kind !== "group" && !guild.roles.cache.has(target.roleId))) {
      track.fail(`« ${nameOf(row.from)} » : ${target.error || "nouveau rôle absent"}`);
      track.p.done += people.length;
      continue;
    }
    for (const m of people) {
      if (job.stop) return false;
      const done = await attempt(`${m.displayName} → ${target.label}`, async () => {
        const { jdr, group } = target;
        const give = (roleId) => (m.roles.cache.has(roleId) ? null : logged(id, "role", m.id, roleId, null, () => m.roles.add(roleId, REASON)));
        if (row.to.kind === "role" || row.to.kind === "new") return give(target.roleId);
        touched.set(jdr.id, jdr);
        if (row.to.kind === "mj") {
          await give(jdr.mjRoleId);
          await refreshMjRole(guild, m.id);
          return;
        }
        // joueur (et groupe) : rôle Discord + inscription dans le bot, sinon ses sessions ne le verraient pas
        await give(jdr.playersRoleId);
        if (!(await isPlayer(jdr.id, m.id))) await logged(id, "player", jdr.id, m.id, null, () => insertPlayer(jdr.id, m.id));
        if (group) {
          if (!group.members.includes(m.id)) {
            await logged(id, "group", String(group.id), m.id, null, () => addMember(group.id, m.id));
            await joinGroupThread(guild, group, m.id);
          }
          if (!group.roleId || !m.roles.cache.has(group.roleId)) {
            if (!(await giveGroupRole(guild, group, m.id, jdr))) throw new Error("rôle du groupe non donné");
            await repo.addLog(id, "role", m.id, group.roleId);
          }
        }
      });
      if (done) received.add(`${row.from}:${m.id}`);
      track.p.done++;
      await track.save();
    }
  }

  if (!(await cleanOld(guild, t, job, { member, attempt, step, unsafe, received }))) return false;

  // fiches du forum (places, nombre de joueurs)
  for (const jdr of touched.values()) await syncJdrPost(guild, jdr).catch(err => console.log("[TRANSFERT] forum :", err.message));
  return true;
}

// 6. anciens rôles : supprimé d'un coup si tous ses membres ont reçu le nouveau, sinon retiré à ceux qui l'ont reçu
async function cleanOld(guild, t, job, { member, attempt, step, unsafe, received }) {
  const { plan, created, id } = t, { p } = job.track;
  p.kept = {}; // rôle -> raison, affichée dans le panel
  const rows = plan.roles.filter(r => removes(plan, r) && guild.roles.cache.has(r.from));
  if (!rows.length) return true;
  await step("Retrait des anciens rôles");
  const world = await botWorld(guild);
  for (const row of rows) {
    if (job.stop) return false;
    const role = guild.roles.cache.get(row.from), erase = row.to.kind === "delete";
    const target = resolve(guild, world, row, created);
    const used = erase || guild.roles.cache.has(target.roleId) ? (await stillUsed(guild, role.id, target.roleId)).map(k => FUNCTIONS[k].label) : [];
    const reason = !erase && !guild.roles.cache.has(target.roleId) ? "le nouveau rôle est absent"
      : unsafe.has(role.id) ? "un accès ou une fonction n’a pas pu être repris"
      : undeletable(guild, member, role) || (used.length ? `il sert encore au bot (${used.join(", ")})` : null);
    if (reason) { p.kept[role.id] = reason; continue; }

    const left = erase ? [] : [...role.members.values()].filter(m => !received.has(`${role.id}:${m.id}`));
    if (!left.length) {
      const fns = [];
      // salons rangés par le transfert : leurs accès d'origine sont déjà notés avec le salon
      const moved = new Set((await repo.readLog(id)).filter(l => l.kind === "channel" && l.data.moved).map(l => l.a));
      for (const [key, f] of Object.entries(FUNCTIONS)) if (!f.single && (await f.list(guild.id)).includes(role.id)) fns.push(key);
      const data = {
        name: role.name, color: role.color, hoist: role.hoist, mentionable: role.mentionable, permissions: String(role.permissions.bitfield), position: role.position, fns,
        members: [...role.members.keys()],
        overwrites: guild.channels.cache.filter(c => !moved.has(c.id) && c.permissionOverwrites?.cache.has(role.id)).map(c => { const o = c.permissionOverwrites.cache.get(role.id); return { ch: c.id, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) }; })
      };
      const ok = await attempt(`Suppression de « ${role.name} »`, async () => {
        const fresh = await repo.addLog(id, "del", role.id, "", data);
        try {
          for (const key of fns) await command(guild, member, FUNCTIONS[key].del, { role: role.id });
          await role.delete(REASON);
        } catch (err) {
          if (fresh && !fns.length) await repo.removeLog(id, "del", role.id); // sinon gardé : l'annulation remettra les fonctions
          throw err;
        }
      });
      if (!ok) p.kept[role.id] = "Discord a refusé la suppression";
      await job.track.save();
      continue;
    }
    const bots = left.filter(m => m.user.bot).length;
    p.kept[role.id] = [left.length - bots ? `${left.length - bots} membre(s) n’ont pas reçu le nouveau rôle` : "", bots ? `${bots} bot(s) l’ont encore` : ""].filter(Boolean).join(", ");
    const out = [...role.members.values()].filter(m => received.has(`${role.id}:${m.id}`));
    p.total += out.length;
    for (const m of out) {
      if (job.stop) return false;
      await attempt(`${m.displayName} : retrait de « ${role.name} »`, () => logged(id, "take", m.id, role.id, null, () => m.roles.remove(role.id, REASON)));
      p.done++;
      await job.track.save();
    }
  }
  return true;
}

// annulation d'une suppression : le rôle est recréé (Discord lui donne un nouvel identifiant) et rendu à ses membres
async function restoreRole(guild, t, l, member, track) {
  const d = l.data, key = `old:${l.a}`;
  let role = guild.roles.cache.get(l.a) || guild.roles.cache.get(t.created[key]);
  if (!role) {
    role = await guild.roles.create({ name: d.name, color: d.color, hoist: d.hoist, mentionable: d.mentionable, permissions: BigInt(d.permissions) & grantable(guild), reason: `${REASON} : annulation` });
    t.created[key] = role.id;
    await repo.setCreated(t.id, t.created);
  }
  const top = Math.min(d.position, guild.members.me.roles.highest.position - 1);
  if (top > 0) await role.setPosition(top).catch(() => {});
  let failed = null;
  const attempt = async (fn) => { try { await fn(); } catch (err) { if (err.code !== 10007) failed = err; } };
  for (const o of d.overwrites) {
    const ch = guild.channels.cache.get(o.ch);
    if (ch) await attempt(() => ch.permissionOverwrites.create(role.id, toOptions(BigInt(o.allow), BigInt(o.deny)), { reason: `${REASON} : annulation` }));
  }
  for (const k of d.fns) if (!(await FUNCTIONS[k].list(guild.id)).includes(role.id)) await attempt(() => command(guild, member, FUNCTIONS[k].add, { role: role.id }));
  track.p.total += d.members.length;
  for (const uid of d.members) {
    const m = guild.members.cache.get(uid);
    if (m && !m.roles.cache.has(role.id)) await attempt(() => m.roles.add(role.id, `${REASON} : annulation`));
    track.p.done++;
    await track.save();
  }
  if (failed) throw failed; // reste noté : réessayer reprend le même rôle
}

// annulation : du dernier changement au premier ; ce qui échoue reste noté pour pouvoir réessayer
async function backward(guild, t, job) {
  const { id } = t;
  const track = job.track;
  const member = await guild.members.fetch({ user: job.userId || t.userId, force: true }).catch(() => null);
  await loadMembers(guild);
  const log = await repo.readLog(id);
  const now = (rid) => (guild.roles.cache.has(rid) ? rid : t.created[`old:${rid}`] || rid); // rôle recréé pendant l'annulation
  const gone = new Set(log.filter(l => l.kind === "del").map(l => l.a));
  const created = new Set(log.filter(l => l.kind === "create").map(l => l.a));
  const world = await botWorld(guild);
  const mjRoles = new Set(world.jdrs.map(j => j.mjRoleId)), touched = new Map();
  Object.assign(track.p, { total: log.length, step: "Annulation" });

  for (const l of log) {
    try {
      if (l.kind === "del") await restoreRole(guild, t, l, member, track);
      else if (l.kind === "take") {
        const m = await guild.members.fetch(l.a).catch(() => null);
        if (m && !m.roles.cache.has(now(l.b))) await m.roles.add(now(l.b), `${REASON} : annulation`);
      } else if (l.kind === "role") {
        const m = await guild.members.fetch(l.a).catch(() => null);
        // rôle créé par le transfert : sa suppression, plus bas, le retire à tout le monde d'un coup
        if (m && !created.has(l.b) && guild.roles.cache.has(l.b)) {
          await m.roles.remove(l.b, `${REASON} : annulation`);
          if (mjRoles.has(l.b)) await refreshMjRole(guild, l.a);
        }
      } else if (l.kind === "player") {
        await db.execute(`DELETE FROM jdr_players WHERE jdrId = ? AND userId = ?`, [l.a, l.b]);
        touched.set(l.a, world.jdrs.find(j => j.id === l.a));
      } else if (l.kind === "group") {
        await removeMember(Number(l.a), l.b);
        const group = world.groups.find(g => g.id === Number(l.a));
        if (group) await leaveGroupThread(guild, group, l.b, group.jdr);
      } else if (l.kind === "access") {
        const ch = guild.channels.cache.get(l.a);
        if (ch && guild.roles.cache.has(l.b)) {
          if (l.data) await ch.permissionOverwrites.create(l.b, toOptions(BigInt(l.data.allow), BigInt(l.data.deny)), { reason: `${REASON} : annulation` });
          else await ch.permissionOverwrites.delete(l.b, `${REASON} : annulation`);
        }
      } else if (l.kind === "channel") {
        const ch = guild.channels.cache.get(l.a);
        if (ch) {
          const edit = { name: l.data.name, reason: `${REASON} : annulation` };
          if (l.data.moved) {
            // ancien rôle pas encore recréé : le salon attend, sinon cet accès serait perdu
            if (l.data.overwrites.some(o => gone.has(o.id) && !guild.roles.cache.has(now(o.id)))) throw new Error("un ancien rôle n’est pas encore recréé");
            edit.parent = guild.channels.cache.has(l.data.parent) ? l.data.parent : null;
            edit.permissionOverwrites = l.data.overwrites.map(o => ({ ...o, id: now(o.id) })).filter(o => o.type === 1 || guild.roles.cache.has(o.id)).map(o => ({ ...o, allow: BigInt(o.allow), deny: BigInt(o.deny) }));
          }
          await ch.edit(edit);
        }
      } else if (l.kind === "fn") {
        const f = FUNCTIONS[l.a];
        if (f.single) {
          // réglage changé depuis par quelqu'un : on n'y touche pas
          if ((await f.list(guild.id)).includes(l.b)) await f.single(guild.id, l.data?.before ? now(l.data.before) : null);
        } else if (guild.roles.cache.has(l.b)) await command(guild, member, f.del, { role: l.b });
      } else if (l.kind === "create") {
        await guild.roles.cache.get(l.a)?.delete(`${REASON} : annulation`);
      }
      await repo.removeLog(id, l.kind, l.a, l.b);
    } catch (err) {
      console.log("[TRANSFERT] annulation", l.kind, err.message);
      track.fail(`${{ del: "Rôle supprimé à recréer", take: "Ancien rôle à rendre", role: "Retrait d’un rôle", access: "Accès d’un salon", channel: "Salon", fn: "Fonction du bot", create: "Suppression d’un rôle créé", player: "Joueur", group: "Groupe" }[l.kind]} : ${why(err)}`);
    }
    track.p.done++;
    await track.save();
  }
  for (const jdr of touched.values()) if (jdr) await syncJdrPost(guild, jdr).catch(() => {});
  return !track.p.failed;
}

// réserve le serveur tout de suite (avant toute attente) : deux clics ne lancent pas deux transferts
function claim(guild) {
  if (jobs.has(guild.id)) throw new PlanError("Un transfert est déjà en cours sur ce serveur");
  const job = { stop: false, track: null };
  jobs.set(guild.id, job);
  return job;
}

async function launch(guild, t, job, undoing) {
  job.track = tracker(t.id);
  try {
    const ok = await (undoing ? backward : forward)(guild, t, job);
    await job.track.save(true);
    const status = undoing ? (ok ? "undone" : "undo_partial") : ok ? "done" : "stopped";
    await repo.setStatus(t.id, status);
    const n = await repo.countLog(t.id);
    record(guild, "roles", {
      title: undoing ? "Transfert du serveur annulé" : ok ? "Transfert du serveur terminé" : "Transfert du serveur en pause",
      text: (undoing ? "↩️ Les changements du transfert ont été retirés" : `✅ ${n.create || 0} rôle(s) créé(s), ${n.role || 0} attribution(s), ${n.channel || 0} salon(s) modifié(s)${n.del ? `, ${n.del} ancien(s) rôle(s) supprimé(s)` : ""}`) + (job.track.p.failed ? `\n${job.track.p.failed} échec(s), détail dans le panel` : ""),
      userId: job.userId || t.userId, web: true
    });
  } catch (err) {
    console.log("[TRANSFERT] arrêt :", err);
    job.track.fail(`Arrêt inattendu : ${err.message}`);
    await job.track.save(true).catch(() => {});
    await repo.setStatus(t.id, undoing ? "undo_partial" : "stopped").catch(() => {});
  } finally {
    jobs.delete(guild.id);
  }
}

// prépare puis lance sans faire attendre le panel ; le serveur est libéré si la préparation échoue
async function begin(guild, userId, prepare, undoing = false) {
  const job = claim(guild);
  job.userId = userId;
  try {
    const t = await prepare();
    launch(guild, t, job, undoing);
  } catch (err) {
    jobs.delete(guild.id);
    throw err;
  }
}

const start = (guild, member, raw, confirmed) => begin(guild, member.id, async () => {
  const last = await repo.lastTransfer(guild.id);
  if (last?.status === "stopped") throw new PlanError("Le transfert précédent n’est pas fini : reprends-le ou annule-le d’abord");
  const c = await compile(guild, member, raw);
  if (c.blockers.length) throw new PlanError(c.blockers.join("\n"));
  if ((c.sensitive.length || c.removals.length) && confirmed !== true) throw new PlanError("Confirme les rôles à pouvoirs et les suppressions avant de lancer le transfert");
  return repo.getTransfer(await repo.createTransfer(guild.id, member.id, c.plan));
});

const resume = (guild, member) => begin(guild, member.id, async () => {
  const t = await repo.lastTransfer(guild.id);
  if (!t || !["stopped", "done"].includes(t.status)) throw new PlanError("Aucun transfert à reprendre");
  await repo.setStatus(t.id, "running");
  return { ...t, userId: member.id };
});

const undo = (guild, member) => begin(guild, member.id, async () => {
  const t = await repo.lastTransfer(guild.id);
  if (!t || !["stopped", "done", "undo_partial"].includes(t.status)) throw new PlanError("Aucun transfert à annuler");
  // ancien rôle supprimé à la main : le bot n'a pas de quoi le recréer, annuler laisserait les membres sans rien
  const saved = new Set((await repo.readLog(t.id)).filter(l => l.kind === "del").map(l => l.a));
  if (t.plan.roles.some(r => !guild.roles.cache.has(r.from) && !saved.has(r.from) && !t.created[`old:${r.from}`])) throw new PlanError("Un ancien rôle a été supprimé à la main : l’annulation laisserait des membres sans rôle, elle n’est plus possible");
  await repo.setStatus(t.id, "undoing");
  return t;
}, true);

function stop(guild) {
  const job = jobs.get(guild.id);
  if (!job) throw new PlanError("Aucun transfert en cours");
  job.stop = true;
}

// ---------- état affiché par le panel ----------
async function summary(guild) {
  const t = await repo.lastTransfer(guild.id);
  if (!t) return null;
  const job = jobs.get(guild.id);
  const out = { id: t.id, createdTs: t.createdTs, status: t.status, stopping: !!job?.stop, progress: job?.track?.p || t.progress, counts: await repo.countLog(t.id), cleanup: t.plan.cleanup, old: [] };
  if (t.status !== "done") return out;

  // ménage : anciens rôles, membres qui n'ont pas reçu le nouveau, réglages du bot qui s'en servent encore
  const world = await botWorld(guild);
  const uses = await Promise.all(Object.values(FUNCTIONS).map(async f => ({ label: f.label, ids: await f.list(guild.id) })));
  for (const row of t.plan.roles.filter(r => r.to.kind !== "keep")) {
    const role = guild.roles.cache.get(row.from);
    if (!role) continue;
    const target = resolve(guild, world, row, t.created);
    out.old.push({ kept: removes(t.plan, row) ? out.progress?.kept?.[role.id] || "à relancer" : null, name: role.name, to: target.label || "?", missing: row.to.kind === "delete" ? 0 : membersOf(guild, row).filter(m => !target.roleId || !m.roles.cache.has(target.roleId)).length,
      used: uses.filter(u => u.ids.includes(role.id)).map(u => u.label) });
  }
  return out;
}

// au démarrage du bot : termine ce qui a été coupé
async function resumeAll(client) {
  for (const t of await repo.activeTransfers()) {
    const guild = client.guilds.cache.get(t.guildId);
    if (!guild || jobs.has(guild.id)) continue;
    console.log(`[TRANSFERT] reprise du transfert ${t.id}`);
    launch(guild, t, claim(guild), t.status === "undoing");
  }
}

module.exports = { PlanError, state, compile, start, resume, stop, undo, summary, resumeAll };
