const { sessionName } = require("./sessionNumber");
const { ChannelType, EmbedBuilder } = require("discord.js");
const { isAllowed } = require("./permissions");
const { canManageJdr, canRunJdr, sessionMjId } = require("./jdrRights");
const {
  findOverlapping,
  getPlayersByJdr,
  getCmRoles,
  getSettings,
  setAnnounceChannel
} = require("../database/sessionRepository");
const { getMembersByGroups } = require("../database/groupRepository");
const { mentionFor, groupField } = require("./groups");
const { getAllJdr } = require("../database/jdrRepository");

const TZ = "Europe/Paris";
const DAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MONTHS = [
  "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"
];

// ==================================================
// DATES (heure de Paris)
// ==================================================
const parisFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23"
});

function parisParts(ts) {
  const o = {};
  for (const p of parisFormatter.formatToParts(new Date(ts))) {
    if (p.type !== "literal") o[p.type] = Number(p.value);
  }
  return { y: o.year, m: o.month, d: o.day, h: o.hour, mi: o.minute };
}

function wallUTC(p) {
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
}

// Heure de Paris -> timestamp UTC (null si date invalide / inexistante)
function parisToTs(y, m, d, h, mi) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const offsetAt = (t) => wallUTC(parisParts(t)) - t;

  let ts = guess - offsetAt(guess);
  ts = guess - offsetAt(ts);

  const p = parisParts(ts);
  if (p.y !== y || p.m !== m || p.d !== d || p.h !== h || p.mi !== mi) return null;
  return ts;
}

// "20/12/2026 20:30" ou "20/12/2026 20h30"
function parseDateInput(str) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2})[:hH](\d{2})\s*$/.exec(str || "");
  if (!m) return null;
  const [d, mo, y, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  return parisToTs(y, mo, d, h, mi);
}

// "3h", "2h30", "90min" -> minutes (15 min à 24 h)
function parseDuration(str) {
  const s = (str || "").trim().toLowerCase();
  let minutes = null;

  let m = /^(\d{1,2})\s*h\s*(\d{1,2})?$/.exec(s);
  if (m) minutes = Number(m[1]) * 60 + Number(m[2] || 0);

  if (minutes === null) {
    m = /^(\d{1,4})\s*(min|mn|m)$/.exec(s);
    if (m) minutes = Number(m[1]);
  }

  if (minutes === null || minutes < 15 || minutes > 1440) return null;
  return minutes;
}

const pad = (n) => String(n).padStart(2, "0");
const weekday = (p) => new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();

function fmtTime(ts) {
  const p = parisParts(ts);
  return `${pad(p.h)}h${pad(p.mi)}`;
}

function fmtDateShort(ts) {
  const p = parisParts(ts);
  return `${DAYS[weekday(p)]} ${pad(p.d)}/${pad(p.m)}`;
}

function fmtDateTime(ts) {
  const p = parisParts(ts);
  return `${DAYS[weekday(p)]} ${pad(p.d)}/${pad(p.m)}/${p.y} à ${pad(p.h)}h${pad(p.mi)}`;
}

function fmtDuration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h${pad(m)}`;
}

// Vue « semaine » : gestionnaires/admins + rôles CM (lecture seule)
async function canViewWeek(interaction) {
  if (await isAllowed(interaction)) return true;

  const cmRoles = await getCmRoles(interaction.guild.id);
  return cmRoles.some(roleId => interaction.member.roles.cache.has(roleId));
}

// ==================================================
// CONFLITS (joueurs + MJ de la session déjà pris sur le créneau)
// ==================================================
async function findConflicts(guildId, jdr, startTs, endTs, excludeId, groupId = null, createdBy = null) {
  const overlapping = await findOverlapping(guildId, startTs, endTs, excludeId);
  if (!overlapping.length) return [];

  const jdrs = await getAllJdr(guildId);
  const jdrMap = new Map(jdrs.map(j => [j.id, j]));

  const ids = [...new Set([jdr.id, ...overlapping.map(s => s.jdrId)])];
  const players = await getPlayersByJdr(ids);

  // une session de groupe ne concerne que les joueurs du groupe (sinon : tous les joueurs du JDR)
  const groupMembers = await getMembersByGroups([groupId, ...overlapping.map(s => s.groupId)]);

  const participants = (j, mjId, gid = null) => {
    const members = gid != null ? groupMembers.get(Number(gid)) : null;
    const set = new Set(members && members.length ? members : players.get(j.id) || []);
    if (mjId) set.add(mjId);
    return set;
  };

  const mine = participants(jdr, await sessionMjId(jdr, createdBy), groupId);
  const conflicts = [];

  for (const s of overlapping) {
    const other = jdrMap.get(s.jdrId);
    if (!other) continue;

    const theirs = participants(other, await sessionMjId(other, s.createdBy), s.groupId);
    const common = [...theirs].filter(u => mine.has(u));
    if (common.length) conflicts.push({ session: s, jdr: other, userIds: common });
  }

  return conflicts;
}

function formatConflicts(conflicts) {
  const lines = conflicts.map(c => {
    const end = c.session.startTs + c.session.durationMin * 60000;
    return (
      `• ${c.userIds.map(u => `<@${u}>`).join(", ")} déjà pris sur ` +
      `**${sessionName(c.session)}** (${c.jdr.name}, #${c.session.id}) — ` +
      `${fmtDateTime(c.session.startTs)} → ${fmtTime(end)}`
    );
  });

  let text = lines.join("\n");
  if (text.length > 1500) text = text.slice(0, 1500) + "\n…";
  return text;
}

// ==================================================
// ANNONCE DANS LE SALON « annonces » DU JDR
// ==================================================
// Salon d'annonces : identifiant enregistré en base (insensible au renommage).
// Pour un JDR sans identifiant enregistré : recherche par nom dans la catégorie,
// puis l'identifiant trouvé est mémorisé.
function findAnnounceChannelByName(guild, jdr) {
  const category = guild.channels.cache.get(jdr.categoryId);
  if (!category?.children) return null;

  return category.children.cache.find(
    c => c.type === ChannelType.GuildText && c.name.includes("annonces")
  ) || null;
}

// 1) identifiant mémorisé (survit aux renommages)
// 2) sinon recherche par nom dans la catégorie, puis mémorisation de l'identifiant
async function resolveAnnounceChannel(guild, jdr) {
  try {
    const settings = await getSettings(jdr.id);

    if (settings?.announceChannelId) {
      const stored = await guild.channels.fetch(settings.announceChannelId).catch(() => null);
      if (stored && stored.isTextBased()) return stored;
    }

    const found = findAnnounceChannelByName(guild, jdr);
    if (found) await setAnnounceChannel(guild.id, jdr.id, found.id);

    return found;
  } catch (err) {
    console.log("[SESSION] salon annonces introuvable :", err.message);
    return null;
  }
}

const KINDS = {
  created: { title: "🎲 Nouvelle session", color: 0x57f287 },
  updated: { title: "🔄 Session modifiée", color: 0xf1c40f },
  cancelled: { title: "❌ Session annulée", color: 0xed4245 }
};

async function sendAnnouncement(guild, jdr, session, kind) {
  const channel = await resolveAnnounceChannel(guild, jdr);
  if (!channel) return false;

  const style = KINDS[kind];
  const startUnix = Math.floor(session.startTs / 1000);
  const endUnix = Math.floor((session.startTs + session.durationMin * 60000) / 1000);

  const embed = new EmbedBuilder()
    .setTitle(`${style.title} — ${sessionName(session)}`.slice(0, 256))
    .setColor(style.color)
    .setDescription(session.description)
    .addFields(
      { name: "🎭 JDR", value: jdr.name, inline: true },
      { name: "🎙️ MJ", value: `<@${await sessionMjId(jdr, session.createdBy)}>`, inline: true },
      { name: "⏱ Durée estimée", value: fmtDuration(session.durationMin), inline: true },
      { name: "📅 Début", value: `<t:${startUnix}:F>\n(<t:${startUnix}:R>)` },
      { name: "🏁 Fin estimée", value: `<t:${endUnix}:t>`, inline: true }
    )
    .setFooter({ text: `Référence #${session.id}` });

  const gField = await groupField(session);
  if (gField) embed.spliceFields(1, 0, gField);

  // présences (chargé ici pour éviter une dépendance circulaire)
  const components = kind === "cancelled" ? [] : await require("./presence").decorate(embed, session.id);

  try {
    // groupe : on mentionne directement les joueurs du groupe ; sinon le rôle de tout le JDR
    const mention = await mentionFor(session, jdr, guild);
    const sent = await channel.send({ ...mention, embeds: [embed], components });
    if (components.length) await require("./presence").track(session.id, sent).catch(err => console.log("[PRESENCE]", err.message));
    return true;
  } catch (err) {
    console.log("[SESSION] annonce impossible :", err.message);
    return false;
  }
}

// ==================================================
// SEMAINES ISO (lundi -> dimanche, heure de Paris)
// ==================================================
function isoWeekOf(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7) + 3); // jeudi de la semaine
  const isoYear = dt.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const week = 1 + Math.round(
    ((dt - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7
  );
  return { year: isoYear, week };
}

// Bornes [startTs, endTs[ de la semaine ISO (null si la semaine n'existe pas)
function weekRange(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + 7 * (week - 1));

  const chk = isoWeekOf(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate() + 3);
  if (chk.year !== year || chk.week !== week) return null;

  const next = new Date(monday);
  next.setUTCDate(monday.getUTCDate() + 7);
  const last = new Date(monday);
  last.setUTCDate(monday.getUTCDate() + 6);

  const startTs = parisToTs(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 0, 0);
  const endTs = parisToTs(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0);

  return {
    startTs,
    endTs,
    label: `${pad(monday.getUTCDate())}/${pad(monday.getUTCMonth() + 1)} → ${pad(last.getUTCDate())}/${pad(last.getUTCMonth() + 1)}/${last.getUTCFullYear()}`
  };
}

module.exports = {
  TZ,
  MONTHS,
  DAYS,
  parisParts,
  parisToTs,
  parseDateInput,
  parseDuration,
  isoWeekOf,
  weekRange,
  fmtTime,
  fmtDateShort,
  fmtDateTime,
  fmtDuration,
  canManageJdr,
  canRunJdr,
  canViewWeek,
  findConflicts,
  formatConflicts,
  resolveAnnounceChannel,
  sendAnnouncement
};
