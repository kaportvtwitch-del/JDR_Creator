// Événements du staff : mêmes contrôles pour le panel web et le panel Discord.
const repo = require("../database/eventRepository");
const { parisParts, parisToTs, parseDateInput, fmtDateTime, fmtTime } = require("./sessionUtils");
const { record } = require("./logs");
const discord = require("./discordEvents");
const { getSpecRoles } = require("../database/specRepository");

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
  return { title, placeText: place, description, startTs, durationMin: Math.round((endTs - startTs) / 60000) };
}

// options indépendantes : événement Discord (et son salon vocal), annonce, rappels, rôle mentionné, privé, salon des messages ; une option absente garde sa valeur
// b.poll : sondage, donc un message part toujours
async function options(guild, b, old, e) {
  const pick = (v, before) => v === undefined ? !!before : v === true;
  const on = pick(b.discord, old?.discord);
  const remind = pick(b.remind, old?.remind), announce = pick(b.announce, old?.announce);
  const secret = pick(b.private, old?.private), messagesOn = remind || announce || !!b.poll;
  const channelId = (b.channelId === undefined ? old?.channelId : String(b.channelId || "")) || null, moved = channelId !== (old?.channelId || null);
  const mention = b.mention === undefined ? old?.mention ?? "" : String(b.mention || "");
  if (mention && mention !== "spec" && mention !== old?.mention && (mention === guild.id || !guild.roles.cache.has(mention))) throw new Refus("Rôle à mentionner introuvable : choisis-en un autre");
  if (secret) {
    if (!mention) throw new Refus("Événement privé : choisis d’abord le rôle concerné, seuls ses membres verront l’événement");
    if (messagesOn && !channelId) throw new Refus("Événement privé : choisis d’abord le salon des messages, pour ne pas écrire dans celui des notifications");
  }
  if ((channelId && moved) || (messagesOn && (moved || b.poll || (remind && !old?.remind) || (announce && !old?.announce)))) {
    const { problem } = await discord.target(guild, "", channelId);
    if (problem) throw new Refus(`Messages impossibles. ${problem}`);
  }
  const messages = { remind, announce, mention, private: secret, channelId };
  if (!on) return { discord: false, voiceId: null, voiceName: null, ...messages };
  if (!discord.canManage(guild)) throw new Refus("Donne au rôle du bot la permission « Gérer les événements » pour créer un événement Discord");
  if (!old?.discordId && e.startTs <= Date.now()) throw new Refus("Trop tard pour créer un événement Discord : le début est déjà passé");
  const voiceId = (b.voiceId === undefined ? old?.voiceId : String(b.voiceId || "")) || null;
  const problem = voiceId && discord.voiceProblem(guild, voiceId);
  if (problem) throw new Refus(problem);
  // Discord montre un événement à tous ceux qui voient son salon vocal, et à tout le serveur s'il n'en a pas
  if (secret && (!voiceId || discord.isOpen(guild, voiceId, mention, await getSpecRoles(guild.id)))) {
    throw new Refus(voiceId ? "Ce salon vocal est visible par d’autres membres : l’événement Discord le serait aussi. Choisis un salon vocal réservé au rôle concerné" : "Événement privé : l’événement Discord serait visible par tout le serveur. Choisis un salon vocal réservé au rôle concerné, ou retire l’événement Discord");
  }
  return { discord: true, voiceId, voiceName: voiceId ? guild.channels.cache.get(voiceId).name : null, ...messages };
}
// heure d'un rappel déjà passée : il ne part pas
const reminders = (e) => ({ sent24h: e.startTs - 24 * 36e5 <= Date.now(), sent1h: e.startTs - 36e5 <= Date.now() });

async function syncDiscord(guild, old, e) {
  try { return await discord.sync(guild, old, e); }
  catch (err) {
    console.log("[EVENEMENT] Discord :", err.message);
    if (!(err.status >= 400 && err.status < 500)) throw err;
    throw new Refus([50013, 50001].includes(err.code) ? "Discord a refusé : donne au rôle du bot la permission « Gérer les événements », et l’accès au salon vocal"
      : err.code === 30038 ? "Discord a refusé : il y a déjà 100 événements prévus sur le serveur" : "Discord a refusé l’événement : vérifie les dates et le salon vocal");
  }
}

const endOf = (e) => e.startTs + e.durationMin * 60000;
const sameDay = (a, b) => { const x = parisParts(a), y = parisParts(b); return x.y === y.y && x.m === y.m && x.d === y.d; };
// « sam. 10/01/2027 à 10h00 → 18h00 », avec la date de fin si elle tombe un autre jour
const when = (e) => `${fmtDateTime(e.startTs)} → ${sameDay(e.startTs, endOf(e)) ? fmtTime(endOf(e)) : fmtDateTime(endOf(e))}`;

function refresh(client, guildId) {
  require("../web/embed").forget(); // calendrier public et site
  return require("./calendar").updateCalendar(client, guildId);
}

// b : action (add, save, set, delete), id, title, place, description, start, end (heure de Paris), discord, voiceId, remind, announce, mention, private, channelId
// set : change seulement les options Discord
async function act(client, guild, userId, b, web) {
  const log = (title, e) => record(guild, "sessions", { title, text: `🎪 ${e.private ? "🔒 " : ""}${e.title}\n📅 ${when(e)}${e.placeText ? `\n📍 ${e.placeText}` : ""}${e.discord ? `\n🎟️ Événement Discord${e.voiceId ? ` dans <#${e.voiceId}>` : ""}` : ""}${e.announce ? "\n📣 Annoncé" : ""}${e.remind ? "\n⏰ Rappels 24 h et 1 h avant" : ""}`, userId, web });
  const send = (fn, ev, what) => fn(guild, ev).then(() => true, err => { console.log("[EVENEMENT] message :", err.message); message += `. ⚠️ ${what} n’a pas pu être envoyée : vérifie le salon des messages`; return false; });
  // annonce impossible : l'option est décochée, pour pouvoir réessayer
  const publish = async (ev) => {
    if (await send(discord.announce, ev, "L’annonce")) message += " et annoncé";
    else { ev.announce = false; await repo.saveEvent(guild.id, ev.id, ev); }
  };
  let message, e;
  if (b.action === "add") {
    e = check(b);
    if ((await repo.eventsAfter(guild.id, Date.now(), repo.ALL)).length >= MAX) throw new Refus(`${MAX} événements à venir au maximum`);
    Object.assign(e, await options(guild, b, null, e), reminders(e));
    e.discordId = await syncDiscord(guild, null, e);
    try { e.id = await repo.addEvent(guild.id, userId, e); }
    catch (err) { if (e.discordId) await guild.scheduledEvents.delete(e.discordId).catch(() => {}); throw err; }
    log("Événement ajouté", e); message = e.private ? "✅ Événement privé ajouté" : "✅ Événement ajouté au calendrier";
    if (e.announce) await publish(e);
  } else {
    const old = await repo.getEvent(guild.id, Number(b.id) || 0);
    if (!old) throw new Refus("Événement introuvable, il a peut-être été supprimé");
    if (b.action === "save" || b.action === "set") {
      e = { id: old.id, ...(b.action === "set" ? { title: old.title, placeText: old.placeText, description: old.description, startTs: old.startTs, durationMin: old.durationMin } : check(b, old)) };
      Object.assign(e, await options(guild, b, old, e), reminders(e));
      e.discordId = await syncDiscord(guild, old, e);
      await repo.saveEvent(guild.id, old.id, e);
      log("Événement modifié", e); message = b.action === "set" ? "✅ Option enregistrée" : "✅ Événement modifié";
      if (e.announce && !old.announce) await publish(e);
    } else if (b.action === "delete") {
      e = old;
      await repo.deleteEvent(guild.id, old.id);
      log("Événement supprimé", e); message = "✅ Événement supprimé";
      if (old.discordId) await discord.sync(guild, old, { discord: false }).catch(err => { console.log("[EVENEMENT] Discord :", err.message); message += ". ⚠️ Retire l’événement Discord à la main : le bot n’a pas pu le faire"; });
      if (old.announce) await send(discord.announceCancel, old, "L’annulation");
    } else throw new Refus("Action inconnue");
  }
  await refresh(client, guild.id);
  return { message, event: e };
}

// ce que les panels affichent autour des options
async function info(guild) {
  const spec = await getSpecRoles(guild.id), t = await discord.target(guild, "spec"), shape = (r) => ({ id: r.id, name: r.name, canPing: discord.canPing(guild, r) });
  return {
    canManage: discord.canManage(guild), voices: discord.voices(guild, spec), texts: discord.texts(guild, spec), problem: t.problem, channel: guild.channels.cache.get(t.channelId)?.name || null, spec: t.roles.map(shape),
    roles: [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position).map(shape)
  };
}

module.exports = { info, act, check, options, when, endOf, Refus, MAX, listEvents: (guildId) => repo.eventsAfter(guildId, Date.now(), repo.ALL), getEvent: repo.getEvent };
