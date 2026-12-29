const { sessionName } = require("../utils/sessionNumber");
const { getAllJdr } = require("../database/jdrRepository");
const { findOverlapping } = require("../database/sessionRepository");
const { isoWeekOf, weekRange } = require("../utils/sessionUtils");
const { attachGroups } = require("../utils/groups");
const { eventsBetween } = require("../database/eventRepository");

// Bornes [startTs, endTs[ de la grille d'un mois : du lundi de la 1re semaine au dimanche de la dernière
function monthGridRange(year, month) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const first = isoWeekOf(year, month, 1);
  const last = isoWeekOf(year, month, lastDay);

  const from = weekRange(first.year, first.week);
  const to = weekRange(last.year, last.week);
  if (!from || !to) return null;

  return { startTs: from.startTs, endTs: to.endTs };
}

// Sessions de tous les JDR du serveur sur la grille d'un mois (comme /jdr_session_semaine).
// ownIds : si défini, les descriptifs ne sont gardés que pour ces JDR (vue MJ : planning sans les descriptifs des autres tables).
async function getMonthSessions(guildId, year, month, ownIds = null, member = null) {
  const range = monthGridRange(year, month);
  if (!range) return null;

  const visible = new Map((await getAllJdr(guildId)).map(j => [j.id, j]));

  const rows = (await findOverlapping(guildId, range.startTs, range.endTs, null))
    .filter(s => s.startTs >= range.startTs && s.startTs < range.endTs)
    .filter(s => visible.has(s.jdrId))
    .sort((a, b) => a.startTs - b.startTs);

  await attachGroups(rows);

  const sessions = rows.map(s => ({
      id: s.id,
      title: sessionName(s),
      description: !ownIds || ownIds.has(s.jdrId) ? s.description : "",
      startTs: s.startTs,
      durationMin: s.durationMin,
      jdrId: s.jdrId,
      jdrName: visible.get(s.jdrId).name,
      groupName: s.groupName || null
    }));

  // événements du staff, descriptif compris ; les privés seulement pour le membre qui a le rôle (jamais dans le calendrier public)
  for (const e of await eventsBetween(guildId, range.startTs, range.endTs, member)) {
    sessions.push({ id: e.id, event: true, title: e.title, place: e.place, description: e.description, startTs: e.startTs, durationMin: e.durationMin, jdrId: null, ...(e.private ? { private: true } : {}), jdrName: "Événement", groupName: null });
  }
  sessions.sort((a, b) => a.startTs - b.startTs);

  return { ...range, limited: !!ownIds, sessions };
}

module.exports = { monthGridRange, getMonthSessions };
