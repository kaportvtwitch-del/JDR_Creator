const { ChannelType, OverwriteType, PermissionFlagsBits: P } = require("discord.js");
const { listGroups, setGroupRole, setGroupChannels, getMembers, removeUserFromJdrGroups } = require("../database/groupRepository");
const { getSpecRoles } = require("../database/specRepository");
const { getAccessRoleIds } = require("./accessRoles");

// Rôle Discord d'un groupe : purement visuel (aucune permission), mentionnable.
// Créé avec le groupe, donné aux joueurs ajoutés, retiré avec eux, supprimé avec le groupe ou le JDR.

async function fetchRole(guild, roleId) {
  if (!roleId) return null;
  return guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null)) || null;
}

// Nom du rôle : « nomdujdr_nomdugroupe » (comme joueurs_nomdujdr / mj_nomdujdr)
const roleName = (jdr, group) => `${jdr.name}_${group.name}`.slice(0, 100);

// Retrouve le rôle du groupe, ou le (re)crée et le donne aux joueurs déjà dans le groupe.
// Renvoie null si Discord refuse (permission « Gérer les rôles » manquante, 250 rôles atteints…).
async function ensureGroupRole(guild, group, jdr) {
  const existing = await fetchRole(guild, group.roleId);
  if (existing) {
    // rôles créés avec l'ancien nom (celui du groupe seul) : on les renomme
    if (existing.name !== roleName(jdr, group)) await existing.setName(roleName(jdr, group)).catch(() => {});
    return existing;
  }

  let role;
  try {
    role = await guild.roles.create({
      name: roleName(jdr, group),
      permissions: [],
      mentionable: true,
      hoist: false,
      reason: `Groupe JDR « ${group.name} »`
    });
  } catch (err) {
    console.log("[GROUPE] création du rôle impossible :", err.message);
    return null;
  }

  await setGroupRole(group.id, role.id);
  group.roleId = role.id;

  const ids = group.members || (await getMembers(group.id));
  for (const userId of ids) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (member) await member.roles.add(role).catch(() => {});
  }

  return role;
}

async function giveGroupRole(guild, group, userId, jdr) {
  const role = await ensureGroupRole(guild, group, jdr);
  if (!role) return false;

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return false;

  try {
    await member.roles.add(role, `Ajouté au groupe « ${group.name} »`);
    return true;
  } catch (err) {
    console.log("[GROUPE] rôle non donné :", err.message);
    return false;
  }
}

async function takeGroupRole(guild, group, userId) {
  const role = await fetchRole(guild, group.roleId);
  if (!role) return;

  const member = await guild.members.fetch(userId).catch(() => null);
  if (member) await member.roles.remove(role, `Retiré du groupe « ${group.name} »`).catch(() => {});
}

async function deleteGroupRole(guild, group) {
  const role = await fetchRole(guild, group.roleId);
  if (role) await role.delete(`Groupe « ${group.name} » supprimé`).catch(() => {});
}

// Salons privés du groupe (texte et/ou vocal), dans la catégorie du JDR : le groupe et les MJ les voient ;
// les autres joueurs du JDR et les spectateurs, non. Le MJ les gère comme le reste de sa catégorie.
async function ensureGroupChannels(guild, jdr, group, wanted = { text: true, voice: true }) {
  const role = await ensureGroupRole(guild, group, jdr);
  if (!role) return { error: "role" };

  const category = guild.channels.cache.get(jdr.categoryId || jdr.id);
  if (!category) return { error: "category" };

  let text = group.textChannelId ? await guild.channels.fetch(group.textChannelId).catch(() => null) : null;
  let voice = group.voiceChannelId ? await guild.channels.fetch(group.voiceChannelId).catch(() => null) : null;
  const needText = wanted.text && !text;
  const needVoice = wanted.voice && !voice;
  if (!needText && !needVoice) return { text, voice, created: false };

  const accessIds = await getAccessRoleIds(guild).catch(() => []); // staff, modos, gestionnaires : gardent l'accès
  const specIds = (await getSpecRoles(guild.id).catch(() => [])).filter(id => guild.roles.cache.has(id) && !accessIds.includes(id));
  const botId = guild.members.me?.id || guild.client?.user?.id;

  // la base : les droits de la catégorie (MJ, @everyone…), sans le rôle des joueurs ni les spectateurs
  const overwrites = [...category.permissionOverwrites.cache.values()]
    .filter(o => o.id !== jdr.playersRoleId && !specIds.includes(o.id))
    .map(o => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }));

  overwrites.push({ id: jdr.playersRoleId, type: OverwriteType.Role, deny: [P.ViewChannel] });
  for (const id of specIds) overwrites.push({ id, type: OverwriteType.Role, deny: [P.ViewChannel] });

  overwrites.push({
    id: role.id,
    type: OverwriteType.Role,
    allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks, P.AddReactions,
      P.SendMessagesInThreads, P.Connect, P.Speak, P.Stream, P.UseVAD]
  });

  if (botId) {
    overwrites.push({ id: botId, type: OverwriteType.Member, allow: [P.ViewChannel, P.ManageChannels, P.SendMessages, P.Connect] });
  }

  const slug = group.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "groupe";

  try {
    if (needText) {
      text = await guild.channels.create({
        name: `💬-${slug}`.slice(0, 100),
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: overwrites,
        reason: `Salon du groupe « ${group.name} »`
      });
    }
    if (needVoice) {
      voice = await guild.channels.create({
        name: `🔊-${slug}`.slice(0, 100),
        type: ChannelType.GuildVoice,
        parent: category.id,
        permissionOverwrites: overwrites,
        reason: `Vocal du groupe « ${group.name} »`
      });
    }
  } catch (err) {
    console.log("[GROUPE] création des salons impossible :", err.message);
    if (text || voice) await setGroupChannels(group.id, text?.id || null, voice?.id || null);
    return { error: "channels", text, voice };
  }

  await setGroupChannels(group.id, text?.id || null, voice?.id || null);
  group.textChannelId = text?.id || null;
  group.voiceChannelId = voice?.id || null;
  return { text, voice, created: true };
}

async function deleteGroupChannels(guild, group) {
  for (const id of [group.textChannelId, group.voiceChannelId]) {
    if (!id) continue;
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (ch) await ch.delete(`Groupe « ${group.name} » supprimé`).catch(() => {});
  }
}

// Suppression d'un JDR : rôles et salons de ses groupes partent (les groupes eux-mêmes sont purgés avec le JDR)
async function deleteJdrGroupRoles(guild, jdrId) {
  try {
    for (const group of await listGroups(jdrId)) {
      await deleteGroupChannels(guild, group);
      await deleteGroupRole(guild, group);
    }
  } catch (err) {
    console.log("[GROUPE] suppression des rôles de groupes impossible :", err.message);
  }
}

// Joueur retiré du JDR : il perd ses rôles de groupe et sort des groupes
async function removeUserFromJdrGroupsWithRoles(guild, jdrId, userId) {
  for (const group of await listGroups(jdrId)) {
    if (group.members.includes(userId)) await takeGroupRole(guild, group, userId);
  }
  await removeUserFromJdrGroups(jdrId, userId);
}

module.exports = {
  ensureGroupRole,
  ensureGroupChannels,
  deleteGroupChannels,
  giveGroupRole,
  takeGroupRole,
  deleteGroupRole,
  deleteJdrGroupRoles,
  removeUserFromJdrGroupsWithRoles
};
