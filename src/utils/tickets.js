// Tickets : un menu de sujets dans un salon, puis un salon privé par ticket avec un fil réservé à l'équipe.
// À la fermeture, la conversation est archivée dans le panel web, puis le salon est supprimé.
// Réglages dans Admin › Tickets, archives dans le menu Tickets (rôles choisis dans les réglages, et admins).
const crypto = require("crypto");
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle: T, StringSelectMenuBuilder, UserSelectMenuBuilder,
  PermissionFlagsBits: P, ChannelType, ApplicationFlagsBitField, Routes, parseEmoji, escapeMarkdown } = require("discord.js");
const repo = require("../database/ticketRepository");
const { channelProblem } = require("./rss");
const { record } = require("./logs");
const CFG = require("../web/config");

const COLOR = 0x5865f2;
const MAX_SUBJECTS = 25;           // limite d'un menu Discord
const MAX_MESSAGES = 5000;         // messages archivés par salon ou fil : les plus récents
const MAX_UPLOAD = 9.5 * 1048576;  // fichiers recopiés par message
const PAUSE_MS = 60 * 1000;        // entre deux tickets d'une même personne
const DEFAULTS = {
  title: "🎫 Contacter l’équipe", text: "Choisis un sujet dans le menu pour ouvrir un ticket. Seule l’équipe pourra lire ta demande.", color: "#5865f2", placeholder: "Choisis un sujet…",
  welcome: "Merci pour ton message ! Un membre de l’équipe va te répondre ici. Tu peux ajouter des précisions ou des captures.",
  channelId: "", categoryId: "", managers: [], mention: "", logChannelId: "", max: 1, keep: 12, subjects: []
};
const KEEP = [3, 6, 12, 24, 0]; // mois ; 0 : jamais effacées

const EMOJI = /^(?:<a?:\w{2,32}:\d{17,20}>|(?:\p{RI}{2}|[\d#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?)*))$/u;
const str = (v, max) => String(v ?? "").trim().slice(0, max);
const isText = (guild, id) => [0, 5].includes(guild.channels.cache.get(id)?.type);
const isRole = (guild, id) => id !== guild.id && guild.roles.cache.has(id);

// ne garde que ce qui est attendu ; les salons et rôles supprimés depuis sont retirés
function clean(guild, raw) {
  const d = { ...DEFAULTS, ...(raw || {}) };
  const role = (id) => (isRole(guild, String(id)) ? String(id) : "");
  return {
    title: str(d.title, 200), text: str(d.text, 3000), color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : DEFAULTS.color, placeholder: str(d.placeholder, 100), welcome: str(d.welcome, 1500),
    channelId: isText(guild, String(d.channelId)) ? String(d.channelId) : "", categoryId: guild.channels.cache.get(String(d.categoryId))?.type === ChannelType.GuildCategory ? String(d.categoryId) : "",
    logChannelId: isText(guild, String(d.logChannelId)) ? String(d.logChannelId) : "",
    managers: [...new Set((Array.isArray(d.managers) ? d.managers : []).map(role).filter(Boolean))].slice(0, 20), mention: role(d.mention),
    max: Math.min(5, Math.max(1, Math.trunc(Number(d.max)) || 1)), keep: KEEP.includes(Number(d.keep)) ? Number(d.keep) : DEFAULTS.keep,
    subjects: (Array.isArray(d.subjects) ? d.subjects : []).slice(0, MAX_SUBJECTS).map(s => ({
      id: /^[0-9a-f]{8}$/.test(s?.id) ? s.id : crypto.randomBytes(4).toString("hex"), emoji: str(s?.emoji, 64), label: str(s?.label, 80), description: str(s?.description, 100), mention: role(s?.mention)
    }))
  };
}
const config = async (guild) => { const c = await repo.getConfig(guild.id); return { ...c, data: clean(guild, c.data) }; };

const isManager = (member, cfg) => member.permissions.has(P.Administrator) || cfg.managers.some(id => member.roles.cache.has(id));
async function canRead(guild, member) { return isManager(member, (await config(guild)).data); }

// ---------- vérifications ----------
const NEEDS = [[P.ViewChannel, "Voir les salons"], [P.ManageChannels, "Gérer les salons"], [P.ManageRoles, "Gérer les rôles"], [P.SendMessages, "Envoyer des messages"], [P.EmbedLinks, "Intégrer des liens"], [P.AttachFiles, "Joindre des fichiers"],
  [P.ReadMessageHistory, "Voir les anciens messages"], [P.CreatePublicThreads, "Créer des fils publics"], [P.CreatePrivateThreads, "Créer des fils privés"], [P.SendMessagesInThreads, "Envoyer des messages dans les fils"], [P.ManageThreads, "Gérer les fils"]];
function missing(guild, cfg) {
  const me = guild.members.me, category = guild.channels.cache.get(cfg.categoryId);
  const perms = category ? category.permissionsFor(me) : me.permissions;
  return NEEDS.filter(([p]) => !perms.has(p)).map(([, n]) => n);
}

// Discord ne montre au bot le texte des messages que si « Message Content Intent » est activé dans son portail
let readable = 0;
async function canReadMessages(client) {
  if (Date.now() - readable < 10 * 60 * 1000) return true;
  const { flags } = await client.rest.get(Routes.currentApplication());
  const ok = new ApplicationFlagsBitField(flags || 0).any(["GatewayMessageContent", "GatewayMessageContentLimited"]);
  if (ok) readable = Date.now();
  return ok;
}
const INTENT = "Le bot n’a pas le droit de lire les messages : active « Message Content Intent » dans le portail Discord (Bot › Privileged Gateway Intents)";

async function problem(guild, cfg) {
  if (!cfg.title && !cfg.text) return "Écris un titre ou un texte pour le message";
  if (!cfg.channelId) return "Choisis le salon du message";
  if (!cfg.managers.length) return "Choisis au moins un rôle qui gère les tickets";
  if (!cfg.subjects.length) return "Ajoute au moins un sujet";
  if (cfg.subjects.some(s => !s.label)) return "Chaque sujet demande un nom";
  const bad = cfg.subjects.find(s => s.emoji && !EMOJI.test(s.emoji));
  if (bad) return `Émoji invalide pour le sujet « ${bad.label} » : un seul émoji, ou laisse vide`;
  const wrong = missing(guild, cfg);
  if (wrong.length) return `Il manque au bot : ${wrong.join(", ")}`;
  for (const id of [cfg.channelId, cfg.logChannelId]) { const p = id && channelProblem(guild, id); if (p) return p; }
  return (await canReadMessages(guild.client)) ? null : INTENT;
}

// ---------- message avec le menu des sujets ----------
function panel(cfg) {
  const embed = new EmbedBuilder().setColor(parseInt(cfg.color.slice(1), 16));
  if (cfg.title) embed.setTitle(cfg.title);
  if (cfg.text) embed.setDescription(cfg.text);
  const menu = new StringSelectMenuBuilder().setCustomId("ticket:open").setPlaceholder(cfg.placeholder || DEFAULTS.placeholder)
    .addOptions(cfg.subjects.map(s => ({ label: s.label, value: s.id, ...(s.description ? { description: s.description } : {}), ...(s.emoji ? { emoji: parseEmoji(s.emoji) } : {}) })));
  return { embeds: [embed], components: [new Row().addComponents(menu)] };
}
const gone = (e) => { if (![10003, 10008].includes(e.code)) throw e; return null; };
const published = async (guild, c) => c.messageId ? guild.channels.fetch(c.channelId).then(ch => ch.messages.fetch(c.messageId)).catch(gone) : null;

// enregistre ; publish : publie aussi le message. Un message déjà en ligne est toujours mis à jour
async function save(guild, raw, publish) {
  const before = await config(guild), cfg = clean(guild, raw);
  if (publish || before.messageId) {
    const p = await problem(guild, cfg);
    if (p) return { error: p };
  }
  await repo.saveConfig(guild.id, cfg);
  if (!publish && !before.messageId) return { message: "✅ Réglages enregistrés" };
  const old = await published(guild, before);
  if (old && before.channelId === cfg.channelId) { await old.edit(panel(cfg)); return { message: "✅ Réglages enregistrés, message mis à jour sur Discord" }; }
  const sent = await guild.channels.cache.get(cfg.channelId).send(panel(cfg));
  await repo.setPublished(guild.id, cfg.channelId, sent.id);
  if (old) await old.delete().catch(e => console.log("[TICKET] ancien message :", e.message));
  return { message: "✅ Message publié : les membres peuvent ouvrir un ticket" };
}
async function unpublish(guild) {
  const old = await published(guild, await config(guild));
  if (old) await old.delete();
  await repo.setPublished(guild.id, null, null);
  return { message: "✅ Message retiré : plus de nouveau ticket. Ceux qui sont ouverts restent" };
}

// ---------- tickets ouverts ----------
// un salon supprimé à la main dans Discord ferme son ticket, sans conversation
async function openTickets(guild, userId) {
  const out = [];
  for (const t of await repo.active(guild.id, userId)) {
    if (guild.channels.cache.has(t.channelId) || Date.now() - Number(t.createdAt) < PAUSE_MS) out.push(t);
    else await repo.close(t.id, { reason: "Salon supprimé dans Discord : conversation non archivée" }, null);
  }
  return out;
}

const busy = new Set(); // une ouverture à la fois par personne
async function refusal(guild, member, cfg) {
  const mine = await openTickets(guild, member.id);
  if (mine.length >= cfg.max) return `Tu as déjà ${mine.length > 1 ? `${mine.length} tickets ouverts` : "un ticket ouvert"} : ${mine.filter(t => t.channelId).map(t => `<#${t.channelId}>`).join(", ")}`;
  if (Date.now() - await repo.lastOpened(guild.id, member.id) < PAUSE_MS) return "Tu viens d’ouvrir un ticket : patiente une minute avant d’en ouvrir un autre";
  return null;
}

const input = (id, label, style, max, required, placeholder) => new Row().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(required).setPlaceholder(placeholder));
const button = (id, label, style) => new Btn().setCustomId(`ticket:${id}`).setLabel(label).setStyle(style);
const SHOWN = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true };

async function open(guild, member, cfg, subject, title, request) {
  const t = await repo.create({ guildId: guild.id, userId: member.id, userName: member.displayName, subject: subject.label, title, request });
  let channel;
  try {
    const slug = member.displayName.normalize("NFD").replace(/[^\w-]+/g, "").toLowerCase().slice(0, 40);
    const allow = Object.keys(SHOWN), team = [...allow, "ManageThreads", "SendMessagesInThreads"];
    channel = await guild.channels.create({
      name: `ticket-${String(t.num).padStart(4, "0")}${slug ? `-${slug}` : ""}`, type: ChannelType.GuildText, parent: cfg.categoryId || null, topic: `Ticket #${t.num} · ${subject.label}`.slice(0, 1024), reason: `Ticket #${t.num}`,
      permissionOverwrites: [ // le fil de l'équipe est vu par ceux qui gèrent les fils : personne d'autre ici
        { id: guild.id, deny: ["ViewChannel", "ManageThreads", "CreatePublicThreads", "CreatePrivateThreads"] },
        { id: member.id, allow },
        ...cfg.managers.map(id => ({ id, allow: team })),
        { id: guild.members.me.id, allow: [...team, "ManageChannels", "CreatePrivateThreads"] }
      ]
    });
    await repo.setPlaces(t.id, channel.id, null);
    const role = guild.roles.cache.get(subject.mention || cfg.mention);
    const embed = new EmbedBuilder().setColor(COLOR).setTitle(`🎫 Ticket #${t.num} · ${subject.label}`.slice(0, 256)).setTimestamp()
      .addFields({ name: title.slice(0, 256), value: request });
    if (cfg.welcome) embed.setDescription(cfg.welcome);
    await channel.send({
      content: `<@${member.id}>${role ? ` <@&${role.id}>` : ""}`, embeds: [embed], allowedMentions: { users: [member.id], roles: role ? [role.id] : [] },
      components: [new Row().addComponents(button("claim", "🙋 Prendre en charge", S.Primary), button("staff", "🧵 Fil de l’équipe", S.Secondary), button("add", "👤 Ajouter ou retirer", S.Secondary), button("close", "🔒 Fermer", S.Danger))]
    });
  } catch (e) {
    if (channel) await channel.delete().catch(() => {});
    await repo.remove(t.id);
    throw e;
  }
  // sans ce fil, le ticket reste utilisable
  try { await staffThread(guild, channel, t); } catch (e) { console.log("[TICKET] fil de l’équipe :", e.message); }
  record(guild, "tickets", { title: "Ticket ouvert", text: `**#${t.num} · ${subject.label}**\n${escapeMarkdown(title)}\n<#${channel.id}>`, userId: member.id, web: false });
  return channel;
}

async function staffThread(guild, channel, t) {
  let thread = t.threadId ? await channel.threads.fetch(t.threadId).catch(gone) : null;
  if (!thread) {
    thread = await channel.threads.create({ name: `🔒 Équipe · ticket #${t.num}`, type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 10080, reason: `Ticket #${t.num}` });
    await repo.setPlaces(t.id, channel.id, thread.id);
    await thread.send({ content: "🔒 Fil réservé à l’équipe : la personne qui a ouvert le ticket ne le voit pas.\n⚠️ Ne la mentionne pas ici avec un @ : Discord l’ajouterait au fil.", allowedMentions: { parse: [] } });
  } else if (thread.archived) await thread.setArchived(false);
  return thread;
}

// ---------- archivage ----------
const embedText = (e) => [e.title, e.description, ...(e.fields || []).map(f => `${f.name}\n${f.value}`)].filter(Boolean).join("\n\n");
async function readAll(channel) {
  const all = [];
  for (let before; all.length < MAX_MESSAGES;) {
    const page = await channel.messages.fetch({ limit: 100, before, cache: false });
    all.push(...page.values());
    if (page.size < 100) break;
    before = page.lastKey();
  }
  return all.slice(0, MAX_MESSAGES).reverse();
}

// recopie les fichiers dans le salon d'archives : ceux du ticket disparaissent avec lui. Renvoie les identifiants gardés
async function keepFiles(target, t, m) {
  const kept = new Set();
  let batch = [], size = 0;
  const flush = async () => {
    if (!batch.length) return;
    try {
      const files = await Promise.all(batch.map(async a => {
        const res = await fetch(a.url, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`fichier : ${res.status}`);
        return { attachment: Buffer.from(await res.arrayBuffer()), name: a.name };
      }));
      await target.send({ content: `📎 Ticket #${t.num} · ${escapeMarkdown(m.member?.displayName || m.author.displayName)}`, files, allowedMentions: { parse: [] } });
      batch.forEach(a => kept.add(a.id));
    } catch (e) { console.log("[TICKET] fichier non recopié :", e.message); }
    batch = []; size = 0;
  };
  for (const a of m.attachments.values()) {
    if (a.size > MAX_UPLOAD) continue;
    if (size + a.size > MAX_UPLOAD || batch.length === 10) await flush();
    batch.push(a); size += a.size;
  }
  await flush();
  return kept;
}

async function transcript(channel, t, target) {
  const out = [];
  for (const m of await readAll(channel)) {
    if (m.system) continue;
    const kept = target && m.attachments.size ? await keepFiles(target, t, m) : new Set();
    const text = [m.cleanContent, ...m.embeds.filter(e => m.author.bot || !e.url).map(embedText)].filter(Boolean).join("\n\n");
    const files = [...[...m.attachments.values()].map(a => ({ n: a.name.slice(0, 200), k: kept.has(a.id) ? 1 : 0 })), ...m.stickers.map(s => ({ n: `Autocollant : ${s.name}` }))];
    if (text || files.length) out.push({ a: m.member?.displayName || m.author.displayName, u: m.author.id, b: m.author.bot ? 1 : 0, t: m.createdTimestamp, c: text, f: files });
  }
  return out;
}

const log = (guild, t, title, userId, more = "") => record(guild, "tickets", { title, text: `**#${t.num} · ${t.subject}**\n<#${t.channelId}>${more}`, userId, web: false });

// renvoie un texte d'erreur, ou null si le ticket est fermé
async function close(guild, t, member, reason) {
  const cfg = (await config(guild)).data;
  if (!await canReadMessages(guild.client)) return `${INTENT}. Le ticket reste ouvert pour ne pas perdre la conversation`;
  if (!await repo.startClosing(t.id)) return "Ce ticket est déjà en cours de fermeture";
  const target = cfg.logChannelId && !channelProblem(guild, cfg.logChannelId) ? guild.channels.cache.get(cfg.logChannelId) : null;
  let log;
  try {
    const channel = await guild.channels.fetch(t.channelId);
    const thread = t.threadId ? await channel.threads.fetch(t.threadId).catch(gone) : null;
    log = { main: await transcript(channel, t, target), staff: thread ? await transcript(thread, t, target) : [], salon: target?.name || "" };
    await repo.close(t.id, { by: member.id, name: member.displayName, reason }, log);
  } catch (e) {
    await repo.reopen(t.id);
    console.log("[TICKET] archivage impossible :", e);
    return "Archivage impossible pour l’instant : le ticket reste ouvert, rien n’est perdu. Réessaie dans un moment";
  }
  const url = `${CFG.BASE_URL}/#/${guild.id}/tickets/archives`;
  if (target) {
    const embed = new EmbedBuilder().setColor(0x99aab5).setTitle(`🔒 Ticket #${t.num} fermé · ${t.subject}`.slice(0, 256)).setDescription(`**${escapeMarkdown(t.title)}**\n[Lire la conversation dans le panel](${url})`).setTimestamp()
      .addFields({ name: "Ouvert par", value: `<@${t.userId}>`, inline: true }, { name: "Fermé par", value: `<@${member.id}>`, inline: true });
    if (reason) embed.addFields({ name: "Raison", value: reason });
    await target.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(e => console.log("[TICKET]", e.message));
  }
  record(guild, "tickets", { title: "Ticket fermé", text: `**#${t.num} · ${t.subject}**\n${escapeMarkdown(t.title)}\nOuvert par <@${t.userId}>${reason ? `\nRaison : ${reason}` : ""}`, userId: member.id, web: false });
  if (t.userId !== member.id) {
    const user = await guild.client.users.fetch(t.userId).catch(() => null);
    await user?.send({ content: `🔒 Ton ticket #${t.num} « ${escapeMarkdown(t.title)} » sur **${escapeMarkdown(guild.name)}** est fermé.${reason ? `\nRaison : ${reason}` : ""}`, allowedMentions: { parse: [] } }).catch(() => {}); // messages privés fermés
  }
  try { await guild.channels.cache.get(t.channelId)?.delete(`Ticket #${t.num} fermé`); }
  catch (e) { console.log("[TICKET]", e.message); return "Conversation archivée, mais le bot n’a pas pu supprimer ce salon : supprime-le à la main"; }
  return null;
}

// ---------- clics, choix et formulaires : « ticket:action » ----------
async function handle(interaction) {
  const { guild, member } = interaction, [, action, arg] = interaction.customId.split(":");
  const say = (content) => (interaction.deferred || interaction.replied ? interaction.editReply({ content, components: [] }) : interaction.reply({ content, ephemeral: true }));
  try {
    const { data: cfg, messageId } = await config(guild);
    if (action === "open") {
      const subject = cfg.subjects.find(s => s.id === interaction.values[0]);
      const no = messageId !== interaction.message.id || !subject ? "Ce sujet n’est plus disponible" : await refusal(guild, member, cfg);
      if (no) await say(`❌ ${no}`);
      else await interaction.showModal(new ModalBuilder().setCustomId(`ticket:new:${subject.id}`).setTitle(subject.label.slice(0, 45))
        .addComponents(input("title", "En quelques mots", T.Short, 100, true, "Le titre de ta demande"), input("request", "Ta demande", T.Paragraph, 1000, true, "Explique ce qui se passe ou ce dont tu as besoin")));
      // remet le menu à zéro : sinon Discord ne permet pas de choisir deux fois de suite le même sujet
      return void await interaction.message.edit({ components: interaction.message.components }).catch(() => {});
    }
    if (action === "new") {
      await interaction.deferReply({ ephemeral: true });
      const subject = cfg.subjects.find(s => s.id === arg), key = `${guild.id}:${member.id}`;
      const title = str(interaction.fields.getTextInputValue("title"), 100), request = str(interaction.fields.getTextInputValue("request"), 1000);
      if (!subject || !messageId) return await say("❌ Ce sujet n’est plus disponible");
      if (!title || !request) return await say("❌ Écris un titre et une demande");
      if (busy.has(key)) return await say("❌ Ton ticket est déjà en cours de création");
      busy.add(key);
      try {
        const no = await refusal(guild, member, cfg);
        if (no) return await say(`❌ ${no}`);
        const channel = await open(guild, member, cfg, subject, title, request);
        return await say(`✅ Ton ticket est ouvert : <#${channel.id}>`);
      } catch (e) {
        console.log("[TICKET] ouverture impossible :", e);
        return await say("❌ Le ticket n’a pas pu être créé. Préviens un membre de l’équipe");
      } finally { busy.delete(key); }
    }

    const t = await repo.byChannel(guild.id, interaction.channelId);
    if (!t) return await say("❌ Ce ticket est déjà fermé");
    const manager = isManager(member, cfg);
    if (!manager && !(["close", "closeok"].includes(action) && member.id === t.userId)) return await say("⛔ Réservé à l’équipe qui gère les tickets");

    if (action === "close") return await interaction.showModal(new ModalBuilder().setCustomId("ticket:closeok").setTitle(`Fermer le ticket #${t.num}`)
      .addComponents(input("reason", "Raison (facultatif)", T.Paragraph, 500, false, manager ? "Envoyée en message privé à la personne" : "Par exemple : problème réglé")));
    if (action === "closeok") {
      await interaction.deferReply({ ephemeral: true });
      const error = await close(guild, t, member, str(interaction.fields.getTextInputValue("reason"), 500));
      return void await say(error ? `❌ ${error}` : "✅ Ticket fermé").catch(() => {}); // le salon n'existe plus
    }
    if (action === "claim") {
      const mine = t.claimedBy === member.id;
      await repo.setClaim(t.id, mine ? null : { id: member.id, name: member.displayName });
      log(guild, t, mine ? "Ticket : prise en charge arrêtée" : "Ticket pris en charge", member.id);
      const embed = EmbedBuilder.from(interaction.message.embeds[0]), fields = (embed.data.fields || []).filter(f => f.name !== "🙋 Pris en charge par");
      embed.setFields(mine ? fields : [...fields, { name: "🙋 Pris en charge par", value: `<@${member.id}>` }]);
      await interaction.update({ embeds: [embed] });
      await interaction.channel.send({ content: mine ? `↩️ <@${member.id}> ne s’occupe plus de ce ticket.` : `🙋 <@${member.id}> s’occupe de ce ticket.`, allowedMentions: { parse: [] } });
      if (!mine) await staffThread(guild, interaction.channel, t).then(th => th.members.add(member.id)).catch(e => console.log("[TICKET] fil de l’équipe :", e.message));
      return;
    }
    if (action === "staff") {
      await interaction.deferReply({ ephemeral: true });
      const thread = await staffThread(guild, interaction.channel, t);
      await thread.members.add(member.id);
      return await say(`🧵 Fil de l’équipe : <#${thread.id}>`);
    }
    if (action === "add") return await interaction.reply({ content: "Choisis un membre : il pourra lire et écrire dans ce ticket. S’il y a déjà été ajouté, il en sera retiré.", ephemeral: true,
      components: [new Row().addComponents(new UserSelectMenuBuilder().setCustomId("ticket:adduser").setPlaceholder("Choisir un membre…"))] });
    if (action === "adduser") {
      await interaction.deferUpdate();
      const id = interaction.values[0], target = await guild.members.fetch(id).catch(() => null);
      if (!target || target.user.bot || id === t.userId) return await say("❌ Choisis un autre membre du serveur");
      const over = interaction.channel.permissionOverwrites, out = over.cache.has(id);
      if (out) await over.delete(id); else await over.create(id, SHOWN);
      log(guild, t, out ? "Membre retiré d’un ticket" : "Membre ajouté à un ticket", member.id, `\n${out ? "➖" : "➕"} <@${id}>`);
      await interaction.channel.send({ content: out ? `➖ <@${id}> a été retiré du ticket.` : `➕ <@${id}> a été ajouté au ticket.`, allowedMentions: { users: out ? [] : [id] } });
      return await say(out ? "✅ Membre retiré" : "✅ Membre ajouté");
    }
  } catch (e) {
    console.log("[TICKET]", e);
    await say("❌ Action impossible : vérifie les permissions du bot").catch(() => {});
  }
}

// efface les archives plus vieilles que la durée choisie
async function purgeArchives() {
  for (const { guildId, data } of await repo.allConfigs()) {
    const keep = KEEP.includes(Number(data.keep)) ? Number(data.keep) : DEFAULTS.keep;
    if (keep) { const d = new Date(); d.setMonth(d.getMonth() - keep); await repo.purge(guildId, d.getTime()); }
  }
}

module.exports = { KEEP, MAX_SUBJECTS, NEEDS, config, canRead, isManager, missing, canReadMessages, problem, save, unpublish, openTickets, handle, purgeArchives };
