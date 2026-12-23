const { EmbedBuilder } = require("discord.js");
const { getStyles } = require("./styles");
const { getAllJdr } = require("../database/jdrRepository");
const { getCoMjsByJdr } = require("../database/accessRepository");
const {
  getProfilesByGuild,
  getListMessage,
  setListMessage,
  listListMessages
} = require("../database/profileRepository");

const { NO_STYLE } = require("../config/styleDefaults");
const { badges } = require("./jdrStatus");
const EMBED_MAX = 2400;     // caractères par embed (2 embeds tiennent dans un message de ~5000)
const MESSAGE_MAX = 5000;   // caractères cumulés par message (limite Discord : 6000)
const lastSignature = new Map();

// ==================================================
// PLAN D'AFFICHAGE (données pures, testables)
// ==================================================
function buildPlan(jdrs, profiles, styles, coMjs = new Map()) {
  const styleMeta = (key) => styles.find(s => s.key === key) || null;
  const groups = new Map();

  const sorted = [...jdrs].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  for (const j of sorted) {
    const p = profiles.get(j.id);
    const meta = styleMeta(p?.style) || NO_STYLE;
    if (!groups.has(meta.key)) groups.set(meta.key, { meta, chunks: [] });

    const desc = (p?.description || "").trim();
    const state = badges(p); // statut du JDR et recrutement
    const seconds = (coMjs.get(j.id) || []).map(id => `<@${id}>`).join(", ");
    groups.get(meta.key).chunks.push(
      `**${j.name}**\n🎙️ MJ : <@${j.ownerId}>${seconds ? `\n🎙️ MJ secondaire(s) : ${seconds}` : ""}${state ? `\n${state}` : ""}\n${desc || "*Pas encore de description*"}`
    );
  }

  const order = [...styles.map(s => s.key), NO_STYLE.key];
  const embeds = [];

  for (const key of order) {
    const g = groups.get(key);
    if (!g) continue;

    let cur = "";
    let part = 0;
    const flush = () => {
      if (!cur) return;
      embeds.push({
        title: `${g.meta.emoji} ${g.meta.label}${part ? " (suite)" : ""}`,
        description: cur,
        color: g.meta.color
      });
      part++;
      cur = "";
    };

    for (const c of g.chunks) {
      if (cur && cur.length + c.length + 2 > EMBED_MAX) flush();
      cur += (cur ? "\n\n" : "") + c;
    }
    flush();
  }

  if (!embeds.length) {
    embeds.push({ title: "Aucun JDR", description: "Aucun JDR n'a encore été créé.", color: NO_STYLE.color });
  }

  // regroupement en messages (10 embeds max, ~5000 caractères max)
  const messages = [];
  let msg = [];
  let size = 0;

  for (const e of embeds) {
    const len = e.title.length + e.description.length;
    if (msg.length && (msg.length >= 10 || size + len > MESSAGE_MAX)) {
      messages.push(msg);
      msg = [];
      size = 0;
    }
    msg.push(e);
    size += len;
  }
  if (msg.length) messages.push(msg);

  return messages.map((embedsOfMsg, i) => ({
    content: i === 0 ? "📚 **Liste des JDR**" : "",
    embeds: embedsOfMsg
  }));
}

async function buildListPlan(guildId) {
  const [jdrs, profiles, styles, coMjs] = await Promise.all([getAllJdr(guildId), getProfilesByGuild(guildId), getStyles(guildId), getCoMjsByJdr(guildId)]);
  return buildPlan(jdrs, profiles, styles, coMjs);
}

function toPayload(item, isLast) {
  const embeds = item.embeds.map((e, i) => {
    const b = new EmbedBuilder().setTitle(e.title).setDescription(e.description).setColor(e.color);
    if (isLast && i === item.embeds.length - 1) {
      b.setFooter({ text: "Liste mise à jour automatiquement" }).setTimestamp();
    }
    return b;
  });

  return { content: item.content, embeds, allowedMentions: { parse: [] } };
}

// ==================================================
// PUBLICATION / MISE À JOUR (ne casse jamais l'appelant)
// ==================================================
async function updateJdrList(client, guildId, { force = false } = {}) {
  try {
    const cfg = await getListMessage(guildId);
    if (!cfg) return false;

    const guild = client.guilds.cache.get(guildId);
    if (!guild) return false;

    const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return false;

    const plan = await buildListPlan(guildId);
    const signature = JSON.stringify(plan);

    if (!force && lastSignature.get(guildId) === signature) return true;

    // messages existants : si l'un d'eux a disparu, on republie tout dans l'ordre
    const existing = [];
    let broken = false;

    for (const id of cfg.messageIds) {
      const m = await channel.messages.fetch(id).catch(() => null);
      if (!m) { broken = true; break; }
      existing.push(m);
    }

    if (broken) {
      for (const id of cfg.messageIds) {
        const m = await channel.messages.fetch(id).catch(() => null);
        if (m) await m.delete().catch(() => {});
      }
      existing.length = 0;
    }

    const ids = [];
    for (let i = 0; i < plan.length; i++) {
      const payload = toPayload(plan[i], i === plan.length - 1);

      if (existing[i]) {
        await existing[i].edit(payload);
        ids.push(existing[i].id);
      } else {
        const m = await channel.send(payload);
        ids.push(m.id);
      }
    }

    for (let i = plan.length; i < existing.length; i++) {
      await existing[i].delete().catch(() => {});
    }

    await setListMessage(guildId, channel.id, ids);
    lastSignature.set(guildId, signature);
    return true;

  } catch (err) {
    console.log("[LISTE JDR] mise à jour impossible :", err.message);
    return false;
  }
}

// Appelé chaque minute : ne modifie les messages que si le contenu a changé
// (création / suppression / modification d'un JDR, même faite par une commande existante)
async function refreshAllJdrLists(client) {
  try {
    for (const guildId of await listListMessages()) {
      await updateJdrList(client, guildId);
    }
  } catch (err) {
    console.log("[LISTE JDR] refresh global impossible :", err.message);
  }
}

module.exports = {
  buildPlan,
  buildListPlan,
  updateJdrList,
  refreshAllJdrLists
};
