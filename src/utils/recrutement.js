// Recrutement : places par JDR / groupe, candidatures (les surplus restent en liste d'attente), forum
const { record } = require("./logs");
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const db = require("../database/mysql");
const { getJdr } = require("../database/jdrRepository");
const { getProfile, getProfilesByGuild, setProfile } = require("../database/profileRepository");
const { listGroups, addMember } = require("../database/groupRepository");
const { getCoMjs } = require("../database/accessRepository");

let ready = null;
function ensure() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS jdr_places (jdrId VARCHAR(32), groupId INT, places INT, PRIMARY KEY (jdrId, groupId))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_candidatures (id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32), jdrId VARCHAR(32), userId VARCHAR(32), message TEXT, status VARCHAR(10) DEFAULT 'attente') DEFAULT CHARSET=utf8mb4");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_recrut_msg (jdrId VARCHAR(32) PRIMARY KEY, threadId VARCHAR(32), messageId VARCHAR(32))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_recrut_open (jdrId VARCHAR(32), groupId INT, userId VARCHAR(32), PRIMARY KEY (jdrId, groupId))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_recrut_gmsg (jdrId VARCHAR(32), groupId INT, threadId VARCHAR(32), messageId VARCHAR(32), PRIMARY KEY (jdrId, groupId))");
    await db.query("ALTER TABLE jdr_candidatures ADD COLUMN groupId INT NOT NULL DEFAULT 0").catch(e => { if (e.code !== "ER_DUP_FIELDNAME") throw e; });
    await db.query("CREATE TABLE IF NOT EXISTS jdr_recrut_role (guildId VARCHAR(32) PRIMARY KEY, roleId VARCHAR(32))");
  })().catch(e => { ready = null; throw e; });
  return ready;
}
async function sql(q, p) { await ensure(); const [r] = await db.execute(q, p); return r; }

const setRole = (g, r) => sql("REPLACE INTO jdr_recrut_role VALUES (?, ?)", [g, r]);
const getRole = async g => (await sql("SELECT roleId FROM jdr_recrut_role WHERE guildId = ?", [g]))[0]?.roleId || null;
const setPlaces = (jdrId, groupId, n) => sql("REPLACE INTO jdr_places VALUES (?, ?, ?)", [jdrId, groupId, n]);
const pending = jdrId => sql("SELECT * FROM jdr_candidatures WHERE jdrId = ? AND status = 'attente' ORDER BY id", [jdrId]);

// une ligne par groupe, ou une pour le JDR s'il n'a pas de groupe ; free = null si places non définies
async function slots(jdr) {
  const set = new Map((await sql("SELECT groupId, places FROM jdr_places WHERE jdrId = ?", [jdr.id])).map(r => [r.groupId, r.places]));
  const groups = await listGroups(jdr.id);
  const players = groups.length ? 0 : (await sql("SELECT COUNT(*) n FROM jdr_players WHERE jdrId = ?", [jdr.id]))[0].n;
  return (groups.length ? groups : [{ id: 0, name: null }]).map(g => {
    const places = set.has(g.id) ? set.get(g.id) : null;
    const used = g.id ? g.members.length : Number(players);
    return { id: g.id, name: g.name, places, used, free: places === null ? null : Math.max(0, places - used) };
  });
}
const slotText = s => `${s.name ? `👥 ${s.name} : ` : ""}${s.places === null ? `${s.used} joueur(s)` : s.free ? `${s.free}/${s.places} place(s) libre(s)` : "complet"}`;

// groupes ouverts : Map groupId -> MJ qui a ouvert
async function openMap(jdr, profile, list) {
  if (profile?.recruitment !== "ouvert") return new Map();
  const rows = await sql("SELECT groupId, userId FROM jdr_recrut_open WHERE jdrId = ?", [jdr.id]);
  // recrutement ouvert avant le découpage par groupe : tout est ouvert
  if (!rows.length) {
    const opener = await require("./notifyMj").getChannel(`o:${jdr.id}`, "opener") || jdr.ownerId;
    return new Map(list.map(s => [s.id, opener]));
  }
  return new Map(rows.filter(x => list.some(s => s.id === x.groupId)).map(x => [x.groupId, x.userId]));
}
const state = async jdr => {
  const list = await slots(jdr);
  const open = await openMap(jdr, await getProfile(jdr.id), list);
  return list.map(s => ({ ...s, open: open.has(s.id), openedBy: open.get(s.id) || null }));
};

const applyButton = (jdrId, s) => new Btn().setCustomId(`recrut:apply:${jdrId}:${s.id}`)
  .setLabel(`Je postule${s.name ? ` → ${s.name}` : ""}`.slice(0, 80)).setEmoji("✋").setStyle(S.Success);

// appelé par le forum : places sur la fiche + un bouton « Je postule » par groupe ouvert
async function decorate(embed, jdr, profile) {
  const list = await slots(jdr);
  const open = await openMap(jdr, profile, list);
  if (list.some(s => s.name || s.places !== null)) {
    embed.addFields({ name: "🪑 Places", value: list.map(s => slotText(s) + (s.name && open.has(s.id) ? " · recrute" : "")).join("\n").slice(0, 1024) });
  }
  const buttons = list.filter(s => open.has(s.id)).slice(0, 25).map(s => applyButton(jdr.id, s));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(new Row().addComponents(buttons.slice(i, i + 5)));
  return rows;
}

// épingle « au mieux » : sans la permission, le message reste simplement non épinglé
const pin = message => message && !message.pinned && message.pin().catch(e => console.log("[RECRUT] épinglage impossible :", e.message));

async function deleteMessage(guild, m) {
  const thread = await guild.client.channels.fetch(m.threadId).catch(() => null);
  const message = thread && await thread.messages.fetch(m.messageId).catch(() => null);
  if (message) await message.delete().catch(e => console.log("[RECRUT]", e.message));
}
async function removeAnnounce(guild, jdrId, groupId) {
  const [m] = await sql("SELECT * FROM jdr_recrut_gmsg WHERE jdrId = ? AND groupId = ?", [jdrId, groupId]);
  if (!m) return;
  await deleteMessage(guild, m);
  await sql("DELETE FROM jdr_recrut_gmsg WHERE jdrId = ? AND groupId = ?", [jdrId, groupId]);
}
// annonce unique publiée avant le découpage par groupe
async function removeOldAnnounce(guild, jdrId) {
  const [m] = await sql("SELECT * FROM jdr_recrut_msg WHERE jdrId = ?", [jdrId]);
  if (!m) return;
  await deleteMessage(guild, m);
  await sql("DELETE FROM jdr_recrut_msg WHERE jdrId = ?", [jdrId]);
}

async function announce(guild, jdr, slot) {
  await removeAnnounce(guild, jdr.id, slot.id);
  const profile = await getProfile(jdr.id);
  const thread = profile?.forumThreadId && await guild.client.channels.fetch(profile.forumThreadId).catch(() => null);
  if (!thread) return;
  const role = await getRole(guild.id);
  const places = slot.places === null ? "" : ` ${slot.free ? `${slot.free} place(s) libre(s)` : "complet"}`;
  const sent = await thread.send({ components: [new Row().addComponents(applyButton(jdr.id, slot))],
    content: `📣 **Le recrutement est ouvert${slot.name ? ` pour le groupe ${slot.name}` : ""} !**${places}${role ? ` <@&${role}>` : ""}`.slice(0, 2000),
    allowedMentions: { roles: role ? [role] : [] } });
  await sql("REPLACE INTO jdr_recrut_gmsg VALUES (?, ?, ?, ?)", [jdr.id, slot.id, thread.id, sent.id]);
}

// enregistre la liste des groupes ouverts, puis statut du JDR, fiche du forum et annonces
async function apply(guild, jdr, wanted) {
  const before = await state(jdr);
  await sql("DELETE FROM jdr_recrut_open WHERE jdrId = ?", [jdr.id]);
  for (const [groupId, userId] of wanted) await sql("INSERT INTO jdr_recrut_open VALUES (?, ?, ?)", [jdr.id, groupId, userId]);
  await setProfile(guild.id, jdr.id, { recruitment: wanted.size ? "ouvert" : "ferme" });
  await require("./jdrList").updateJdrList(guild.client, guild.id).catch(e => console.log("[RECRUT]", e.message));
  await require("./forum").syncJdrPost(guild, jdr);
  if (!wanted.size) await removeOldAnnounce(guild, jdr.id);
  // annonces des groupes fermés ou supprimés
  for (const m of await sql("SELECT groupId FROM jdr_recrut_gmsg WHERE jdrId = ?", [jdr.id])) {
    if (!wanted.has(m.groupId)) await removeAnnounce(guild, jdr.id, m.groupId);
  }
  for (const s of before) if (wanted.has(s.id) && !s.open) await announce(guild, jdr, s);
}
const openNow = async jdr => new Map((await state(jdr)).filter(s => s.open).map(s => [s.id, s.openedBy]));

// ouvre ou ferme un seul groupe (0 = JDR sans groupe)
async function setOpen(guild, jdr, groupId, open, userId, web = false) {
  const wanted = await openNow(jdr);
  if (open === wanted.has(groupId)) return;
  if (open) wanted.set(groupId, userId); else wanted.delete(groupId);
  await apply(guild, jdr, wanted);
  record(guild, "profil", { title: `Recrutement ${open ? "ouvert" : "fermé"}`, text: `**${jdr.name}**${await slotName(jdr, groupId)}`, userId, web });
}
const slotName = async (jdr, id) => { const s = id && (await slots(jdr)).find(x => x.id === id); return s?.name ? ` (${s.name})` : ""; };
// places modifiées par un MJ (Discord ou panel web)
const logPlaces = (guild, jdr, slot, places, userId, web = false) => record(guild, "profil", {
  title: "Nombre de places", text: `**${jdr.name}**${slot.name ? ` (${slot.name})` : ""} : ${places}`, userId, web });

// enveloppe une commande : met le recrutement et la fiche du forum à jour
const after = run => async interaction => {
  const jdrId = interaction.options.getString("jdr");
  const asked = interaction.options.getString("recrutement");
  let previous = new Map();
  try {
    const jdr = await getJdr(interaction.guild.id, jdrId);
    if (jdr) previous = await openNow(jdr);
  } catch (e) { console.log("[RECRUT]", e.message); }
  await run(interaction);
  try {
    const jdr = await getJdr(interaction.guild.id, jdrId);
    if (!jdr) return;
    const status = (await getProfile(jdrId))?.recruitment;
    // /jdr_profil : « ouvert » ouvre tous les groupes, « ferme » les ferme tous
    if (asked && (status === "ouvert" || status === "ferme")) {
      const list = await slots(jdr);
      const wanted = new Map(status === "ouvert" ? list.map(s => [s.id, previous.get(s.id) || interaction.user.id]) : []);
      await setProfile(interaction.guild.id, jdrId, { recruitment: previous.size ? "ouvert" : "ferme" });
      return await apply(interaction.guild, jdr, wanted);
    }
    // groupe supprimé : s’il ne reste aucun groupe ouvert, le recrutement se ferme
    const now = await openNow(jdr);
    if (status === "ouvert" && previous.size && !now.size) return await apply(interaction.guild, jdr, now);
    for (const groupId of previous.keys()) if (!now.has(groupId)) await removeAnnounce(interaction.guild, jdr.id, groupId);
    await require("./forum").syncJdrPost(interaction.guild, jdr);
  } catch (e) { console.log("[RECRUT]", e.message); }
};

async function notifyMj(guild, jdr, c) {
  const all = await state(jdr);
  const list = all.filter(s => s.id === c.groupId);
  const buttons = list.slice(0, 4).map(s => new Btn().setCustomId(`recrut:ok:${c.id}:${s.id}`)
    .setLabel(`Accepter${s.name ? ` → ${s.name}` : ""}`.slice(0, 80)).setStyle(S.Success));
  buttons.push(new Btn().setCustomId(`recrut:no:${c.id}`).setLabel("Refuser").setStyle(S.Danger));
  const content = `✋ **Candidature** pour **${jdr.name}**${list[0]?.name ? ` (${list[0].name})` : ""} (${guild.name})\nDe <@${c.userId}>\n${list.map(slotText).join(" · ")}\n\n${c.message || "*Pas de message*"}`.slice(0, 2000);
  const notify = require("./notifyMj");
  const mj = list[0]?.openedBy || jdr.ownerId;
  const where = await notify.getChannel(`r:${jdr.id}`, mj);
  const forumId = (await getProfile(jdr.id))?.forumThreadId;
  // dans le forum (visible de tous), le message de présentation n’est pas recopié
  const shown = where === "forum" && forumId
    ? `✋ **Candidature** pour **${jdr.name}**${list[0]?.name ? ` (${list[0].name})` : ""} de <@${c.userId}>\nMessage à lire dans le panel : MJ › Recrutement.`
    : content;
  await notify.send(guild.client, `r:${jdr.id}`, mj, { content: shown, components: [new Row().addComponents(buttons)] }, forumId);
}

// accepte ou refuse ; renvoie le texte à afficher
async function decide(guild, member, id, accept, groupId = 0, web = false) {
  const [c] = await sql("SELECT * FROM jdr_candidatures WHERE id = ? AND guildId = ? AND status = 'attente'", [id, guild.id]);
  if (!c) return "ℹ️ Candidature déjà traitée";
  const jdr = await getJdr(guild.id, c.jdrId);
  if (!jdr || !(await require("./jdrRights").canRunJdr({ guild, member, user: member.user }, jdr))) return "⛔ Tu n’es pas MJ de ce JDR";
  const target = await guild.members.fetch(c.userId).catch(() => null);
  if (accept) {
    if (!target) return "❌ Cette personne a quitté le serveur";
    const slot = (await slots(jdr)).find(s => s.id === (c.groupId || Number(groupId)));
    if (!slot) return "❌ Choisis un groupe (panel : MJ › Recrutement)";
    if (slot.free === 0) return "🪑 Complet : la candidature reste en liste d’attente";
    await target.roles.add(jdr.playersRoleId);
    await sql("INSERT INTO jdr_players (jdrId, userId) VALUES (?, ?) ON DUPLICATE KEY UPDATE userId = userId", [jdr.id, c.userId]);
    if (slot.id) {
      const group = (await listGroups(jdr.id)).find(g => g.id === slot.id);
      await addMember(group.id, c.userId);
      await require("./groupRoles").giveGroupRole(guild, group, c.userId, jdr);
    }
  }
  await sql("UPDATE jdr_candidatures SET status = ? WHERE id = ?", [accept ? "acceptee" : "refusee", c.id]);
  await target?.send(accept ? `✅ Ta candidature pour **${jdr.name}** est acceptée !` : `❌ Ta candidature pour **${jdr.name}** n’a pas été retenue.`).catch(() => {});
  await require("./forum").syncJdrPost(guild, jdr);
  record(guild, "joueurs", { title: accept ? "Candidature acceptée" : "Candidature refusée", text: `<@${c.userId}> pour **${jdr.name}**`, userId: member.id, web });
  return accept ? `✅ <@${c.userId}> a rejoint **${jdr.name}**` : "✅ Candidature refusée";
}

// fait déjà partie du groupe (ou du JDR sans groupe), ou en est le MJ propriétaire
const isInside = (member, jdr, slot, groups) => jdr.ownerId === member.id || (slot.id
  ? !!groups.find(g => g.id === slot.id)?.members.includes(member.id)
  : member.roles.cache.has(jdr.playersRoleId));

const sending = new Set(); // évite deux candidatures sur un double clic
async function postulate(guild, member, jdr, slot, message, web = false) {
  const key = `${jdr.id}:${slot.id}:${member.id}`;
  if (sending.has(key)) return "ℹ️ Ta candidature est déjà en attente";
  sending.add(key);
  try {
    if ((await pending(jdr.id)).some(c => c.userId === member.id && c.groupId === slot.id)) return "ℹ️ Ta candidature est déjà en attente";
    const c = { userId: member.id, groupId: slot.id, message };
    c.id = (await sql("INSERT INTO jdr_candidatures (guildId, jdrId, userId, message, groupId) VALUES (?,?,?,?,?)", [guild.id, jdr.id, c.userId, c.message, c.groupId])).insertId;
    // déjà enregistrée : le MJ la voit dans le panel même si la notification échoue
    await notifyMj(guild, jdr, c).catch(e => console.log("[RECRUT] notification impossible :", e.message));
    record(guild, "joueurs", { title: "Nouvelle candidature", text: `Pour **${jdr.name}**${slot.name ? ` (${slot.name})` : ""}`, userId: c.userId, web });
    return slot.free === 0 ? "✅ Complet : tu es sur la liste d’attente" : "✅ Candidature envoyée au MJ";
  } finally { sending.delete(key); }
}

// recrutements ouverts du serveur, vus par un membre (panel web) ou par personne en particulier (liste publique)
async function openFor(guild, member, jdrs) {
  const byId = await getProfilesByGuild(guild.id);
  const list = await Promise.all(jdrs.filter(j => byId.get(j.id)?.recruitment === "ouvert").map(async jdr => {
    const [all, wait, groups] = await Promise.all([state(jdr), pending(jdr.id), listGroups(jdr.id)]);
    return { jdr, profile: byId.get(jdr.id), slots: all.filter(s => s.open).map(s => ({
      id: s.id, name: s.name, places: s.places, used: s.used, free: s.free,
      mine: !member ? null : isInside(member, jdr, s, groups) ? "membre" : wait.some(c => c.userId === member.id && c.groupId === s.id) ? "attente" : null })) };
  }));
  return list.filter(x => x.slots.length);
}

// candidature depuis le panel web
async function applyWeb(guild, member, jdr, groupId, message) {
  const slot = (await state(jdr)).find(s => s.open && s.id === groupId);
  if (!slot) return { error: "Le recrutement est fermé" };
  if (isInside(member, jdr, slot, await listGroups(jdr.id))) return { error: "Tu en fais déjà partie" };
  return { text: await postulate(guild, member, jdr, slot, message, true) };
}

async function handle(interaction) {
  const [, action, id, groupId] = interaction.customId.split(":");
  try {
    if (action === "apply" || action === "send") {
      const jdr = await getJdr(interaction.guild.id, id);
      const open = jdr ? (await state(jdr)).filter(s => s.open) : [];
      // ancien bouton sans groupe : accepté seulement s’il n’y a qu’un groupe ouvert
      const slot = groupId === undefined ? (open.length === 1 ? open[0] : null) : open.find(s => s.id === Number(groupId));
      if (!slot) return interaction.reply({ content: "❌ Recrutement fermé ou bouton périmé : utilise un bouton de la fiche du JDR", ephemeral: true });
      if (isInside(interaction.member, jdr, slot, slot.id ? await listGroups(jdr.id) : [])) return interaction.reply({ content: "ℹ️ Tu en fais déjà partie", ephemeral: true });
      if (action === "apply") {
        return interaction.showModal(new ModalBuilder().setCustomId(`recrut:send:${id}:${slot.id}`).setTitle(`Je postule${slot.name ? ` · ${slot.name}` : ""}`.slice(0, 45)).addComponents(new Row().addComponents(
          new TextInputBuilder().setCustomId("msg").setLabel("Message de présentation (facultatif)").setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false))));
      }
      await interaction.deferReply({ ephemeral: true });
      return interaction.editReply(await postulate(interaction.guild, interaction.member, jdr, slot, interaction.fields.getTextInputValue("msg")));
    }
    await interaction.deferReply({ ephemeral: true });
    // boutons reçus en MP : le serveur vient de la candidature
    const [c] = await sql("SELECT guildId FROM jdr_candidatures WHERE id = ?", [Number(id)]);
    const guild = c && interaction.client.guilds.cache.get(c.guildId);
    const member = guild && await guild.members.fetch(interaction.user.id);
    if (!member) return interaction.editReply("❌ Candidature introuvable");
    return interaction.editReply(await decide(guild, member, Number(id), action === "ok", groupId));
  } catch (e) {
    console.log("[RECRUT]", e);
    return interaction.editReply("❌ Action impossible, réessaie depuis le panel").catch(() => {});
  }
}

module.exports = { openFor, applyWeb, logPlaces, state, setOpen, pin, getRole, setRole, setPlaces, slots, pending, decorate, after, decide, handle };
