const { isAllowed } = require("./permissions");
const { isCoMj } = require("../database/accessRepository");

// Trois niveaux sur un JDR :
//  - canOwnJdr    : MJ principal (propriétaire) + gestionnaires/admins   → désigner les MJ secondaires
//  - canManageJdr : + rôle MJ du JDR                                      → profil, rappels, salon d'annonces
//  - canRunJdr    : + MJ secondaires                                      → joueurs, groupes, sessions
async function canOwnJdr(interaction, jdr) {
  if (!jdr) return false;
  if (jdr.ownerId === interaction.user.id) return true;
  return isAllowed(interaction);
}

async function canManageJdr(interaction, jdr) {
  if (!jdr) return false;
  if (await canOwnJdr(interaction, jdr)) return true;
  return interaction.member.roles.cache.has(jdr.mjRoleId);
}

async function canRunJdr(interaction, jdr) {
  if (!jdr) return false;
  if (await canManageJdr(interaction, jdr)) return true;
  return isCoMj(jdr.id, interaction.user.id);
}

// MJ affiché pour une session : le MJ secondaire qui l'a créée, sinon le MJ principal
async function sessionMjId(jdr, createdBy) {
  if (createdBy && createdBy !== jdr.ownerId && (await isCoMj(jdr.id, createdBy))) return createdBy;
  return jdr.ownerId;
}

module.exports = { canOwnJdr, canManageJdr, canRunJdr, sessionMjId };
