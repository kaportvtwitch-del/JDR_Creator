// Événements du staff : mêmes contrôles pour le panel web et le panel Discord.
const repo = require("../database/eventRepository");
const { parisParts, parisToTs, parseDateInput, fmtDateTime, fmtTime } = require("./sessionUtils");
const { record } = require("./logs");

const MAX = 50, MAX_DAYS = 7;
const DATE_HELP = "format attendu : `JJ/MM/AAAA HH:mm` (ex : `20/12/2026 20:30`)";

class Refus extends Error {}

// fin : date complète, ou heure seule (le même jour, ou le lendemain si elle est avant le début)
function parseEnd(text, startTs) {
  const m = /^\s*(\d{1,2})\s*[:hH]\s*(\d{2})?\s*$/.exec(text);
  if (!m) return parseDateInput(text);
  const h = Number(m[1]), mi = Number(m[2] || 0), p = parisParts(startTs);
  if (h > 23 || mi > 59) return null;
  const at = (plus) => { const d = new Date(Date.UTC(p.y, p.m - 1, p.d + plus)); return parisToTs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), h, mi); };
  const same = at(0);
  return same !== null && same <= startTs ? at(1) : same;
}

function check(b, old = null) {
  const text = (v) => (typeof v === "string" ? v : "").trim();
  const title = text(b.title).replace(/\s+/g, " "), place = text(b.place).replace(/\s+/g, " "), description = text(b.description);
  if (!title) throw new Refus("Donne un titre à l’événement");
  if (title.length > 100) throw new Refus("Titre trop long (100 caractères au plus)");
  if (place.length > 150) throw new Refus("Lieu trop long (150 caractères au plus)");
  if (description.length > 1500) throw new Refus("Description trop longue (1500 caractères au plus)");
  const startTs = parseDateInput(text(b.start));
  if (startTs === null) throw new Refus(`Date de début invalide, ${DATE_HELP}`);
  const endTs = parseEnd(text(b.end), startTs);
  if (endTs === null) throw new Refus(`Fin invalide : une heure (ex : \`18:00\`) ou une date, ${DATE_HELP}`);
  if (endTs <= startTs) throw new Refus("La fin doit être après le début");
  if (endTs - startTs > MAX_DAYS * 864e5) throw new Refus(`Un événement dure ${MAX_DAYS} jours au maximum`);
  if (startTs < Date.now() && startTs !== old?.startTs) throw new Refus("Cette date de début est déjà passée");
  if (endTs < Date.now()) throw new Refus("Cette date de fin est déjà passée");
  return { title, place, description, startTs, durationMin: Math.round((endTs - startTs) / 60000) };
}

const endOf = (e) => e.startTs + e.durationMin * 60000;
const sameDay = (a, b) => { const x = parisParts(a), y = parisParts(b); return x.y === y.y && x.m === y.m && x.d === y.d; };
// « sam. 10/01/2027 à 10h00 → 18h00 », avec la date de fin si elle tombe un autre jour
const when = (e) => `${fmtDateTime(e.startTs)} → ${sameDay(e.startTs, endOf(e)) ? fmtTime(endOf(e)) : fmtDateTime(endOf(e))}`;

function refresh(client, guildId) {
  require("../web/embed").forget(); // calendrier public et site
  return require("./calendar").updateCalendar(client, guildId);
}

// b : action (add, save, delete), id, title, place, description, start, end (heure de Paris)
async function act(client, guild, userId, b, web) {
  const log = (title, e) => record(guild, "sessions", { title, text: `🎪 ${e.title}\n📅 ${when(e)}${e.place ? `\n📍 ${e.place}` : ""}`, userId, web });
  let message, e;
  if (b.action === "add") {
    e = check(b);
    if ((await repo.eventsAfter(guild.id, Date.now())).length >= MAX) throw new Refus(`${MAX} événements à venir au maximum`);
    e.id = await repo.addEvent(guild.id, userId, e);
    log("Événement ajouté", e); message = "✅ Événement ajouté au calendrier";
  } else {
    const old = await repo.getEvent(guild.id, Number(b.id) || 0);
    if (!old) throw new Refus("Événement introuvable, il a peut-être été supprimé");
    if (b.action === "save") {
      e = { id: old.id, ...check(b, old) };
      await repo.saveEvent(guild.id, old.id, e);
      log("Événement modifié", e); message = "✅ Événement modifié";
    } else if (b.action === "delete") {
      e = old;
      await repo.deleteEvent(guild.id, old.id);
      log("Événement supprimé", e); message = "✅ Événement supprimé";
    } else throw new Refus("Action inconnue");
  }
  await refresh(client, guild.id);
  return { message, event: e };
}

module.exports = { act, when, endOf, Refus, MAX, listEvents: (guildId) => repo.eventsAfter(guildId, Date.now()), getEvent: repo.getEvent };
