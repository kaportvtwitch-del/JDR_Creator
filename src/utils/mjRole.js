const { getAllJdr } = require("../database/jdrRepository");
const { getKindRoles, getCoMjs, getGuildCoMjs, getCoMjJdrIds } = require("../database/accessRepository");

// Rôle « MJ » unique du serveur, donné automatiquement aux MJ principaux et aux MJ secondaires.
// Il est enregistré avec les autres rôles d'accès (jdr_access_roles, type « mjrole »), un seul par serveur.
const KIND = "mjrole";
const REASON = "Rôle MJ automatique";

// rôle défini ET encore présent sur le serveur (sinon null)
async function getMjRoleId(guild) {
  const [id] = await getKindRoles(guild.id, KIND);
  return id && guild.roles.cache.has(id) ? id : null;
}

// qui doit avoir le rôle : MJ principaux, MJ secondaires, et porteurs du rôle « mj_… » d'un JDR
async function expectedMjIds(guild) {
  const [jdrs, co] = await Promise.all([getAllJdr(guild.id), getGuildCoMjs(guild.id)]);
  await guild.members.fetch();

  const ids = new Set(co);
  const jdrRoles = new Set(jdrs.map(j => j.mjRoleId).filter(Boolean));
  for (const j of jdrs) if (j.ownerId) ids.add(j.ownerId);
  for (const m of guild.members.cache.values()) {
    if (!m.user.bot && [...jdrRoles].some(id => m.roles.cache.has(id))) ids.add(m.id);
  }
  return ids;
}

// met le rôle d'une personne à jour (ajout si elle est MJ, retrait sinon) : appelé après chaque changement de MJ
// renvoie un avertissement à afficher si le rôle n'a pas pu être mis à jour (sinon "")
async function refreshMjRole(guild, userId) {
  try {
    const roleId = await getMjRoleId(guild);
    if (!roleId || !userId) return "";

    const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null); // force : rôles à jour juste après un retrait
    if (!member) return "";

    const jdrs = await getAllJdr(guild.id);
    const isMj =
      jdrs.some(j => j.ownerId === userId || (j.mjRoleId && member.roles.cache.has(j.mjRoleId))) ||
      (await getCoMjJdrIds(guild.id, userId)).size > 0;

    const has = member.roles.cache.has(roleId);
    if (isMj && !has) await member.roles.add(roleId, REASON);
    else if (!isMj && has) await member.roles.remove(roleId, REASON);
    return "";
  } catch (err) {
    console.log("[MJ_ROLE]", err.message);
    return "\n⚠️ Rôle MJ automatique non mis à jour : vérifie que le rôle du bot est au-dessus du rôle MJ";
  }
}

// toutes les personnes MJ d'un JDR : à lire AVANT de supprimer son rôle et ses données
async function jdrMjIds(guild, jdr) {
  await guild.members.fetch().catch(() => {});
  const holders = guild.roles.cache.get(jdr.mjRoleId)?.members.map(x => x.id) || [];
  return [...new Set([jdr.ownerId, ...(await getCoMjs(jdr.id)), ...holders].filter(Boolean))];
}

// donne le rôle à tous les MJ actuels (ne retire jamais rien : un rôle choisi par erreur ne vide personne)
async function syncMjRole(guild) {
  const roleId = await getMjRoleId(guild);
  if (!roleId) return null;

  const r = { mjs: 0, added: 0, failed: 0 };
  for (const id of await expectedMjIds(guild)) {
    const member = guild.members.cache.get(id);
    if (!member) continue;
    r.mjs++;
    if (member.roles.cache.has(roleId)) continue;
    try {
      await member.roles.add(roleId, REASON);
      r.added++;
    } catch (err) {
      console.log("[MJ_ROLE]", err.message);
      r.failed++;
    }
  }
  return r;
}

// retire un ancien rôle aux MJ (changement ou suppression du rôle MJ) ; les autres porteurs ne sont pas touchés
async function revokeMjRole(guild, roleId) {
  const r = { removed: 0, failed: 0 };
  if (!guild.roles.cache.has(roleId)) return r;

  for (const id of await expectedMjIds(guild)) {
    const member = guild.members.cache.get(id);
    if (!member || !member.roles.cache.has(roleId)) continue;
    try {
      await member.roles.remove(roleId, REASON);
      r.removed++;
    } catch (err) {
      console.log("[MJ_ROLE]", err.message);
      r.failed++;
    }
  }
  return r;
}

const syncNote = (r) => r
  ? `\n🔄 ${r.added} MJ ajouté(s) au rôle (${r.mjs} MJ au total)` +
    (r.failed ? `\n⚠️ ${r.failed} échec(s) : le rôle du bot doit être au-dessus du rôle MJ` : "")
  : "";

module.exports = { KIND, getMjRoleId, refreshMjRole, jdrMjIds, syncMjRole, revokeMjRole, syncNote };
