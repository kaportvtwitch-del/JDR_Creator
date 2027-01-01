const { ChannelType, ChannelFlags, EmbedBuilder } = require("discord.js");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { getProfile, getProfilesByGuild, setForumThread } = require("../database/profileRepository");
const { getAllJdr } = require("../database/jdrRepository");
const { getStyles } = require("./styles");
const { played, playedText } = require("./sessionNumber");
const { getCoMjs } = require("../database/accessRepository");
const { STATUS, RECRUIT, statusText, recruitText } = require("./jdrStatus");

// Un sujet par JDR dans le forum des JDR. Les tags du forum reprennent les statuts définis par le MJ
// (En cours / À venir, Recrutement ouvert / fermé) et la liste des styles du serveur : le bot crée
// les tags manquants et retire celui d'un style supprimé. Les tags ajoutés à la main sont conservés.
// Toutes les fonctions sont « au mieux » : elles ne lèvent jamais d'erreur vers l'appelant.
const STATUS_TAGS = [
  ["en_cours", STATUS.en_cours], ["a_venir", STATUS.a_venir],
  ["ouvert", RECRUIT.ouvert], ["ferme", RECRUIT.ferme]
];
const mjCards = () => require("./mjCards"); // chargé à l'usage : les deux fichiers s'appellent
const MAX_FORUM_TAGS = 20; // limite Discord par forum
const tagName = (label) => { // limite Discord : 20 caractères ("A / B" trop long => "A")
  const s = String(label);
  return (s.length > 20 ? s.split(" / ")[0] : s).slice(0, 20).trim();
};
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const findTag = (list, label) => list.find(t => norm(t.name) === norm(tagName(label)));

async function getForum(guild) {
  const { forumChannelId } = await getGuildSettings(guild.id);
  if (!forumChannelId) return null;
  const ch = await guild.channels.fetch(forumChannelId).catch(() => null);
  return ch && ch.type === ChannelType.GuildForum ? ch : null;
}

// aligne les tags du forum : statuts + styles (statuts prioritaires s'il manque de la place)
// renvoie { forum, tags: { en_cours, a_venir, ouvert, ferme }, styleTags: { cléDuStyle: id }, skipped: [noms] }
async function ensureTags(forum, styles = [], removedLabels = []) {
  const wanted = [...STATUS_TAGS.map(([, d]) => d), ...styles];
  const obsolete = removedLabels
    .filter(l => !findTag(wanted.map(d => ({ name: tagName(d.label) })), l))
    .map(l => norm(tagName(l)));

  const next = forum.availableTags.filter(t => !obsolete.includes(norm(t.name)));
  let changed = next.length !== forum.availableTags.length;
  const skipped = [];

  for (const d of wanted) {
    if (findTag(next, d.label)) continue;
    if (next.length >= MAX_FORUM_TAGS) { skipped.push(d.label); continue; }
    next.push({ name: tagName(d.label), emoji: { id: null, name: d.emoji } });
    changed = true;
  }

  if (changed) forum = (await forum.setAvailableTags(next)) || forum;

  const idOf = (d) => findTag(forum.availableTags, d.label)?.id || null;
  return {
    forum,
    tags: Object.fromEntries(STATUS_TAGS.map(([key, d]) => [key, idOf(d)])),
    styleTags: Object.fromEntries(styles.map(s => [s.key, idOf(s)])),
    skipped
  };
}

// met à jour la liste des tags du forum ; null = pas de forum défini
async function syncForumTags(guild, removedLabels = []) {
  try {
    const forum = await getForum(guild);
    if (!forum) return null;
    const { skipped } = await ensureTags(forum, await getStyles(guild.id), removedLabels);
    return { ok: true, skipped };
  } catch (err) {
    console.log("[FORUM] tags impossibles :", err.message);
    return { ok: false, error: err.message };
  }
}

const tagNote = (res) => !res ? "" : !res.ok
  ? "\n⚠️ Tags du forum non mis à jour : vérifie la permission « Gérer les salons » du bot sur le forum"
  : res.skipped.length
    ? `\n⚠️ Forum limité à ${MAX_FORUM_TAGS} tags, sans tag : ${res.skipped.join(", ")}`
    : "\n🏷️ Tags du forum mis à jour";

function buildEmbed(jdr, profile, styles, coMjs = [], playedList = []) {
  const style = styles.find(s => s.key === profile?.style);
  return new EmbedBuilder()
    .setTitle(jdr.name)
    .setColor(style?.color ?? 0x5865f2)
    .setDescription((profile?.description || "").trim() || "*Pas encore de description*")
    .addFields(
      { name: "🎙️ MJ", value: jdr.ownerId ? `<@${jdr.ownerId}>` : "*non défini*", inline: true },
      ...(coMjs.length ? [{ name: "🎙️ MJ secondaire(s)", value: coMjs.map(id => `<@${id}>`).join(", ").slice(0, 1024), inline: true }] : []),
      { name: "🎨 Style", value: style ? `${style.emoji} ${style.label}` : "*non défini*", inline: true },
      { name: "📌 Statut", value: statusText(profile) || "*non défini*", inline: true },
      { name: "🧑‍🤝‍🧑 Recrutement", value: recruitText(profile) || "*non défini*", inline: true },
      ...(playedList.length ? [{ name: "🎲 Sessions déjà jouées", value: playedText(playedList), inline: true }] : [])
    );
}

// crée (ou met à jour) le sujet d'un JDR ; null = pas de forum défini
async function syncJdrPost(guild, jdr) {
  mjCards().soon(guild); // JDR, MJ ou groupe changé : les fiches des MJ suivent
  try {
    let forum = await getForum(guild);
    if (!forum) return null;

    const [profile, styles, coMjs, playedList] = await Promise.all([getProfile(jdr.id), getStyles(guild.id), getCoMjs(jdr.id), played(jdr.id)]);
    const ensured = await ensureTags(forum, styles).catch(err => {
      console.log("[FORUM] tags impossibles :", err.message);
      return { forum, tags: {}, styleTags: {} };
    });
    forum = ensured.forum;
    const { tags, styleTags } = ensured;

    let applied = [tags[profile?.status], tags[profile?.recruitment], styleTags[profile?.style]].filter(Boolean);
    const requireTag = typeof forum.flags?.has === "function" && forum.flags.has(ChannelFlags.RequireTag);
    if (!applied.length && requireTag) applied = [tags.a_venir || forum.availableTags[0]?.id].filter(Boolean);

    const embed = buildEmbed(jdr, profile, styles, coMjs, playedList);
    const buttons = await require("./recrutement").decorate(embed, jdr, profile).catch(e => { console.log("[RECRUT]", e.message); return []; });
    const components = await mjCards().decorate(guild, embed, jdr, buttons).catch(e => { console.log("[FICHE MJ]", e.message); return buttons; });
    const message = { embeds: [embed], components, allowedMentions: { parse: [] } };

    let thread = profile?.forumThreadId ? await guild.client.channels.fetch(profile.forumThreadId).catch(() => null) : null;
    if (thread && thread.parentId !== forum.id) thread = null; // sujet d'un ancien forum

    if (thread) {
      if (thread.archived) await thread.setArchived(false).catch(() => {});
      await thread.setAppliedTags(applied);
      const starter = await thread.fetchStarterMessage().catch(() => null);
      if (starter) {
        await starter.edit(message).catch(() => {});
        await require("./recrutement").pin(starter);
      }
      return { ok: true, created: false };
    }

    const created = await forum.threads.create({
      name: String(jdr.name).slice(0, 100),
      message,
      appliedTags: applied,
      reason: `Sujet du JDR « ${jdr.name} »`
    });
    await setForumThread(guild.id, jdr.id, created.id);
    await require("./recrutement").pin(await created.fetchStarterMessage().catch(() => null));
    return { ok: true, created: true };
  } catch (err) {
    console.log("[FORUM] sujet impossible :", err.message);
    return { ok: false, error: err.message };
  }
}

// supprime le sujet d'un JDR (JDR supprimé)
async function deleteJdrPost(guild, jdrId) {
  mjCards().soon(guild);
  try {
    const profile = await getProfile(jdrId);
    if (!profile?.forumThreadId) return false;
    const thread = await guild.client.channels.fetch(profile.forumThreadId).catch(() => null);
    if (thread) await thread.delete("JDR supprimé").catch(() => {});
    await setForumThread(guild.id, jdrId, null);
    return true;
  } catch (err) {
    console.log("[FORUM] suppression impossible :", err.message);
    return false;
  }
}

// crée / met à jour les sujets de tous les JDR du serveur
async function syncAllPosts(guild) {
  const r = { created: 0, updated: 0, failed: 0 };
  try {
    await syncForumTags(guild); // même sans aucun JDR
    for (const jdr of await getAllJdr(guild.id)) {
      const res = await syncJdrPost(guild, jdr);
      if (!res) return null;
      if (!res.ok) r.failed++;
      else if (res.created) r.created++;
      else r.updated++;
    }
  } catch (err) {
    console.log("[FORUM]", err.message);
    r.failed++;
  }
  return r;
}

// supprime tous les sujets (forum retiré ou remplacé)
async function removeAllPosts(guild) {
  let n = 0;
  try {
    for (const p of (await getProfilesByGuild(guild.id)).values()) {
      if (p.forumThreadId && (await deleteJdrPost(guild, p.jdrId))) n++;
    }
  } catch (err) {
    console.log("[FORUM]", err.message);
  }
  return n;
}

const syncNote = (res) => !res ? "" : res.ok
  ? `\n📚 Sujet du forum ${res.created ? "créé" : "mis à jour"}`
  : "\n⚠️ Sujet du forum non mis à jour : vérifie les permissions du bot sur le forum (voir, créer des sujets, gérer les salons)";

module.exports = { getForum, ensureTags, syncJdrPost, deleteJdrPost, syncAllPosts, removeAllPosts, syncNote, syncForumTags, tagNote };
