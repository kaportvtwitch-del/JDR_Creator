// Journal de campagne : résumé après chaque session, écrit par le MJ ou un joueur désigné
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder } = require("discord.js");
const db = require("../database/mysql");
const { cut } = require("./richText");
const { record } = require("./logs");
const { sessionName, findByNumber } = require("./sessionNumber");
const { getJdr } = require("../database/jdrRepository");
const { getProfile } = require("../database/profileRepository");
const { listGroups } = require("../database/groupRepository");
const { getCoMjs } = require("../database/accessRepository");

let ready = null;
function ensure() {
  if (!ready) ready = (async () => {
    await db.query("CREATE TABLE IF NOT EXISTS jdr_journal (id INT AUTO_INCREMENT PRIMARY KEY, guildId VARCHAR(32), jdrId VARCHAR(32), sessionId INT NULL UNIQUE, groupId INT NULL, startTs BIGINT, authorId VARCHAR(32), title VARCHAR(100), summary TEXT, note TEXT, status VARCHAR(10) DEFAULT 'asked', channelId VARCHAR(32), messageId VARCHAR(32)) DEFAULT CHARSET=utf8mb4");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_journal_off (jdrId VARCHAR(32), groupId INT, PRIMARY KEY (jdrId, groupId))");
    await db.query("CREATE TABLE IF NOT EXISTS jdr_journal_cfg (jdrId VARCHAR(32) PRIMARY KEY, channelId VARCHAR(32), reminder TINYINT DEFAULT 0)");
    await db.query("ALTER TABLE jdr_journal ADD COLUMN num INT NULL").catch(e => { if (e.code !== "ER_DUP_FIELDNAME") throw e; });
  })().catch(e => { ready = null; throw e; });
  return ready;
}
async function sql(q, p) { await ensure(); const [r] = await db.execute(q, p); return r; }

const entry = async id => (await sql("SELECT * FROM jdr_journal WHERE id = ?", [id]))[0];
const entries = jdrId => sql("SELECT * FROM jdr_journal WHERE jdrId = ? AND status IN ('pending','published') ORDER BY startTs DESC LIMIT 50", [jdrId]);
const config = async jdrId => (await sql("SELECT * FROM jdr_journal_cfg WHERE jdrId = ?", [jdrId]))[0] || { channelId: null, reminder: 0 };
const setConfig = (jdrId, channelId, reminder) => sql("REPLACE INTO jdr_journal_cfg VALUES (?, ?, ?)", [jdrId, channelId || null, reminder ? 1 : 0]);
// envoi du MP, activable par groupe (0 = sessions de tous les joueurs) ; activé par défaut
async function targets(jdrId) {
  const off = new Set((await sql("SELECT groupId FROM jdr_journal_off WHERE jdrId = ?", [jdrId])).map(r => r.groupId));
  const groups = await listGroups(jdrId);
  return [{ id: 0, name: groups.length ? "Sessions de tous les joueurs" : "Sessions du JDR" }, ...groups].map(g => ({ id: g.id, name: g.name, on: !off.has(g.id) }));
}
async function setTargets(jdrId, offIds) {
  const valid = (await targets(jdrId)).map(t => t.id);
  await sql("DELETE FROM jdr_journal_off WHERE jdrId = ?", [jdrId]);
  for (const id of valid.filter(v => offIds.includes(v))) await sql("INSERT INTO jdr_journal_off VALUES (?, ?)", [jdrId, id]);
}
const date = ts => new Date(Number(ts)).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
const label = async (jdr, e) => {
  const group = e.groupId ? (await listGroups(jdr.id)).find(g => g.id === e.groupId) : null;
  return `**${jdr.name}**${group ? ` (${group.name})` : ""}${e.num != null ? ` n° ${e.num}` : ""} du ${date(e.startTs)}`;
};
const button = (action, id, text, style = S.Primary) => new Btn().setCustomId(`journal:${action}:${id}`).setLabel(text).setStyle(style);
// MP au seul MJ de la session : celui qui l’a créée (sinon le MJ principal)
const sessionMj = async (jdr, sessionId) => {
  const [s] = await sql("SELECT createdBy FROM jdr_sessions WHERE id = ?", [sessionId]);
  return require("./jdrRights").sessionMjId(jdr, s?.createdBy);
};
const mjIds = async jdr => [...new Set([jdr.ownerId, ...await getCoMjs(jdr.id)])].filter(Boolean);

// sessions terminées depuis moins de 6 h : on propose le résumé au MJ (une seule fois)
async function checkEnded(client) {
  await ensure();
  const now = Date.now();
  const rows = await sql("SELECT s.* FROM jdr_sessions s LEFT JOIN jdr_journal j ON j.sessionId = s.id WHERE j.id IS NULL AND s.startTs + s.durationMin * 60000 BETWEEN ? AND ?", [now - 6 * 3600000, now]);
  for (const s of rows) {
    const jdr = await getJdr(s.guildId, s.jdrId);
    if (!jdr) continue;
    if ((await targets(jdr.id)).some(t => t.id === (s.groupId || 0) && !t.on)) continue;
    const r = await sql("INSERT IGNORE INTO jdr_journal (guildId, jdrId, sessionId, groupId, startTs, title, num) VALUES (?,?,?,?,?,?,?)", [s.guildId, s.jdrId, s.id, s.groupId, s.startTs, String(s.title).slice(0, 100), s.num ?? null]);
    if (!r.affectedRows) continue;
    const sent = await require("./notifyMj").send(client, jdr.id, await sessionMj(jdr, s.id), {
      content: `📝 La session ${await label(jdr, { ...s })} est terminée. Qui écrit le résumé ?`,
      components: [new Row().addComponents(button("write", r.insertId, "Écrire le résumé"), button("ask", r.insertId, "Demander à un joueur", S.Secondary))]
    });
    // MP refusé : on libère la demande pour réessayer à la minute suivante
    if (!sent) await sql("DELETE FROM jdr_journal WHERE id = ?", [r.insertId]);
  }
}

async function publish(guild, jdr, id) {
  const e = await entry(id);
  const cfg = await config(jdr.id);
  const target = cfg.channelId || (await getProfile(jdr.id))?.forumThreadId;
  const channel = target && await guild.client.channels.fetch(target).catch(() => null);
  if (!channel) throw new Error("Aucun salon : choisis-en un dans Journal, ou définis le forum des JDR");
  const embed = new EmbedBuilder().setTitle(`📖 ${sessionName(e) || "Résumé"}`.slice(0, 256)).setColor(0xc9a227)
    .setDescription(`${await label(jdr, e)}\n\n${e.summary}`.slice(0, 4096));
  if (e.authorId) embed.addFields({ name: "✍️ Écrit par", value: `<@${e.authorId}>` });
  const payload = { embeds: [embed], allowedMentions: { parse: [] } };
  const old = e.messageId && e.channelId === channel.id ? await channel.messages.fetch(e.messageId).catch(() => null) : null;
  const message = old ? await old.edit(payload) : await channel.send(payload);
  await sql("UPDATE jdr_journal SET status = 'published', channelId = ?, messageId = ? WHERE id = ?", [channel.id, message.id, id]);
}

// titre seulement : le texte du résumé reste dans son salon
const log = (guild, jdr, e, title, userId, web = false) => record(guild, "journal", { title, text: `**${jdr.name}**${e ? ` : ${sessionName(e) || "Résumé"}` : ""}`, userId, web });

async function save(id, { title, summary, note, authorId }) {
  await sql("UPDATE jdr_journal SET title = ?, summary = ?, note = COALESCE(?, note), authorId = COALESCE(?, authorId) WHERE id = ?",
    [String(title || "").slice(0, 100), String(summary || "").slice(0, 3500), note ?? null, authorId ?? null, id]);
}
const setNum = (id, num) => sql("UPDATE jdr_journal SET num = ? WHERE id = ?", [num, id]);
const setGroup = (id, groupId) => sql("UPDATE jdr_journal SET groupId = ? WHERE id = ?", [groupId, id]);
// résumé écrit depuis le panel ; si une session porte ce numéro il lui est rattaché : bonne date, et le bot ne le redemande pas
async function create(guildId, jdrId, groupId = null, num = null) {
  const session = num === null ? null : await findByNumber(jdrId, groupId, num);
  if (session) {
    const [old] = await sql("SELECT id, status FROM jdr_journal WHERE sessionId = ?", [session.id]);
    if (old && ["asked", "ignored"].includes(old.status)) { // demandé par le bot mais pas encore écrit, ou supprimé
      await sql("UPDATE jdr_journal SET status = 'pending', groupId = ? WHERE id = ?", [groupId, old.id]);
      return old.id;
    }
    return (await sql("INSERT INTO jdr_journal (guildId, jdrId, sessionId, startTs, status) VALUES (?,?,?,?, 'pending')",
      [guildId, jdrId, old ? null : session.id, session.startTs])).insertId;
  }
  return (await sql("INSERT INTO jdr_journal (guildId, jdrId, startTs, status) VALUES (?,?,?, 'pending')", [guildId, jdrId, Date.now()])).insertId;
}
async function remove(guild, e) {
  const channel = e.channelId && await guild.client.channels.fetch(e.channelId).catch(() => null);
  const message = channel && await channel.messages.fetch(e.messageId).catch(() => null);
  if (message) await message.delete().catch(() => {});
  // la ligne reste, pour ne pas redemander un résumé de cette session
  await sql("UPDATE jdr_journal SET status = 'ignored', messageId = NULL WHERE id = ?", [e.id]);
}

// dernier résumé publié, ajouté au rappel 24 h si le MJ l'a activé
async function addRecap(embed, session) {
  if (!(await config(session.jdrId)).reminder) return;
  const [e] = await sql("SELECT summary, num FROM jdr_journal WHERE jdrId = ? AND status = 'published' AND (groupId IS NULL OR groupId = ?) ORDER BY startTs DESC, id DESC LIMIT 1", [session.jdrId, session.groupId ?? null]);
  if (e) embed.addFields({ name: `📖 La dernière fois${e.num != null ? ` (session ${e.num})` : ""}`, value: cut(e.summary, 1000) });
}

async function handle(interaction) {
  const [, action, id] = interaction.customId.split(":");
  const reply = content => interaction.deferred ? interaction.editReply(content) : interaction.reply({ content, ephemeral: true });
  try {
    const e = await entry(Number(id));
    const jdr = e && await getJdr(e.guildId, e.jdrId);
    const guild = e && interaction.client.guilds.cache.get(e.guildId);
    if (!jdr || !guild || e.status === "ignored") return reply("❌ Résumé introuvable");
    // boutons reçus en MP : la personne doit être encore sur le serveur
    if (!(await guild.members.fetch(interaction.user.id).catch(() => null))) return reply("⛔ Tu n’es plus sur ce serveur");
    const isMj = (await mjIds(jdr)).includes(interaction.user.id);
    const isAuthor = e.authorId === interaction.user.id && e.status !== "published";
    if (!isMj && !(isAuthor && ["write", "send"].includes(action))) return reply("⛔ Action réservée au MJ");

    if (action === "write") {
      const field = (key, name, value, max, style, required) => new Row().addComponents(new TextInputBuilder().setCustomId(key).setLabel(name)
        .setStyle(style).setMaxLength(max).setRequired(required).setValue((value || "").slice(0, max)));
      const rows = [field("title", "Titre", e.title, 100, TextInputStyle.Short, true), field("summary", "Ce qui s’est passé", e.summary, 3500, TextInputStyle.Paragraph, true)];
      if (isMj) rows.push(field("note", "Note privée MJ (facultatif)", e.note, 1000, TextInputStyle.Paragraph, false));
      return interaction.showModal(new ModalBuilder().setCustomId(`journal:send:${e.id}`).setTitle("Résumé de session").addComponents(rows));
    }
    await interaction.deferReply({ ephemeral: true });
    if (action === "ask") {
      const groups = await listGroups(jdr.id);
      const ids = e.groupId ? groups.find(g => g.id === e.groupId)?.members || []
        : (await sql("SELECT userId FROM jdr_players WHERE jdrId = ?", [jdr.id])).map(p => p.userId);
      const options = (await Promise.all(ids.slice(0, 25).map(async u => {
        const m = await guild.members.fetch(u).catch(() => null);
        return m && { label: m.displayName.slice(0, 100), value: u };
      }))).filter(Boolean);
      if (!options.length) return reply("❌ Aucun joueur à désigner");
      return interaction.editReply({ content: "Quel joueur écrit le résumé ?", components: [new Row().addComponents(
        new StringSelectMenuBuilder().setCustomId(`journal:pick:${e.id}`).addOptions(options))] });
    }
    if (action === "pick") {
      const userId = interaction.values[0];
      await sql("UPDATE jdr_journal SET authorId = ? WHERE id = ?", [userId, e.id]);
      // demande publiée dans le salon d’annonces du JDR : aucun MP nécessaire pour le joueur
      const channel = await require("./sessionUtils").resolveAnnounceChannel(guild, jdr);
      const sent = channel && await channel.send({ content: `📝 <@${userId}>, ton MJ t’a désigné pour résumer la session ${await label(jdr, e)}`,
        components: [new Row().addComponents(button("write", e.id, "Écrire le résumé"))], allowedMentions: { users: [userId] } })
        .then(() => true, err => { console.log("[JOURNAL]", err.message); return false; });
      return reply(sent ? `✅ Demande publiée dans <#${channel.id}> pour <@${userId}>` : "❌ Salon d’annonces introuvable ou inaccessible au bot");
    }
    if (action === "send") {
      const f = k => interaction.fields.getTextInputValue(k);
      await save(e.id, { title: f("title"), summary: f("summary"), note: isMj ? f("note") : null, authorId: isMj ? null : interaction.user.id });
      if (isMj) { await publish(guild, jdr, e.id); log(guild, jdr, await entry(e.id), "Résumé publié", interaction.user.id); return reply("✅ Résumé publié"); }
      await sql("UPDATE jdr_journal SET status = 'pending' WHERE id = ?", [e.id]);
      await require("./notifyMj").send(interaction.client, jdr.id, await sessionMj(jdr, e.sessionId), {
        content: `📖 Résumé à valider pour ${await label(jdr, e)}, par <@${e.authorId}>\n\n**${f("title")}**\n${cut(f("summary"), 1700)}`.slice(0, 2000),
        components: [new Row().addComponents(button("publish", e.id, "Publier", S.Success), button("write", e.id, "Modifier", S.Secondary))]
      });
      return reply("✅ Envoyé au MJ pour validation");
    }
    if (!e.summary) return reply("❌ Résumé vide");
    await publish(guild, jdr, e.id);
    log(guild, jdr, e, "Résumé publié", interaction.user.id);
    return reply("✅ Résumé publié");
  } catch (err) {
    console.log("[JOURNAL]", err.message);
    return reply(`❌ ${err.message}`).catch(() => {});
  }
}

module.exports = { log, setNum, setGroup, targets, setTargets, checkEnded, publish, save, create, remove, entry, entries, config, setConfig, addRecap, handle };
