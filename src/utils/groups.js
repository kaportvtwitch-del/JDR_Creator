const { listGroups, getGroupsByIds, getGroup, getMembers } = require("../database/groupRepository");
const { getSession } = require("../database/sessionRepository");
const { ensureGroupRole } = require("./groupRoles");

const match = (name, q) => name.toLowerCase().includes(String(q || "").toLowerCase());
const safe = (fn) => { try { return fn(); } catch { return null; } };

// Ajoute `groupName` aux sessions qui ont un groupe (une seule requête)
async function attachGroups(sessions) {
  const map = await getGroupsByIds(sessions.map(s => s.groupId));
  for (const s of sessions) s.groupName = s.groupId != null ? map.get(Number(s.groupId))?.name || null : null;
  return sessions;
}

// Retrouve un groupe du JDR par son numéro ou par son nom
async function resolveGroup(jdrId, value) {
  const groups = await listGroups(jdrId);
  const v = String(value ?? "").trim();
  const found = groups.find(g => String(g.id) === v) || groups.find(g => g.name.toLowerCase() === v.toLowerCase());
  return { groups, group: found || null };
}

// Qui mentionner pour une session : le rôle du groupe ; à défaut ses joueurs un par un ; sinon le rôle de tout le JDR
async function mentionFor(session, jdr, guild = null) {
  if (session.groupId != null) {
    const group = await getGroup(session.groupId);

    if (group) {
      const role = guild ? await ensureGroupRole(guild, group, jdr) : null;
      if (role) return { content: `<@&${role.id}>`, allowedMentions: { roles: [role.id] } };

      const ids = await getMembers(group.id);
      if (ids.length) {
        return { content: ids.map(u => `<@${u}>`).join(" "), allowedMentions: { users: ids } };
      }
    }
  }
  return { content: `<@&${jdr.playersRoleId}>`, allowedMentions: { roles: [jdr.playersRoleId] } };
}

// Champ d'embed « Groupe » (ou null)
async function groupField(session) {
  if (session.groupId == null) return null;
  const group = session.groupName ? { name: session.groupName } : await getGroup(session.groupId);
  return group ? { name: "👥 Groupe", value: group.name, inline: true } : null;
}

// JDR visé par les options déjà saisies : « jdr », ou la session « id » (modification)
async function jdrIdFromOptions(interaction) {
  let jdrId = safe(() => interaction.options.getString("jdr"));

  if (!jdrId) {
    const sid = safe(() => interaction.options.getInteger("id")) ?? safe(() => interaction.options.getString("id"));
    if (sid) jdrId = (await getSession(interaction.guild.id, Number(sid)))?.jdrId ?? null;
  }
  return jdrId || null;
}

async function respondGroups(interaction, { withAll = false } = {}) {
  const q = interaction.options.getFocused();
  const jdrId = await jdrIdFromOptions(interaction);
  if (!jdrId) return interaction.respond([]);

  const groups = await listGroups(jdrId);
  const list = groups.map(g => ({ name: `👥 ${g.name}`.slice(0, 100), value: String(g.id) }));
  if (withAll && groups.length) list.push({ name: "👥 Tous les joueurs", value: "all" });

  return interaction.respond(list.filter(c => match(c.name, q)).slice(0, 25));
}

// Durées proposées pendant la frappe ; la saisie libre reste possible (« 90min », « 2h20 »…)
const COMMON_DURATIONS = [120, 150, 180, 210, 240, 270, 300, 360, 480, 60, 90];

function durationChoices(input) {
  const { parseDuration, fmtDuration } = require("./sessionUtils"); // ici : les deux fichiers dépendent l'un de l'autre
  const q = String(input || "").toLowerCase().replace(/\s+/g, "");
  let list = COMMON_DURATIONS;

  if (q) {
    // de 1 h à 24 h par quart d'heure, dont le texte commence par la saisie
    const quarters = Array.from({ length: 93 }, (_, i) => 60 + i * 15).filter(min => fmtDuration(min).startsWith(q));
    // saisie déjà valable, ou nombre seul trop grand pour des heures : « 90 » = 90 min
    // (« 2h3 » est une saisie en cours vers 2h30, pas 2h03)
    const typed = /h\d$/.test(q) ? null : parseDuration(q) ?? (Number(q) > 24 ? parseDuration(`${q}min`) : null);
    list = [...new Set([...(typed ? [typed] : []), ...quarters])];
  }
  return list.slice(0, 25).map(min => ({ name: fmtDuration(min), value: fmtDuration(min) }));
}

// autocomplete d'une commande qui a les options « jdr », « groupe » et « duree »
function makeAutocomplete({ withAll = false } = {}) {
  return async (interaction) => {
    const focused = interaction.options.getFocused(true);
    if (focused?.name === "duree") return interaction.respond(durationChoices(focused.value));
    if (focused?.name === "groupe") return respondGroups(interaction, { withAll });

    const { respondJdr } = require("./autocomplete");
    return respondJdr(interaction);
  };
}

module.exports = { attachGroups, resolveGroup, mentionFor, groupField, jdrIdFromOptions, respondGroups, makeAutocomplete };
