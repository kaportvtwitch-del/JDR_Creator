const { sessionName } = require("./sessionNumber");
const { eventsAfter } = require("../database/eventRepository");
const { EmbedBuilder } = require("discord.js");
const { getAllJdr } = require("../database/jdrRepository");
const {
  getUpcomingSessions,
  getCalendar,
  listCalendars,
  setCalendar
} = require("../database/sessionRepository");
const {
  MONTHS,
  parisParts,
  fmtDateShort,
  fmtTime,
  fmtDuration
} = require("./sessionUtils");

// « Session 4 — Le siège — *JDR* `#12` », ou « 🎪 Salon du jeu — *Événement* · 📍 Lyon »
function nameLine(s, jdrMap, bold = "") {
  if (s.event) return `🎪 ${bold}${s.title}${bold} — *Événement${s.private ? " privé" : ""}*${s.place ? ` · 📍 ${s.place}` : ""}`;
  return `${bold}${sessionName(s)}${bold} — *${jdrMap.get(s.jdrId)?.name || "?"}*${s.groupName && bold ? ` · 👥 ${s.groupName}` : ""} \`#${s.id}\``;
}
// fin : heure seule, ou jour et heure au-delà du lendemain
function endLabel(s) {
  const endTs = s.startTs + s.durationMin * 60000;
  if (s.durationMin > 1440) return `${fmtDateShort(endTs)} ${fmtTime(endTs)}`;
  return fmtTime(endTs) + (parisParts(endTs).d !== parisParts(s.startTs).d ? " (+1j)" : "");
}

// ==================================================
// GRILLE DU MOIS (bloc de code) — • = jour avec session
// ==================================================
function buildGrid(y, m, markedDays) {
  const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // lundi = 0
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  let out = "Lu  Ma  Me  Je  Ve  Sa  Di\n";
  let row = "    ".repeat(first);
  let col = first;

  for (let d = 1; d <= daysInMonth; d++) {
    row += String(d).padStart(2, " ") + (markedDays.has(d) ? "•" : " ") + " ";
    col++;
    if (col === 7) {
      out += row.trimEnd() + "\n";
      row = "";
      col = 0;
    }
  }
  if (row.trim()) out += row.trimEnd() + "\n";

  return out.trimEnd();
}

// ==================================================
// DESCRIPTION D'UN MOIS (grille + liste)
// ==================================================
function buildMonthDescription(y, m, sessions, jdrMap) {
  const mine = sessions.filter(s => {
    const p = parisParts(s.startTs);
    return p.y === y && p.m === m;
  });

  const marked = new Set(mine.map(s => parisParts(s.startTs).d));
  let text = "```\n" + buildGrid(y, m, marked) + "\n```\n";

  if (!mine.length) {
    return text + "*Aucune session prévue*";
  }

  const lines = mine.map(s => {
    return `**${fmtDateShort(s.startTs)}** · ${fmtTime(s.startTs)} ${s.event ? `→ ${endLabel(s)}` : `· ${fmtDuration(s.durationMin)}`}\n↳ ${nameLine(s, jdrMap)}`;
  });

  let shown = 0;
  for (const line of lines) {
    // Discord limite l'ensemble des embeds d'un message à 6000 caractères :
    // on plafonne chaque mois à ~2800 pour que les 2 embeds passent toujours.
    if (text.length + line.length + 30 > 2800) break;
    text += line + "\n";
    shown++;
  }
  if (shown < lines.length) text += `… et ${lines.length - shown} autre(s)`;

  return text.trimEnd();
}

// ==================================================
// EMBEDS : mois en cours + mois suivant
// ==================================================
async function buildCalendarEmbeds(guildId) {
  const now = Date.now();
  const cur = parisParts(now);
  const next = cur.m === 12 ? { y: cur.y + 1, m: 1 } : { y: cur.y, m: cur.m + 1 };

  const jdrs = await getAllJdr(guildId);
  const jdrMap = new Map(jdrs.map(j => [j.id, j]));

  // sessions à venir/en cours, dont le JDR existe encore
  const sessions = (await getUpcomingSessions(guildId, now)).filter(s => jdrMap.has(s.jdrId))
    .concat(await eventsAfter(guildId, now)).sort((a, b) => a.startTs - b.startTs);

  return [
    new EmbedBuilder()
      .setTitle(`📅 ${MONTHS[cur.m - 1]} ${cur.y}`)
      .setColor(0x5865f2)
      .setDescription(buildMonthDescription(cur.y, cur.m, sessions, jdrMap)),
    new EmbedBuilder()
      .setTitle(`📅 ${MONTHS[next.m - 1]} ${next.y}`)
      .setColor(0x5865f2)
      .setDescription(buildMonthDescription(next.y, next.m, sessions, jdrMap))
      .setFooter({ text: "Heure de Paris • mis à jour" })
      .setTimestamp()
  ];
}

// Envoie des messages d'embeds (description par embed) : le premier en réponse, les suivants en messages éphémères
async function replyPacked(interaction, messages, { title, footer, color = 0x00aeff }) {
  const last = messages.length - 1;

  const make = (descs, mi) =>
    descs.map((d, i) => {
      const e = new EmbedBuilder().setColor(color).setDescription(d);
      if (mi === 0 && i === 0) e.setTitle(title);
      if (mi === last && i === descs.length - 1 && footer) e.setFooter({ text: footer });
      return e;
    });

  await interaction.editReply({ embeds: make(messages[0], 0) });

  for (let i = 1; i < messages.length; i++) {
    await interaction.followUp({ embeds: make(messages[i], i), ephemeral: true });
  }
}


// ==================================================
// MISE À JOUR DU MESSAGE CALENDRIER (ne casse jamais l'appelant)
// ==================================================
const lastSignature = new Map();

async function updateCalendar(client, guildId, { onlyIfChanged = false } = {}) {
  try {
    const cfg = await getCalendar(guildId);
    if (!cfg) return false;

    const guild = client.guilds.cache.get(guildId);
    if (!guild) return false;

    const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return false;

    const embeds = await buildCalendarEmbeds(guildId);

    const signature = JSON.stringify(embeds.map(e => { const j = e.toJSON(); delete j.timestamp; return j; }));
    if (onlyIfChanged && lastSignature.get(guildId) === signature) return true;

    let msg = null;
    if (cfg.messageId) {
      msg = await channel.messages.fetch(cfg.messageId).catch(() => null);
    }

    if (msg) {
      await msg.edit({ content: "", embeds });
    } else {
      msg = await channel.send({ embeds });
      await setCalendar(guildId, channel.id, msg.id);
    }

    lastSignature.set(guildId, signature);
    return true;
  } catch (err) {
    console.log("[CALENDAR] mise à jour impossible :", err.message);
    return false;
  }
}

async function refreshAllCalendars(client, opts) {
  try {
    const calendars = await listCalendars();
    for (const c of calendars) {
      await updateCalendar(client, c.guildId, opts);
    }
  } catch (err) {
    console.log("[CALENDAR] refresh global impossible :", err.message);
  }
}

// ==================================================
// SEMAINE : un bloc autonome par session (pour teaser / copier-coller)
// ==================================================
const FULL_DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

function buildWeekChunks(sessions, jdrMap) {
  const pad = (n) => String(n).padStart(2, "0");

  return [...sessions]
    .sort((a, b) => a.startTs - b.startTs)
    .map(s => {
      const p = parisParts(s.startTs);
      const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();

      return (
        `**${FULL_DAYS[wd]} ${pad(p.d)}/${pad(p.m)} · ${fmtTime(s.startTs)} → ${endLabel(s)}**\n` +
        nameLine(s, jdrMap, "**") + (s.description ? `\n${s.description}` : "")
      );
    });
}

// Regroupe les blocs en embeds (<= 3500 car.) puis en messages
// (<= 10 embeds et ~5000 car. au total : limite Discord = 6000 par message)
function packWeek(chunks, sep = "\n\n") {
  const embeds = [];
  let cur = "";

  for (const c of chunks) {
    if (cur && cur.length + c.length + sep.length > 3500) {
      embeds.push(cur);
      cur = "";
    }
    cur += (cur ? sep : "") + c;
  }
  if (cur) embeds.push(cur);

  const messages = [];
  let msg = [];
  let size = 0;

  for (const e of embeds) {
    if (msg.length && (msg.length >= 10 || size + e.length > 5000)) {
      messages.push(msg);
      msg = [];
      size = 0;
    }
    msg.push(e);
    size += e.length;
  }
  if (msg.length) messages.push(msg);

  return messages;
}

module.exports = {
  replyPacked,
  buildWeekChunks,
  packWeek,
  buildGrid,
  buildMonthDescription,
  buildCalendarEmbeds,
  updateCalendar,
  refreshAllCalendars
};
