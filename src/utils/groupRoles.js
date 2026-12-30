const { ChannelType, OverwriteType, PermissionFlagsBits: P } = require("discord.js");
const { listGroups, setGroupRole, setGroupChannels, setGroupThread, getMembers, removeUserFromJdrGroups } = require("../database/groupRepository");
const { getSpecRoles } = require("../database/specRepository");
const { getAccessRoleIds } = require("./accessRoles");
const { getCoMjs } = require("../database/accessRepository");
const { getJdr } = require("../database/jdrRepository");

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
  await joinGroupThread(guild, group, userId);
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

async function takeGroupRole(guild, group, userId, jdr) {
  await leaveGroupThread(guild, group, userId, jdr);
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

  // la base : les droits de la catégorie (MJ, @everyone…), sans les joueurs, les autres groupes ni les spectateurs
  const groupIds = (await listGroups(jdr.id)).map(g => g.roleId);
  const overwrites = [...category.permissionOverwrites.cache.values()]
    .filter(o => o.id !== jdr.playersRoleId && !groupIds.includes(o.id) && !specIds.includes(o.id))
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

// ---------- fil privé du groupe, dans le salon général du JDR ----------
const plain = (name) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// salon textuel « général » de la catégorie, même renommé (💬-general, Général…) ; jamais le salon privé d'un groupe
async function findGeneral(guild, jdr) {
  const own = new Set((await listGroups(jdr.id)).map(g => g.textChannelId));
  return [...guild.channels.cache.values()]
    .filter(c => c.type === ChannelType.GuildText && c.parentId === (jdr.categoryId || jdr.id) && !own.has(c.id) && plain(c.name).includes("general"))
    .sort((a, b) => a.rawPosition - b.rawPosition)[0] || null;
}

const fetchThread = (guild, group) => (group.threadId ? guild.channels.fetch(group.threadId).catch(() => null) : null);

// MJ principal, MJ secondaires et porteurs du rôle MJ : ils restent dans le fil
async function threadMjIds(guild, jdr) {
  const holders = guild.roles.cache.get(jdr.mjRoleId)?.members.map(m => m.id) || [];
  return new Set([jdr.ownerId, ...(await getCoMjs(jdr.id)), ...holders].filter(Boolean));
}

// un fil archivé refuse les changements de participants : on le rouvre d'abord
async function editThreadMember(guild, group, userId, action) {
  const thread = await fetchThread(guild, group);
  if (!thread) return false;
  try {
    if (thread.archived) await thread.setArchived(false);
    await thread.members[action](userId);
    return true;
  } catch (err) {
    console.log("[GROUPE] participant du fil non modifié :", err.message);
    return false;
  }
}

const joinGroupThread = (guild, group, userId) => editThreadMember(guild, group, userId, "add");

async function leaveGroupThread(guild, group, userId, jdr) {
  if (!group.threadId || (jdr && (await threadMjIds(guild, jdr)).has(userId))) return;
  await editThreadMember(guild, group, userId, "remove");
}

// MJ secondaire ajouté ou retiré : même chose dans les fils de tous les groupes du JDR (sauf ceux où il joue)
async function syncMjThreads(guild, jdr, userId) {
  await guild.members.fetch({ user: userId, force: true }).catch(() => null); // rôles à jour juste après un changement
  const isMj = (await threadMjIds(guild, jdr)).has(userId);
  for (const group of await listGroups(jdr.id)) {
    if (!group.threadId) continue;
    if (isMj) await joinGroupThread(guild, group, userId);
    else if (!group.members.includes(userId)) await leaveGroupThread(guild, group, userId, jdr);
  }
}

async function ensureGroupThread(guild, jdr, group) {
  const existing = await fetchThread(guild, group);
  if (existing) return { thread: existing, created: false };

  const general = await findGeneral(guild, jdr);
  if (!general) return { error: "general" };

  let thread;
  try {
    thread = await general.threads.create({
      name: group.name.slice(0, 100),
      type: ChannelType.PrivateThread,
      invitable: false,
      autoArchiveDuration: 10080, // 7 jours sans message : archivé par Discord, un message le rouvre
      reason: `Fil du groupe « ${group.name} »`
    });
  } catch (err) {
    console.log("[GROUPE] création du fil impossible :", err.message);
    return { error: "thread" };
  }
  await setGroupThread(group.id, thread.id);
  group.threadId = thread.id;

  await fillThread(guild, jdr, group);
  return { thread, created: true };
}

// MJ et joueurs du groupe ajoutés au fil ; renvoie le nombre d'échecs (membres partis du serveur : ignorés)
async function fillThread(guild, jdr, group) {
  let failed = 0;
  for (const userId of new Set([...(await threadMjIds(guild, jdr)), ...(group.members || [])])) {
    if (!(await guild.members.fetch(userId).catch(() => null))) continue;
    if (!(await joinGroupThread(guild, group, userId))) failed++;
  }
  return failed;
}

// ---------- fil déjà créé par une personne ----------
// salons textuels du JDR, sans les salons privés des groupes (les autres joueurs n'y ont pas accès)
function threadParents(guild, jdr, groups) {
  const own = new Set(groups.map(g => g.textChannelId));
  return [...guild.channels.cache.values()].filter(c => c.type === ChannelType.GuildText && c.parentId === (jdr.categoryId || jdr.id) && !own.has(c.id));
}

// fils du JDR pas encore reliés à un groupe, archivés compris ; gardés 20 s, le temps de taper une recherche
const threadCache = new Map();
async function listFreeThreads(guild, jdr) {
  const groups = await listGroups(jdr.id);
  const parents = threadParents(guild, jdr, groups);
  let hit = threadCache.get(jdr.id);
  if (!hit || Date.now() - hit.at > 20e3) {
    hit = { at: Date.now(), list: (async () => {
      const ask = (label, fn) => fn().then(r => [...r.threads.values()], (err) => { console.log(`[GROUPE] fils ${label} illisibles :`, err.message); return []; });
      const found = await Promise.all([
        ask("actifs", () => guild.channels.fetchActiveThreads()),
        ...parents.flatMap(p => ["public", "private"].map(type => ask(`archivés (${type})`, () => p.threads.fetchArchived({ type, limit: 100, ...(type === "private" ? { fetchAll: true } : {}) }))))
      ]);
      return [...new Map(found.flat().map(t => [t.id, t])).values()];
    })() };
    threadCache.set(jdr.id, hit);
    setTimeout(() => { if (threadCache.get(jdr.id) === hit) threadCache.delete(jdr.id); }, 20e3).unref();
  }
  const used = new Set(groups.map(g => g.threadId)), names = new Map(parents.map(p => [p.id, p.name]));
  return (await hit.list).filter(t => names.has(t.parentId) && !used.has(t.id))
    .sort((a, b) => !!a.archived - !!b.archived || a.name.localeCompare(b.name, "fr"))
    .map(t => ({ id: t.id, label: `🧵 ${t.name.slice(0, 50)} · #${names.get(t.parentId).slice(0, 25)}${t.archived ? " (archivé)" : ""}` }));
}

async function linkThread(guild, jdr, group, threadId) {
  if (await fetchThread(guild, group)) return { error: `**${group.name}** a déjà un fil : détache-le d’abord` };
  const groups = await listGroups(jdr.id);
  const thread = /^\d{17,20}$/.test(threadId) ? await guild.channels.fetch(threadId).catch(() => null) : null;
  if (!thread?.isThread?.() || !threadParents(guild, jdr, groups).some(p => p.id === thread.parentId)) return { error: "Fil introuvable dans les salons de ce JDR : choisis-le dans la liste" };
  if (groups.some(g => g.threadId === thread.id)) return { error: "Ce fil est déjà relié à un autre groupe" };

  await setGroupThread(group.id, thread.id, true);
  Object.assign(group, { threadId: thread.id, threadLinked: true });
  return { thread, failed: await fillThread(guild, jdr, group), isPublic: thread.type !== ChannelType.PrivateThread };
}

async function unlinkThread(group) {
  await setGroupThread(group.id, null);
  Object.assign(group, { threadId: null, threadLinked: false });
}

// Ce que le MJ a coché : salon texte, vocal, fil. made / kept : liens Discord ; errors : textes à afficher
const SPACE_ERRORS = {
  role: "rôle du groupe introuvable et impossible à créer (« Gérer les rôles » ?)",
  category: "catégorie du JDR introuvable",
  channels: "salon(s) non créé(s) : vérifie la permission « Gérer les salons » du bot",
  general: "fil non créé : aucun salon textuel contenant « general » dans la catégorie du JDR",
  thread: "fil non créé : le bot doit pouvoir « Créer des fils privés » et « Gérer les fils » dans le salon général"
};
async function createGroupSpaces(guild, jdr, group, wanted) {
  const made = [], kept = [], errors = [];
  if (wanted.text || wanted.voice) {
    const before = new Set([group.textChannelId, group.voiceChannelId]);
    const r = await ensureGroupChannels(guild, jdr, group, wanted);
    for (const c of [wanted.text && r.text, wanted.voice && r.voice]) if (c) (before.has(c.id) ? kept : made).push(`<#${c.id}>`);
    if (r.error) errors.push(SPACE_ERRORS[r.error]);
  }
  if (wanted.thread) {
    const r = await ensureGroupThread(guild, jdr, group);
    if (r.thread) (r.created ? made : kept).push(`<#${r.thread.id}>`);
    else errors.push(SPACE_ERRORS[r.error]);
  }
  return { made, kept, errors };
}

// salon_texte, salon_vocal, fil : le fil est proposé à la place du salon texte, qui reste possible s'il est demandé
function wantedSpaces(options) {
  const thread = options.getBoolean("fil") === true, text = options.getBoolean("salon_texte");
  return { text: text ?? !thread, voice: options.getBoolean("salon_vocal") !== false, thread };
}

async function deleteGroupChannels(guild, group) {
  // un fil relié existait avant le groupe : on ne supprime pas ses messages
  for (const id of [group.threadLinked ? null : group.threadId, group.textChannelId, group.voiceChannelId]) {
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
  const jdr = await getJdr(guild.id, jdrId);
  for (const group of await listGroups(jdrId)) {
    if (group.members.includes(userId)) await takeGroupRole(guild, group, userId, jdr);
  }
  await removeUserFromJdrGroups(jdrId, userId);
}

module.exports = {
  ensureGroupRole,
  createGroupSpaces,
  listFreeThreads,
  linkThread,
  unlinkThread,
  wantedSpaces,
  joinGroupThread,
  leaveGroupThread,
  syncMjThreads,
  deleteGroupChannels,
  giveGroupRole,
  takeGroupRole,
  deleteGroupRole,
  deleteJdrGroupRoles,
  removeUserFromJdrGroupsWithRoles
};
