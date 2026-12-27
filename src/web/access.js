const { getAllJdr } = require("../database/jdrRepository");
const { getCoMjJdrIds } = require("../database/accessRepository");
const { isAdmin, isAllowed } = require("../utils/permissions");
const { getCmRoles } = require("../database/sessionRepository");
const { MENUS } = require("./menus");

// Les fonctions de permissions du bot lisent interaction.guild / member / user :
// on leur donne exactement ça, avec le vrai membre Discord (mêmes règles que sur Discord).
const asInteraction = (guild, member) => ({ guild, member, user: member.user, client: guild.client });

async function getAccess(guild, member) {
  const ctx = asInteraction(guild, member);

  const admin = isAdmin(ctx);
  const [staff, cmRoles, jdrs, co] = await Promise.all([
    isAllowed(ctx),
    getCmRoles(guild.id),
    getAllJdr(guild.id),
    getCoMjJdrIds(guild.id, member.id)
  ]);
  const cm = staff || cmRoles.some(id => member.roles.cache.has(id)); // même règle que canViewWeek
  const isFull = (j) => j.ownerId === member.id || member.roles.cache.has(j.mjRoleId);

  // manageable : joueurs, groupes, sessions (MJ secondaire compris)
  // full : + profil, rappels, annonces — owned : + désigner les MJ secondaires
  const manageable = staff ? jdrs : jdrs.filter(j => isFull(j) || co.has(j.id));
  const full = staff ? jdrs : jdrs.filter(isFull);
  const owned = staff ? jdrs : jdrs.filter(j => j.ownerId === member.id);

  const mj = staff || manageable.length > 0;
  const mjfull = staff || full.length > 0;
  const mjowner = staff || owned.length > 0;

  // planning de la semaine : gestionnaires, CM et MJ (un MJ n'est pas forcément CM, et inversement)
  const player = jdrs.filter(j => member.roles.cache.has(j.playersRoleId));
  const week = cm || mj || player.length > 0;
  const ownIds = new Set([...manageable, ...player].map(j => j.id)); // descriptifs visibles hors CM

  return { admin, staff, cm, mj, mjfull, mjowner, week, ownIds, jdrs, manageable, full, owned, all: true };
}

const visibleMenus = (access) =>
  MENUS
    .filter(m => access[m.level])
    .map(m => ({ ...m, sections: m.sections.filter(s => access[s.level || m.level]) }))
    .filter(m => m.sections.length);

// Une commande est utilisable si elle figure dans une section visible
function allowedCommands(access) {
  const set = new Set();
  for (const m of visibleMenus(access)) for (const s of m.sections) for (const c of s.commands) set.add(c);
  return set;
}

module.exports = { getAccess, visibleMenus, allowedCommands, asInteraction };
