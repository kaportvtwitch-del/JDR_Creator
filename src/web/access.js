const { getAllJdr } = require("../database/jdrRepository");
const { isAdmin, isAllowed } = require("../utils/permissions");
const { canViewWeek } = require("../utils/sessionUtils");
const { MENUS } = require("./menus");

// Les fonctions de permissions du bot lisent interaction.guild / member / user :
// on leur donne exactement ça, avec le vrai membre Discord (mêmes règles que sur Discord).
const asInteraction = (guild, member) => ({ guild, member, user: member.user, client: guild.client });

async function getAccess(guild, member) {
  const ctx = asInteraction(guild, member);

  const admin = isAdmin(ctx);
  const staff = await isAllowed(ctx);
  const cm = await canViewWeek(ctx);

  const jdrs = await getAllJdr(guild.id);
  const own = jdrs.filter(j => j.ownerId === member.id || member.roles.cache.has(j.mjRoleId));
  const mj = staff || own.length > 0;

  // JDR que cette personne peut gérer (tous pour le staff)
  const manageable = staff ? jdrs : own;

  // planning de la semaine : gestionnaires, CM et MJ (un MJ n'est pas forcément CM, et inversement)
  const week = cm || mj;

  return { admin, staff, cm, mj, week, jdrs, manageable, all: true };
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
