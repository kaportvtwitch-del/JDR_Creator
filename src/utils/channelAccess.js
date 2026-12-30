// Accès aux salons d'un JDR réglés par son MJ (panel web) : joueurs, groupes et spectateurs, dans sa catégorie uniquement.
// Le bot écrit les permissions : le MJ n'a pas besoin de « Gérer les permissions » et ne peut pas toucher au staff.
const { ChannelType: T, PermissionFlagsBits: P } = require("discord.js");
const { getSpecRoles } = require("../database/specRepository");
const { listGroups } = require("../database/groupRepository");
const { specAccess, saveSpecAccess } = require("../database/channelAccessRepository");
const { getAccessRoleIds } = require("./accessRoles");
const { jdrChannels } = require("./specRoles");

// Seulement des droits que le bot donne aussi en clair au staff, aux MJ et aux joueurs : refuser l'un d'eux
// à « spectateur » ne le retire donc pas à un membre du staff ou à un joueur qui a aussi ce rôle.
const PERMS = [
  ["ViewChannel", "Voir le salon"], ["SendMessages", "Écrire"], ["SendMessagesInThreads", "Répondre dans les fils"],
  ["CreatePublicThreads", "Créer des fils"], ["Connect", "Se connecter au vocal"], ["Speak", "Parler"]
];
const KEYS = PERMS.map(p => p[0]);
const KINDS = {
  text: ["ViewChannel", "SendMessages", "SendMessagesInThreads", "CreatePublicThreads"],
  forum: ["ViewChannel", "SendMessages", "SendMessagesInThreads"],
  voice: ["ViewChannel", "Connect", "Speak", "SendMessages"],
  category: KEYS
};
const kindOf = (c) => (c.type === T.GuildCategory ? "category" : [T.GuildVoice, T.GuildStageVoice].includes(c.type) ? "voice" : [T.GuildForum, T.GuildMedia].includes(c.type) ? "forum" : "text");

// cibles réglables, dans l'ordre : joueurs, groupes, spectateurs. Un rôle de l'équipe ou du MJ n'en fait jamais partie.
async function targets(guild, jdr) {
  const team = new Set([...await getAccessRoleIds(guild), jdr.mjRoleId, guild.id]);
  const ok = (id) => id && guild.roles.cache.has(id) && !team.has(id);
  const groups = await listGroups(jdr.id), out = [];
  if (ok(jdr.playersRoleId)) out.push({ key: "players", label: "🎭 Joueurs", roles: [jdr.playersRoleId] });
  for (const g of groups) if (ok(g.roleId)) out.push({ key: `g${g.id}`, label: `👥 ${g.name}`, roles: [g.roleId] });
  const spec = (await getSpecRoles(guild.id)).filter(id => ok(id) && !out.some(t => t.roles.includes(id)));
  if (spec.length) out.push({ key: "spec", label: "👀 Spectateurs", roles: spec });
  return { list: out, groups };
}

const has = (channel, target, key) => target.roles.every(id => !!channel.permissionsFor(id)?.has(P[key], false));
const read = (channel, target) => Object.fromEntries(KINDS[kindOf(channel)].map(k => [k, has(channel, target, k)]));

async function view(guild, jdr) {
  const { list, groups } = await targets(guild, jdr), channels = jdrChannels(guild, jdr), players = list.find(t => t.key === "players");
  const owner = new Map(groups.flatMap(g => [[g.textChannelId, g.name], [g.voiceChannelId, g.name]]).filter(([id]) => id));
  return {
    perms: PERMS.map(([key, label]) => ({ key, label })), targets: list.map(({ key, label }) => ({ key, label })),
    channels: channels.sort((a, b) => (a.type === T.GuildCategory ? -1 : b.type === T.GuildCategory ? 1 : a.rawPosition - b.rawPosition)).map(c => ({
      id: c.id, name: c.name, kind: kindOf(c), keys: KINDS[kindOf(c)], group: owner.get(c.id) || null, private: owner.has(c.id) || !!(players && !has(c, players, "ViewChannel")),
      values: Object.fromEntries(list.map(t => [t.key, read(c, t)]))
    }))
  };
}

// un rôle qui ne voit pas le salon n'y a aucun autre droit : sinon, un « écrire » resté aux joueurs vaudrait pour un groupe qui, lui, voit le salon
function clean(list, raw) {
  const out = {};
  for (const { key } of list) {
    const v = raw?.[key];
    if (!v || typeof v !== "object") continue;
    out[key] = Object.fromEntries(KEYS.filter(k => typeof v[k] === "boolean").map(k => [k, v[k]]));
    if (out[key].ViewChannel === false && !(key[0] === "g" && out.players?.ViewChannel)) for (const k of Object.keys(out[key])) out[key][k] = false;
  }
  return out;
}

const busy = new Set();
// raw : { target, values: { cible: { droit: booléen } }, sync: [salons] } ; sync ne sert que si target est la catégorie
async function save(guild, jdr, raw) {
  const { list } = await targets(guild, jdr), channels = jdrChannels(guild, jdr), main = channels.find(c => c.id === String(raw?.target));
  if (!main) return { error: "Ce salon n’est plus dans la catégorie du JDR" };
  const isCategory = kindOf(main) === "category", values = clean(list, raw.values);
  const sync = new Set(isCategory && Array.isArray(raw.sync) ? raw.sync.map(String) : []);
  const todo = [main, ...channels.filter(c => c !== main && sync.has(c.id))];
  if (busy.has(jdr.id)) return { error: "Un réglage est déjà en cours sur ce JDR, patiente un instant" };
  busy.add(jdr.id);
  let failed = 0;
  try {
    const known = await specAccess([jdr.id]), spec = list.find(t => t.key === "spec");
    // salons laissés de côté : leur accès actuel est retenu, pour que la prochaine synchronisation n'y touche pas
    if (isCategory && spec) for (const c of channels) if (!todo.includes(c) && !known.has(c.id)) await saveSpecAccess(jdr.id, c.id, read(c, spec));
    for (const c of todo) {
      try {
        for (const t of list) {
          const edit = {}, asked = values[t.key];
          for (const k of KINDS[kindOf(c)]) {
            if (typeof asked?.[k] !== "boolean" || (t.key[0] === "g" && values.players?.[k])) continue; // déjà donné à tous les joueurs
            for (const id of t.roles) {
              const o = c.permissionOverwrites.cache.get(id);
              if (asked[k] ? !o?.allow.has(P[k]) : c.permissionsFor(id)?.has(P[k], false)) edit[k] = asked[k];
            }
          }
          if (edit.ViewChannel) edit.ReadMessageHistory = true;
          if (Object.keys(edit).length) for (const id of t.roles) await c.permissionOverwrites.edit(id, edit, { reason: `Accès réglés par le MJ de ${jdr.name}` });
          if (t === spec) await saveSpecAccess(jdr.id, c.id, { ...read(c, t), ...Object.fromEntries(KINDS[kindOf(c)].filter(k => typeof asked?.[k] === "boolean").map(k => [k, asked[k]])) });
        }
      } catch (e) { failed++; console.log("[ACCES] salon non modifié :", e.message); }
    }
  } finally { busy.delete(jdr.id); }
  const done = todo.length - failed;
  if (!done) return { error: "Aucun salon modifié : vérifie les permissions du bot" };
  return { count: done, name: main.name, isCategory, message: `✅ Accès enregistrés${isCategory ? ` : catégorie et ${todo.length - 1} salon(s)` : ` pour ${main.name}`}${failed ? ` · ⚠️ ${failed} non modifié(s), vérifie les permissions du bot` : ""}` };
}

module.exports = { view, save };
