// Permissions données au rôle MJ dans la catégorie de son JDR, réglables par serveur.
// « Voir le salon » reste toujours actif ; « Administrateur » n'est jamais proposé.
const { PermissionFlagsBits: P } = require("discord.js");
const db = require("../database/mysql");

const LIST = [ // [clé Discord, libellé, coché par défaut]
  ["ManageChannels", "Gérer les salons", 1], ["ManageRoles", "Gérer les permissions (staff compris)", 0],
  ["ManageMessages", "Gérer les messages", 1], ["SendMessages", "Envoyer des messages", 1],
  ["ReadMessageHistory", "Voir l’historique des messages", 1], ["ManageThreads", "Gérer les fils", 1],
  ["CreatePublicThreads", "Créer des fils publics", 1], ["CreatePrivateThreads", "Créer des fils privés", 1],
  ["SendMessagesInThreads", "Écrire dans les fils", 1], ["Connect", "Se connecter au vocal", 1],
  ["Speak", "Parler", 1], ["UseVAD", "Utiliser la détection de voix", 1], ["MuteMembers", "Rendre des membres muets", 1],
  ["DeafenMembers", "Mettre des membres en sourdine", 1], ["MoveMembers", "Déplacer des membres", 1],
  ["Stream", "Partager son écran / vidéo", 0], ["PrioritySpeaker", "Voix prioritaire", 0],
  ["AttachFiles", "Joindre des fichiers", 0], ["EmbedLinks", "Intégrer des liens", 0], ["AddReactions", "Ajouter des réactions", 0],
  ["UseExternalEmojis", "Émojis externes", 0], ["MentionEveryone", "Mentionner @everyone et tous les rôles", 0],
  ["ManageWebhooks", "Gérer les webhooks", 0], ["ManageEvents", "Gérer les événements", 0], ["CreateInstantInvite", "Créer des invitations", 0]
];

let ready = null;
const ensure = () => ready || (ready = db.query("CREATE TABLE IF NOT EXISTS jdr_mj_permset (guildId VARCHAR(32) PRIMARY KEY, perms TEXT)")
  .catch(err => { ready = null; throw err; }));

async function getPerms(guildId) {
  await ensure();
  const [rows] = await db.execute("SELECT perms FROM jdr_mj_permset WHERE guildId = ?", [guildId]);
  return rows.length ? JSON.parse(rows[0].perms) : LIST.filter(p => p[2]).map(p => p[0]);
}
async function setPerms(guildId, keys) {
  await ensure();
  const json = JSON.stringify(LIST.map(p => p[0]).filter(k => keys.includes(k)));
  await db.execute("INSERT INTO jdr_mj_permset (guildId, perms) VALUES (?, ?) ON DUPLICATE KEY UPDATE perms = VALUES(perms)", [guildId, json]);
}

// coché = autorisé, décoché = neutre. Le bot ne touche qu'aux droits qu'il possède lui-même.
async function applyTo(guild, category, mjRoleId) {
  const selected = await getPerms(guild.id);
  const mine = guild.members.me.permissions;
  const keys = LIST.map(p => p[0]).filter(k => mine.has(P[k]));
  const wanted = { ViewChannel: true };
  for (const k of keys) wanted[k] = selected.includes(k) ? true : null;
  let changed = false;
  for (const ch of [category, ...guild.channels.cache.filter(c => c.parentId === category.id).values()]) {
    const cur = ch.permissionOverwrites.cache.get(mjRoleId);
    if (Object.entries(wanted).every(([k, v]) => !!cur?.allow.has(P[k]) === !!v)) continue;
    await ch.permissionOverwrites.edit(mjRoleId, wanted, { reason: "Permissions des MJ (panel)" });
    changed = true;
  }
  return changed;
}

module.exports = { LIST, getPerms, setPerms, applyTo };
