const { PermissionFlagsBits: P } = require("discord.js");
const { getGuild } = require("../database/guildRepository");
const { getKindRoles } = require("../database/accessRepository");
const { getSpecRoles } = require("../database/specRepository");
const { forEachJdrChannel, applySpecRole } = require("./specRoles");

// Gestionnaires, staff et modérateurs : ils voient les salons des JDR et y gardent les droits que leur rôle
// a déjà sur le serveur. La modération (gérer les messages, couper un micro…) est héritée telle quelle.
// Les droits ci-dessous sont recopiés explicitement, sinon le « refuser » d'un rôle spectateur l'emporterait.
const COPIED = [
  "ReadMessageHistory", "Connect", "Speak", "SendMessages", "SendMessagesInThreads",
  "CreatePublicThreads", "CreatePrivateThreads"
];

async function getAccessRoleIds(guild) {
  const [guildData, staff, modo] = await Promise.all([
    getGuild(guild.id),
    getKindRoles(guild.id, "staff"),
    getKindRoles(guild.id, "modo")
  ]);
  return [...new Set([...(guildData?.allowedRoles || []), ...staff, ...modo])]
    .filter(id => id !== guild.id && guild.roles.cache.has(id));
}

function allowedNames(guild, roleId) {
  const role = guild.roles.cache.get(roleId);
  const everyone = guild.roles.everyone;
  const me = guild.members.me;
  const held = (name) => !!(role?.permissions?.has(P[name]) || everyone.permissions?.has(P[name]));
  // le bot ne peut accorder que les droits qu'il possède lui-même
  const botHas = (name) => !me?.permissions || me.permissions.has(P[name]);
  return ["ViewChannel", ...COPIED.filter(n => held(n) && botHas(n))];
}

// à ajouter à la création d'une catégorie de JDR (les salons en héritent)
async function getAccessOverwrites(guild) {
  try {
    return (await getAccessRoleIds(guild)).map(id => ({ id, allow: allowedNames(guild, id).map(n => P[n]) }));
  } catch (err) {
    console.log("[ACCES] lecture des rôles impossible :", err.message);
    return [];
  }
}

// null = retour à « hérité » : un droit retiré au rôle sur le serveur est aussi retiré des salons
function editFor(guild, roleId) {
  const allowed = allowedNames(guild, roleId);
  return Object.fromEntries(["ViewChannel", ...COPIED].map(n => [n, allowed.includes(n) ? true : null]));
}

// applique les rôles (tous, ou ceux indiqués) aux catégories et salons des JDR existants
async function syncAccessRoles(guild, onlyIds = null) {
  const ids = (await getAccessRoleIds(guild)).filter(id => !onlyIds || onlyIds.includes(id));
  if (!ids.length) return { roles: 0, jdrs: 0, channels: 0, failed: 0 };

  const r = await forEachJdrChannel(guild, async (ch) => {
    for (const id of ids) await ch.permissionOverwrites.edit(id, editFor(guild, id), { reason: "Accès staff aux JDR" });
  });
  return { roles: ids.length, ...r };
}

// après retrait d'une liste : on ne coupe l'accès que si le rôle n'est plus dans aucune
async function revokeAccessRole(guild, roleId) {
  if ((await getAccessRoleIds(guild)).includes(roleId)) return { kept: true, jdrs: 0, failed: 0 };

  const r = await forEachJdrChannel(guild, async (ch) => {
    if (ch.permissionOverwrites.cache.has(roleId)) await ch.permissionOverwrites.delete(roleId);
  });
  if ((await getSpecRoles(guild.id)).includes(roleId)) await applySpecRole(guild, roleId);
  return { kept: false, ...r };
}

// texte ajouté aux réponses après une mise à jour des salons
function syncNote(r) {
  let text = r.jdrs ? `\n🔄 ${r.jdrs} JDR existant(s) mis à jour` : "";
  if (r.failed) text += `\n⚠️ ${r.failed} salon(s) non modifié(s) : vérifie les permissions du bot (« Gérer les salons » / « Gérer les rôles »)`;
  return text;
}

// bouton « Synchroniser » : spectateurs puis gestionnaires / staff / modos (ces derniers sont prioritaires)
async function syncAllRoles(guild) {
  const access = await getAccessRoleIds(guild);
  const specs = (await getSpecRoles(guild.id))
    .filter(id => id !== guild.id && guild.roles.cache.has(id) && !access.includes(id));

  let failed = 0, jdrs = 0;
  for (const id of specs) {
    const r = await applySpecRole(guild, id);
    failed += r.failed;
    jdrs = Math.max(jdrs, r.jdrs);
  }
  const r = await syncAccessRoles(guild);
  return { roles: specs.length + r.roles, jdrs: Math.max(jdrs, r.jdrs), failed: failed + r.failed };
}

module.exports = { syncAllRoles, getAccessRoleIds, getAccessOverwrites, syncAccessRoles, revokeAccessRole, syncNote };
