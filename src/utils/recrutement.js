// Recrutement : places par JDR / groupe, candidatures (les surplus restent en liste d'attente), forum
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const db = require("../database/mysql");
const { getJdr } = require("../database/jdrRepository");
const { getProfile } = require("../database/profileRepository");
const { listGroups, addMember } = require("../database/groupRepository");
const { getCoMjs } = require("../database/accessRepository");

let ready = null;
function ensure() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS jdr_places (jdrId VARCHAR(32), groupId INT, places INT, PRIMARY KEY (jdrId, groupId))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_candidatures (id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32), jdrId VARCHAR(32), userId VARCHAR(32), message TEXT, status VARCHAR(10) DEFAULT 'attente') DEFAULT CHARSET=utf8mb4");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_recrut_msg (jdrId VARCHAR(32) PRIMARY KEY, threadId VARCHAR(32), messageId VARCHAR(32))");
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

// appelé par le forum : places sur la fiche + bouton « Je postule » si le recrutement est ouvert
async function decorate(embed, jdr, profile) {
  const list = await slots(jdr);
  if (list.some(s => s.name || s.places !== null)) embed.addFields({ name: "🪑 Places", value: list.map(slotText).join("\n").slice(0, 1024) });
  return profile?.recruitment === "ouvert"
    ? [new Row().addComponents(new Btn().setCustomId(`recrut:apply:${jdr.id}`).setLabel("Je postule").setEmoji("✋").setStyle(S.Success))] : [];
}

const applyRow = jdrId => new Row().addComponents(new Btn().setCustomId(`recrut:apply:${jdrId}`).setLabel("Je postule").setEmoji("✋").setStyle(S.Success));

// épingle « au mieux » : sans la permission, le message reste simplement non épinglé
const pin = message => message && !message.pinned && message.pin().catch(e => console.log("[RECRUT] épinglage impossible :", e.message));

async function removeAnnounce(guild, jdrId) {
  const [m] = await sql("SELECT * FROM jdr_recrut_msg WHERE jdrId = ?", [jdrId]);
  if (!m) return;
  const thread = await guild.client.channels.fetch(m.threadId).catch(() => null);
  const message = thread && await thread.messages.fetch(m.messageId).catch(() => null);
  if (message) await message.delete().catch(e => console.log("[RECRUT]", e.message));
  await sql("DELETE FROM jdr_recrut_msg WHERE jdrId = ?", [jdrId]);
}

async function announce(guild, jdr) {
  await removeAnnounce(guild, jdr.id);
  const profile = await getProfile(jdr.id);
  const thread = profile?.forumThreadId && await guild.client.channels.fetch(profile.forumThreadId).catch(() => null);
  if (!thread) return;
  const [r] = await sql("SELECT roleId FROM jdr_recrut_role WHERE guildId = ?", [guild.id]);
  const list = (await slots(jdr)).filter(s => s.places !== null).map(slotText).join(" · ");
  const sent = await thread.send({ components: [applyRow(jdr.id)], content: `📣 **Le recrutement est ouvert !** ${list}${r?.roleId ? ` <@&${r.roleId}>` : ""}`.slice(0, 2000),
    allowedMentions: { roles: r?.roleId ? [r.roleId] : [] } });
  await sql("REPLACE INTO jdr_recrut_msg VALUES (?, ?, ?)", [jdr.id, thread.id, sent.id]);
  await pin(sent);
}

// enveloppe une commande : met la fiche du forum à jour, annonce l'ouverture du recrutement
const after = run => async interaction => {
  const jdrId = interaction.options.getString("jdr");
  const open = async () => (await getProfile(jdrId))?.recruitment === "ouvert";
  const before = await open().catch(() => true);
  await run(interaction);
  try {
    const jdr = await getJdr(interaction.guild.id, jdrId);
    if (!jdr) return;
    await require("./forum").syncJdrPost(interaction.guild, jdr);
    const now = await open();
    if (!before && now) await announce(interaction.guild, jdr);
    if (!now) await removeAnnounce(interaction.guild, jdr.id);
  } catch (e) { console.log("[RECRUT]", e.message); }
};

async function notifyMj(guild, jdr, c) {
  const list = await slots(jdr);
  const buttons = list.slice(0, 4).map(s => new Btn().setCustomId(`recrut:ok:${c.id}:${s.id}`)
    .setLabel(`Accepter${s.name ? ` → ${s.name}` : ""}`.slice(0, 80)).setStyle(S.Success));
  buttons.push(new Btn().setCustomId(`recrut:no:${c.id}`).setLabel("Refuser").setStyle(S.Danger));
  const content = `✋ **Candidature** pour **${jdr.name}** (${guild.name})\nDe <@${c.userId}>\n${list.map(slotText).join(" · ")}\n\n${c.message || "*Pas de message*"}`.slice(0, 2000);
  for (const id of new Set([jdr.ownerId, ...await getCoMjs(jdr.id)])) {
    const user = id && await guild.client.users.fetch(id).catch(() => null);
    await user?.send({ content, components: [new Row().addComponents(buttons)], allowedMentions: { parse: [] } }).catch(() => {});
  }
}

// accepte ou refuse ; renvoie le texte à afficher
async function decide(guild, member, id, accept, groupId = 0) {
  const [c] = await sql("SELECT * FROM jdr_candidatures WHERE id = ? AND guildId = ? AND status = 'attente'", [id, guild.id]);
  if (!c) return "ℹ️ Candidature déjà traitée";
  const jdr = await getJdr(guild.id, c.jdrId);
  if (!jdr || !(await require("./jdrRights").canRunJdr({ guild, member, user: member.user }, jdr))) return "⛔ Tu n’es pas MJ de ce JDR";
  const target = await guild.members.fetch(c.userId).catch(() => null);
  if (accept) {
    if (!target) return "❌ Cette personne a quitté le serveur";
    const slot = (await slots(jdr)).find(s => s.id === Number(groupId));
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
  return accept ? `✅ <@${c.userId}> a rejoint **${jdr.name}**` : "✅ Candidature refusée";
}

async function handle(interaction) {
  const [, action, id, groupId] = interaction.customId.split(":");
  try {
    if (action === "apply") {
      return interaction.showModal(new ModalBuilder().setCustomId(`recrut:send:${id}`).setTitle("Je postule").addComponents(new Row().addComponents(
        new TextInputBuilder().setCustomId("msg").setLabel("Message de présentation (facultatif)").setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false))));
    }
    await interaction.deferReply({ ephemeral: true });
    if (action === "send") {
      const jdr = await getJdr(interaction.guild.id, id);
      if (!jdr || (await getProfile(id))?.recruitment !== "ouvert") return interaction.editReply("❌ Le recrutement est fermé");
      if (interaction.member.roles.cache.has(jdr.playersRoleId) || jdr.ownerId === interaction.user.id) return interaction.editReply("ℹ️ Tu fais déjà partie de ce JDR");
      if ((await pending(id)).some(c => c.userId === interaction.user.id)) return interaction.editReply("ℹ️ Ta candidature est déjà en attente");
      const c = { userId: interaction.user.id, message: interaction.fields.getTextInputValue("msg") };
      c.id = (await sql("INSERT INTO jdr_candidatures (guildId, jdrId, userId, message) VALUES (?,?,?,?)", [interaction.guild.id, id, c.userId, c.message])).insertId;
      await notifyMj(interaction.guild, jdr, c);
      const full = (await slots(jdr)).every(s => s.free === 0);
      return interaction.editReply(full ? "✅ JDR complet : tu es sur la liste d’attente" : "✅ Candidature envoyée au MJ");
    }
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

module.exports = { pin, getRole, setRole, setPlaces, slots, pending, decorate, after, decide, handle };
