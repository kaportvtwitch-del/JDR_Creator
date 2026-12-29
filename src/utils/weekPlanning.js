const { EmbedBuilder } = require("discord.js");
const { getAllJdr } = require("../database/jdrRepository");
const { findOverlapping } = require("../database/sessionRepository");
const { listPlannings, claimPlanning } = require("../database/planningRepository");
const { parisParts, isoWeekOf, weekRange } = require("./sessionUtils");
const { buildWeekChunks, packWeek } = require("./calendar");
const { attachGroups } = require("./groups");
const { eventsBetween } = require("../database/eventRepository");

// Un envoi en retard de plus d'une heure (bot arrêté) est abandonné
const GRACE_MIN = 60;

// Date et heure de Paris : { date: "2026-12-23", day: 1 (lundi) à 7, minutes depuis minuit }
function parisNow(ts = Date.now()) {
  const p = parisParts(ts);
  const utc = new Date(Date.UTC(p.y, p.m - 1, p.d));
  return { p, date: utc.toISOString().slice(0, 10), day: utc.getUTCDay() || 7, minutes: p.h * 60 + p.mi };
}

const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// offset : 0 = semaine en cours, 1 = semaine suivante
function targetWeek(offset) {
  const { p } = parisNow();
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d + 7 * offset));
  return isoWeekOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

// member : personne qui lit, pour ajouter ses événements privés ; absent pour un message public
// Messages (listes d'embeds) du planning d'une semaine ; count = 0 si aucune session
async function buildWeekPlanning(guildId, year, week, member = null) {
  const range = weekRange(year, week);
  if (!range) return null;

  const visible = new Map((await getAllJdr(guildId)).map(j => [j.id, j]));
  const sessions = (await findOverlapping(guildId, range.startTs, range.endTs, null))
    .filter(s => s.startTs >= range.startTs && s.startTs < range.endTs)
    .filter(s => visible.has(s.jdrId));

  const events = await eventsBetween(guildId, range.startTs, range.endTs, member);
  const count = sessions.length + events.length;
  if (!count) return { range, count: 0, messages: [] };

  await attachGroups(sessions);
  const packed = packWeek(buildWeekChunks([...sessions, ...events], visible));

  const messages = packed.map((descs, mi) =>
    descs.map((d, i) => {
      const e = new EmbedBuilder().setColor(0x00aeff).setDescription(d);
      if (mi === 0 && i === 0) e.setTitle(`📅 Semaine ${week} — ${range.label}`);
      if (mi === packed.length - 1 && i === descs.length - 1) {
        e.setFooter({ text: `${sessions.length} session(s)${events.length ? ` • ${events.length} événement(s)` : ""} • heure de Paris` });
      }
      return e;
    }));

  return { range, count, messages };
}

async function publishPlanning(channel, guildId, offset) {
  const { year, week } = targetWeek(offset);
  const planning = await buildWeekPlanning(guildId, year, week);
  if (!planning) return;

  if (!planning.count) {
    const empty = new EmbedBuilder()
      .setColor(0x00aeff)
      .setTitle(`📅 Semaine ${week} — ${planning.range.label}`)
      .setDescription("*Aucune session prévue*");
    await channel.send({ embeds: [empty] });
    return;
  }

  for (const embeds of planning.messages) await channel.send({ embeds });
}

// Appelé chaque minute par le planificateur
async function checkPlanning(client) {
  const now = parisNow();

  for (const cfg of await listPlannings()) {
    const late = now.minutes - toMinutes(cfg.sendTime);
    if (Number(cfg.dayOfWeek) !== now.day || late < 0 || late >= GRACE_MIN) continue;

    try {
      const guild = client.guilds.cache.get(cfg.guildId);
      if (!guild) continue;

      const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) continue;

      // réservé avant l'envoi : jamais de doublon
      if (!(await claimPlanning(cfg.guildId, now.date))) continue;

      await publishPlanning(channel, cfg.guildId, Number(cfg.weekOffset));
    } catch (err) {
      console.log(`[PLANNING] envoi impossible (${cfg.guildId}) :`, err.message);
    }
  }
}

module.exports = { parisNow, toMinutes, buildWeekPlanning, publishPlanning, checkPlanning };
