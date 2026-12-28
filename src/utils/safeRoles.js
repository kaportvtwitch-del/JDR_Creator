// Rôles qu'un membre peut prendre lui-même avec un bouton, et choix proposés dans le panel
const { PermissionFlagsBits: P } = require("discord.js");
const { getAccessRoleIds } = require("./accessRoles");
const { getCmRoles } = require("../database/sessionRepository");
const { record } = require("./logs");
const { getAllJdr } = require("../database/jdrRepository");

// jamais de rôle à pouvoirs : n'importe quel membre peut cliquer
const DANGER = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageMessages, P.ManageWebhooks, P.KickMembers,
  P.BanMembers, P.ModerateMembers, P.MentionEveryone, P.ManageNicknames, P.ViewAuditLog, P.ManageThreads, P.MoveMembers, P.MuteMembers,
  P.DeafenMembers, P.ManageEvents, P.ManageGuildExpressions, P.ViewGuildInsights].filter(Boolean);
const safe = role => !!role && role.id !== role.guild.id && !role.managed && role.editable && !DANGER.some(p => role.permissions.has(p, false));

// rôles sans pouvoir sur Discord mais qui donnent des droits dans le bot (gestionnaires, staff, modos, CM, MJ d'un JDR)
async function reservedRoles(guild) {
  const [access, cm, jdrs] = await Promise.all([getAccessRoleIds(guild), getCmRoles(guild.id), getAllJdr(guild.id)]);
  return new Set([...access, ...cm, ...jdrs.map(j => j.mjRoleId)]);
}
// filtre à utiliser partout où un membre peut se donner un rôle
async function safeFor(guild) {
  const reserved = await reservedRoles(guild);
  return role => safe(role) && !reserved.has(role.id);
}

async function choices(guild) {
  const ok = await safeFor(guild);
  return {
    roles: [...guild.roles.cache.values()].filter(ok).sort((a, b) => b.position - a.position).map(r => ({ id: r.id, name: r.name })),
    channels: [...guild.channels.cache.values()].filter(c => c.type === 0 || c.type === 5).sort((a, b) => a.rawPosition - b.rawPosition).map(c => ({ id: c.id, name: c.name }))
  };
}

const logRole = (interaction, role, removed) => record(interaction.guild, "boutons", {
  title: removed ? "Rôle retiré" : "Rôle pris", text: `${removed ? "➖" : "➕"} <@&${role.id}>`, userId: interaction.user.id });

module.exports = { DANGER, reservedRoles, logRole, safeFor, choices };
