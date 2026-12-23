const { ChannelType, ChannelFlags, EmbedBuilder } = require("discord.js");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { getProfile, getProfilesByGuild, setForumThread } = require("../database/profileRepository");
const { getAllJdr } = require("../database/jdrRepository");
const { getStyles } = require("./styles");
const { STATUS, RECRUIT, statusText, recruitText } = require("./jdrStatus");

// Un sujet par JDR dans le forum des JDR. Les tags du forum reprennent les statuts définis par le MJ
// (En cours / À venir, Recrutement ouvert / fermé) : le bot crée les tags manquants.
// Toutes les fonctions sont « au mieux » : elles ne lèvent jamais d'erreur vers l'appelant.
const TAGS = [
  ["en_cours", STATUS.en_cours], ["a_venir", STATUS.a_venir],
  ["ouvert", RECRUIT.ouvert], ["ferme", RECRUIT.ferme]
];
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

async function getForum(guild) {
  const { forumChannelId } = await getGuildSettings(guild.id);
  if (!forumChannelId) return null;
  const ch = await guild.channels.fetch(forumChannelId).catch(() => null);
  return ch && ch.type === ChannelType.GuildForum ? ch : null;
}

// crée les tags manquants ; renvoie { forum, tags: { en_cours: id, a_venir: id, ouvert: id, ferme: id } }
async function ensureTags(forum) {
  const have = [...forum.availableTags];
  const missing = TAGS.filter(([, d]) => !have.some(t => norm(t.name) === norm(d.label)));

  if (missing.length && have.length + missing.length <= 20) {
    forum = (await forum.setAvailableTags([
      ...have,
      ...missing.map(([, d]) => ({ name: d.label, emoji: { id: null, name: d.emoji } }))
    ])) || forum;
  }

  const tags = {};
  for (const [key, d] of TAGS) tags[key] = forum.availableTags.find(t => norm(t.name) === norm(d.label))?.id || null;
  return { forum, tags };
}

function buildEmbed(jdr, profile, styles) {
  const style = styles.find(s => s.key === profile?.style);
  return new EmbedBuilder()
    .setTitle(jdr.name)
    .setColor(style?.color ?? 0x5865f2)
    .setDescription((profile?.description || "").trim() || "*Pas encore de description*")
    .addFields(
      { name: "🎙️ MJ", value: jdr.ownerId ? `<@${jdr.ownerId}>` : "*non défini*", inline: true },
      { name: "🎨 Style", value: style ? `${style.emoji} ${style.label}` : "*non défini*", inline: true },
      { name: "📌 Statut", value: statusText(profile) || "*non défini*", inline: true },
      { name: "🧑‍🤝‍🧑 Recrutement", value: recruitText(profile) || "*non défini*", inline: true }
    );
}

// crée (ou met à jour) le sujet d'un JDR ; null = pas de forum défini
async function syncJdrPost(guild, jdr) {
  try {
    let forum = await getForum(guild);
    if (!forum) return null;

    const [profile, styles] = await Promise.all([getProfile(jdr.id), getStyles(guild.id)]);
    const ensured = await ensureTags(forum).catch(err => {
      console.log("[FORUM] tags impossibles :", err.message);
      return { forum, tags: {} };
    });
    forum = ensured.forum;
    const { tags } = ensured;

    let applied = [tags[profile?.status], tags[profile?.recruitment]].filter(Boolean);
    const requireTag = typeof forum.flags?.has === "function" && forum.flags.has(ChannelFlags.RequireTag);
    if (!applied.length && requireTag) applied = [tags.a_venir || forum.availableTags[0]?.id].filter(Boolean);

    const embed = buildEmbed(jdr, profile, styles);
    const message = { embeds: [embed], allowedMentions: { parse: [] } };

    let thread = profile?.forumThreadId ? await guild.client.channels.fetch(profile.forumThreadId).catch(() => null) : null;
    if (thread && thread.parentId !== forum.id) thread = null; // sujet d'un ancien forum

    if (thread) {
      if (thread.archived) await thread.setArchived(false).catch(() => {});
      await thread.setAppliedTags(applied);
      const starter = await thread.fetchStarterMessage().catch(() => null);
      if (starter) await starter.edit(message).catch(() => {});
      return { ok: true, created: false };
    }

    const created = await forum.threads.create({
      name: String(jdr.name).slice(0, 100),
      message,
      appliedTags: applied,
      reason: `Sujet du JDR « ${jdr.name} »`
    });
    await setForumThread(guild.id, jdr.id, created.id);
    return { ok: true, created: true };
  } catch (err) {
    console.log("[FORUM] sujet impossible :", err.message);
    return { ok: false, error: err.message };
  }
}

// supprime le sujet d'un JDR (JDR supprimé)
async function deleteJdrPost(guild, jdrId) {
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

module.exports = { getForum, ensureTags, syncJdrPost, deleteJdrPost, syncAllPosts, removeAllPosts, syncNote };
