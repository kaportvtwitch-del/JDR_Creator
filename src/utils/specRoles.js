const { PermissionFlagsBits: P } = require("discord.js");
const { getAllJdr } = require("../database/jdrRepository");
const { getSpecRoles } = require("../database/specRepository");
const { listGroups } = require("../database/groupRepository");
const { specAccess } = require("../database/channelAccessRepository");

// Spectateur = lit les salons et se connecte aux vocaux. Écriture et parole refusées :
// les MJ et les joueurs gardent leurs droits (un « autoriser » l'emporte toujours sur un « refuser » entre rôles).
const ALLOW = [P.ViewChannel, P.ReadMessageHistory, P.Connect];
const DENY = [P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads, P.Speak];

const EDIT = {
  ViewChannel: true,
  ReadMessageHistory: true,
  Connect: true,
  SendMessages: false,
  SendMessagesInThreads: false,
  CreatePublicThreads: false,
  CreatePrivateThreads: false,
  Speak: false
};

// Permissions à ajouter à la création d'une catégorie de JDR (les salons en héritent)
async function getSpecOverwrites(guild) {
  try {
    const ids = await getSpecRoles(guild.id);
    return ids
      .filter(id => id !== guild.id && guild.roles.cache.has(id))
      .map(id => ({ id, allow: ALLOW, deny: DENY }));
  } catch (err) {
    console.log("[SPEC] lecture des rôles spectateurs impossible :", err.message);
    return [];
  }
}

// catégorie + salons d'un JDR
function jdrChannels(guild, jdr) {
  const category = guild.channels.cache.get(jdr.categoryId || jdr.id);
  if (!category) return [];
  const children = [...guild.channels.cache.values()].filter(c => c.parentId === category.id && !c.isThread?.());
  return [category, ...children];
}

// petits paquets en parallèle (Discord limite le débit par salon)
async function inBatches(items, size, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += size) {
    results.push(...(await Promise.allSettled(items.slice(i, i + size).map(fn))));
  }
  return results;
}

async function forEachJdrChannel(guild, fn) {
  const channels = [];
  let jdrs = 0;

  for (const jdr of await getAllJdr(guild.id)) {
    const list = jdrChannels(guild, jdr);
    if (!list.length) continue;
    jdrs++;
    channels.push(...list);
  }

  const results = await inBatches(channels, 6, fn);
  const failed = results.filter(r => r.status === "rejected").length;
  return { jdrs, channels: channels.length, failed };
}

// Donne le rôle aux JDR déjà existants
// (salons privés des groupes : toujours cachés aux spectateurs)
async function applySpecRole(guild, roleId) {
  const hidden = new Set(), jdrs = await getAllJdr(guild.id);
  const chosen = await specAccess(jdrs.map(j => j.id)); // accès choisis par les MJ (Accès aux salons)
  for (const jdr of jdrs) {
    for (const g of await listGroups(jdr.id)) hidden.add(g.textChannelId).add(g.voiceChannelId);
  }
  return forEachJdrChannel(guild, (ch) => {
    const own = chosen.get(ch.id) || (hidden.has(ch.id) ? null : chosen.get(ch.parentId)); // salon ajouté depuis : comme sa catégorie
    return ch.permissionOverwrites.edit(roleId, own ? { ...EDIT, ...own } : hidden.has(ch.id) ? { ViewChannel: false } : EDIT);
  });
}

// Retire le rôle des JDR existants
const removeSpecRole = (guild, roleId) =>
  forEachJdrChannel(guild, async (ch) => {
    if (ch.permissionOverwrites.cache.has(roleId)) await ch.permissionOverwrites.delete(roleId);
  });

module.exports = { getSpecOverwrites, applySpecRole, removeSpecRole, jdrChannels, forEachJdrChannel };
