// Hub vocal : rejoindre le salon « hub » crée un vocal à son nom, avec un panneau de gestion dans sa discussion.
// Le vocal est supprimé quand plus personne n'y est. Réglages dans Admin › Vocaux du panel web.
const { ActionRowBuilder: Row, ButtonBuilder: Btn, ButtonStyle: S, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, UserSelectMenuBuilder, PermissionFlagsBits: P, ChannelType, escapeMarkdown } = require("discord.js");
const repo = require("../database/voiceRepository");
const { record } = require("./logs");

const MAX_HUBS = 5, MAX_NAMES = 25;      // 25 : limite d'un menu Discord
const COOLDOWN_MS = 10 * 1000;           // entre deux créations par la même personne
const RENAME = { max: 2, ms: 10 * 60e3 }; // limite de Discord : au-delà, il fait attendre le bot
const EMPTY_MS = 1500, YOUNG_MS = 60 * 1000, SWEEP_MS = 5 * 60e3;
const DEFAULT_NAME = "🔊 Vocal de {pseudo}";
const NEEDS = [[P.ViewChannel, "Voir les salons"], [P.Connect, "Se connecter"], [P.ManageChannels, "Gérer les salons"], [P.ManageRoles, "Gérer les rôles"], [P.MoveMembers, "Déplacer des membres"], [P.MuteMembers, "Rendre des membres muets"],
  [P.SendMessages, "Envoyer des messages"], [P.EmbedLinks, "Intégrer des liens"], [P.ReadMessageHistory, "Voir les anciens messages"]];
const SEE = P.ViewChannel | P.Connect;
const OWNER = SEE | P.Speak | P.Stream | P.SendMessages | P.ReadMessageHistory;
const BOT = SEE | P.ManageChannels | P.MoveMembers | P.MuteMembers | P.SendMessages | P.EmbedLinks | P.ReadMessageHistory;
const GONE = [10003, 10008];

const configs = new Map(), rooms = new Map(), muted = new Map(); // muted : « serveur:membre » -> vocal où son micro a été coupé
const last = new Map(), renames = new Map(), creating = new Set(), queues = new Map();
let loaded = null;
const load = () => loaded || (loaded = (async () => {
  for (const [id, data] of await repo.configs()) configs.set(id, data);
  for (const r of await repo.rooms()) rooms.set(r.id, r);
  for (const m of await repo.mutes()) muted.set(`${m.guildId}:${m.userId}`, m.channelId);
})().catch(e => { loaded = null; throw e; }));

const config = async (guildId) => { await load(); return configs.get(guildId) || { hubs: [] }; };
const isRoom = (id) => rooms.has(id);
const openRooms = (guildId) => [...rooms.values()].filter(r => r.guildId === guildId).length;

function missing(guild, hub) {
  const me = guild.members.me, places = [guild.channels.cache.get(hub?.channelId), guild.channels.cache.get(hub?.categoryId)].filter(Boolean);
  return NEEDS.filter(([p]) => !me.permissions.has(p) || places.some(c => !c.permissionsFor(me).has(p))).map(([, n]) => n);
}

// une modification à la fois par vocal : deux clics simultanés ne s'écrasent pas
function queue(id, fn) {
  const run = (queues.get(id) || Promise.resolve()).then(fn, fn), end = run.catch(() => {}).then(() => { if (queues.get(id) === end) queues.delete(id); });
  queues.set(id, end);
  return run;
}

const inside = (guild, channelId) => [...guild.voiceStates.cache.values()].filter(v => v.channelId === channelId).map(v => v.id);
const isBot = (guild, id) => !!(guild.members.cache.get(id)?.user || guild.client.users.cache.get(id))?.bot;
const people = (guild, channelId) => inside(guild, channelId).filter(id => !isBot(guild, id));

// ---------- permissions : toujours recalculées depuis l'état du vocal ----------
function overwrites(guild, r) {
  const map = new Map();
  for (const o of r.base) if (o.type === 1 || guild.roles.cache.has(o.id)) map.set(o.id, { id: o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) });
  const at = (id, type) => { if (!map.has(id)) map.set(id, { id, type, allow: 0n, deny: 0n }); return map.get(id); };
  const give = (id, bits, type = 1) => { const o = at(id, type); o.allow |= bits; o.deny &= ~bits; };
  const refuse = (id, bits, type = 1) => { const o = at(id, type); o.deny |= bits; o.allow &= ~bits; };
  // fermé ou masqué : une autorisation donnée à un rôle passerait avant le refus de @everyone, elle est donc retirée
  const shut = (r.locked ? P.Connect : 0n) | (r.hidden ? P.ViewChannel : 0n);
  if (shut) { for (const o of map.values()) o.allow &= ~shut; refuse(guild.id, shut, 0); }
  for (const id of r.allow) give(id, SEE);
  for (const id of r.mute) refuse(id, P.Speak);
  for (const id of r.block) refuse(id, SEE | P.SendMessages);
  give(r.owner, OWNER);
  give(guild.client.user.id, BOT);
  return [...map.values()];
}

// ---------- panneau ----------
const button = (action, label, style = S.Secondary) => new Btn().setCustomId(`voc:${action}`).setLabel(label).setStyle(style);
function panel(guild, r) {
  const channel = guild.channels.cache.get(r.id), names = (ids) => ids.map(id => `<@${id}>`).join(" ").slice(0, 1000);
  const embed = new EmbedBuilder().setColor(r.locked ? 0xe67e22 : 0x57f287).setTitle("🎛️ Gérer ce vocal")
    .setDescription(`👑 Géré par <@${r.owner}>\n\n${r.locked ? "🔒 **Fermé** : seule la liste blanche peut entrer" : "🔓 **Ouvert**"}\n${r.hidden ? "🙈 **Masqué** : seule la liste blanche le voit" : "👁️ **Visible**"}\n👥 **Places** : ${channel?.userLimit || "sans limite"}`)
    .setFooter({ text: "Ce vocal est supprimé quand il n’y a plus personne dedans." });
  if (r.allow.length) embed.addFields({ name: "✅ Liste blanche", value: names(r.allow) });
  if (r.block.length) embed.addFields({ name: "⛔ Bloqués", value: names(r.block) });
  if (r.mute.length) embed.addFields({ name: "🔇 Micro coupé", value: names(r.mute) });
  return {
    content: `<@${r.owner}>`, embeds: [embed], allowedMentions: { users: [r.owner] },
    components: [
      new Row().addComponents(r.locked ? button("lock", "🔓 Ouvrir", S.Success) : button("lock", "🔒 Fermer"), r.hidden ? button("hide", "👁️ Afficher", S.Success) : button("hide", "🙈 Masquer"), button("name", "✏️ Nom"), button("limit", "👥 Places")),
      new Row().addComponents(button("allow", "✅ Liste blanche"), button("block", "⛔ Bloquer"), button("mute", "🔇 Micro"), button("kick", "👢 Expulser")),
      new Row().addComponents(button("give", "👑 Donner la gestion"), button("take", "🙋 Reprendre la gestion"))
    ]
  };
}

async function refresh(guild, r) {
  const channel = guild.channels.cache.get(r.id);
  if (!channel) return;
  const { content, allowedMentions, ...rest } = panel(guild, r), payload = { ...rest, content, allowedMentions: { parse: [] } };
  try {
    if (r.panelId) return void await channel.messages.edit(r.panelId, payload);
  } catch (e) { if (!GONE.includes(e.code)) return console.log("[VOCAL] panneau :", e.message); }
  // panneau effacé : renvoyé
  const sent = await channel.send({ ...payload, allowedMentions }).catch(e => console.log("[VOCAL] panneau :", e.message));
  if (sent) { r.panelId = sent.id; await repo.saveRoom(r); }
}

// ---------- création et suppression ----------
async function destroy(guild, r, reason = "Vocal vide") {
  try { await guild.channels.cache.get(r.id)?.delete(reason); }
  catch (e) { if (!GONE.includes(e.code)) return console.log("[VOCAL] suppression impossible :", e.message); } // réessayée au prochain passage
  await forget(r.id);
}
async function forget(id) { rooms.delete(id); renames.delete(id); await repo.removeRoom(id).catch(e => console.log("[VOCAL]", e.message)); }

const nameFor = (hub, member) => (hub.name || DEFAULT_NAME).replaceAll("{pseudo}", member.displayName).replace(/\s+/g, " ").trim().slice(0, 100) || "Vocal";

async function create(guild, userId, hub) {
  const key = `${guild.id}:${userId}`;
  if (creating.has(key)) return;
  creating.add(key);
  try {
    const stillHere = () => guild.voiceStates.cache.get(userId)?.channelId === hub.channelId;
    const wait = (last.get(key) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) await new Promise(ok => setTimeout(ok, wait));
    const member = guild.members.cache.get(userId) || await guild.members.fetch(userId);
    const source = guild.channels.cache.get(hub.channelId);
    if (member.user.bot || !stillHere() || !source) return;
    // il a déjà un vocal, où d'autres sont restés : retour dedans
    const own = [...rooms.values()].find(r => r.guildId === guild.id && r.owner === userId && guild.channels.cache.has(r.id));
    if (own) return void await member.voice.setChannel(own.id);

    last.set(key, Date.now());
    const r = { id: "", guildId: guild.id, owner: userId, locked: !!hub.locked, hidden: false, allow: [], block: [], mute: [], panelId: null, createdAt: Date.now(),
      base: [...source.permissionOverwrites.cache.values()].map(o => ({ id: o.id, type: o.type, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) })) };
    const parent = guild.channels.cache.has(hub.categoryId) ? hub.categoryId : source.parentId;
    const channel = await guild.channels.create({ name: nameFor(hub, member), type: ChannelType.GuildVoice, parent, userLimit: hub.limit || 0, permissionOverwrites: overwrites(guild, r), reason: `Vocal de ${member.user.username}` });
    r.id = channel.id;
    rooms.set(r.id, r);
    try {
      await repo.saveRoom(r);
      if (!stillHere()) return void await destroy(guild, r);
      await member.voice.setChannel(channel.id);
    } catch (e) { await destroy(guild, r); throw e; }
    await queue(r.id, () => refresh(guild, r));
    record(guild, "vocaux", { title: "Vocal créé", text: `<#${channel.id}> (${escapeMarkdown(channel.name)})`, userId, web: false });
  } catch (e) { console.log("[VOCAL] création impossible :", e.message); }
  finally { creating.delete(key); }
}

const checkEmpty = (guild, id) => { const r = rooms.get(id); if (r && !people(guild, id).length) return queue(id, async () => { if (rooms.has(id) && !people(guild, id).length) await destroy(guild, r); }); };

async function giveBackMic(guild, userId, channelId) {
  const key = `${guild.id}:${userId}`, from = muted.get(key);
  if (!from || from === channelId || !channelId) return; // Discord ne le permet que pour un membre connecté
  muted.delete(key);
  try {
    await guild.voiceStates.cache.get(userId)?.setMute(false, "Micro coupé seulement dans son ancien vocal");
    await repo.removeMute(guild.id, userId);
  } catch (e) { muted.set(key, from); console.log("[VOCAL] micro :", e.message); }
}

async function onVoice(before, now) {
  if (before.channelId === now.channelId) return;
  const { guild, id } = now;
  try {
    await load();
    if (before.channelId && rooms.has(before.channelId)) setTimeout(() => checkEmpty(guild, before.channelId), EMPTY_MS);
    await giveBackMic(guild, id, now.channelId);
    const hub = now.channelId && configs.get(guild.id)?.hubs.find(h => h.channelId === now.channelId);
    if (hub) await create(guild, id, hub);
  } catch (e) { console.log("[VOCAL]", e.message); }
}

// après un redémarrage ou une coupure : vocaux vides supprimés, membres en attente dans un hub servis
async function sweep(client) {
  await load();
  for (const r of [...rooms.values()]) {
    const guild = client.guilds.cache.get(r.guildId);
    if (!guild || guild.available === false) continue;
    if (!guild.channels.cache.has(r.id)) await forget(r.id);
    else if (Date.now() - r.createdAt > YOUNG_MS) await checkEmpty(guild, r.id);
  }
  for (const [guildId, cfg] of configs) {
    const guild = client.guilds.cache.get(guildId);
    if (guild) for (const hub of cfg.hubs) for (const id of people(guild, hub.channelId)) await create(guild, id, hub);
  }
}

// ---------- boutons : « voc:action » ----------
const nameOf = async (guild, id) => (guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null))?.displayName || "Membre";
// l'équipe du serveur ne peut être ni bloquée, ni rendue muette, ni expulsée d'un vocal
const isTeam = (member) => member.id === member.guild.ownerId || [P.ManageGuild, P.ManageChannels, P.MoveMembers, P.MuteMembers].some(p => member.permissions.has(p));
const modal = (action, title, label, value, max, placeholder) => new ModalBuilder().setCustomId(`voc:${action}`).setTitle(title)
  .addComponents(new Row().addComponents(new TextInputBuilder().setCustomId("v").setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max).setValue(value).setPlaceholder(placeholder)));

async function handle(interaction) {
  const { guild, member } = interaction, action = interaction.customId.split(":")[1];
  const say = (content, components = []) => (interaction.deferred || interaction.replied ? interaction.editReply({ content, components }) : interaction.reply({ content, components, ephemeral: true }));
  try {
    await load();
    const r = rooms.get(interaction.channelId), channel = guild.channels.cache.get(interaction.channelId);
    if (!r || !channel) return await say("❌ Ce vocal n’est plus géré par le bot");
    const here = inside(guild, r.id);

    if (action === "take") {
      if (r.owner === member.id) return await say("ℹ️ Tu gères déjà ce vocal");
      if (!here.includes(member.id)) return await say("❌ Rejoins d’abord ce vocal");
      if (here.includes(r.owner)) return await say(`❌ <@${r.owner}> est encore là : demande-lui de te donner la gestion`);
    } else if (r.owner !== member.id && !member.permissions.has(P.ManageChannels)) return await say(`⛔ Seule la personne qui gère ce vocal peut faire ça${here.includes(r.owner) ? "" : ". Elle est partie : utilise « 🙋 Reprendre la gestion »"}`);

    // enregistre le nouvel état, l'applique dans Discord, puis met le panneau à jour ; tout est annulé si Discord refuse
    const change = (fn, apply = () => channel.permissionOverwrites.set(overwrites(guild, r), "Gestion du vocal")) => queue(r.id, async () => {
      if (!rooms.has(r.id)) throw Object.assign(new Error("vocal supprimé"), { code: 10003 });
      const old = structuredClone(r);
      try { fn?.(); await apply(); await repo.saveRoom(r); } catch (e) { Object.assign(r, old); throw e; }
      await refresh(guild, r);
    });
    const log = (title, ids) => record(guild, "vocaux", { title, text: `<#${r.id}> (${escapeMarkdown(channel.name)})${ids ? `\n${ids.map(id => `<@${id}>`).join(" ")}` : ""}`, userId: member.id, web: false });

    if (action === "lock" || action === "hide") {
      await interaction.deferUpdate();
      return await change(() => { const k = action === "lock" ? "locked" : "hidden"; r[k] = !r[k]; });
    }
    if (action === "name") return await interaction.showModal(modal("nameok", "Nom du vocal", "Nouveau nom", channel.name.slice(0, 100), 100, "Soirée jeux"));
    if (action === "limit") return await interaction.showModal(modal("limitok", "Nombre de places", "De 1 à 99, ou 0 pour ne pas limiter", String(channel.userLimit || 0), 2, "0"));

    if (action === "allow" || action === "block") {
      const menu = new UserSelectMenuBuilder().setCustomId(`voc:${action}ok`).setPlaceholder("Choisis les membres…").setMinValues(0).setMaxValues(MAX_NAMES);
      const ids = r[action].filter(id => guild.members.cache.has(id));
      if (ids.length) menu.setDefaultUsers(ids);
      return await say(action === "allow" ? "✅ **Liste blanche** : ces membres peuvent entrer même si le vocal est fermé ou masqué. Coche ou décoche, puis ferme la liste."
        : "⛔ **Bloqués** : ces membres ne peuvent plus voir ce vocal ni y entrer, et en sortent s’ils y sont. Coche ou décoche, puis ferme la liste.", [new Row().addComponents(menu)]);
    }
    if (["mute", "kick", "give"].includes(action)) {
      const ids = here.filter(id => id !== member.id && id !== r.owner && !(action === "give" && isBot(guild, id))).slice(0, MAX_NAMES);
      if (!ids.length) return await say("ℹ️ Il n’y a personne d’autre dans ce vocal");
      const options = await Promise.all(ids.map(async id => ({ value: id, label: (await nameOf(guild, id)).slice(0, 100), ...(action === "mute" ? { description: r.mute.includes(id) ? "Micro coupé : choisis-le pour le lui rendre" : "Choisis-le pour couper son micro" } : {}) })));
      return await say({ mute: "🔇 **Micro** : coupé seulement dans ce vocal, il est rendu dès que la personne va ailleurs.", kick: "👢 **Expulser** : la personne peut revenir si le vocal est ouvert. Pour l’en empêcher, utilise « ⛔ Bloquer ».", give: "👑 **Donner la gestion** de ce vocal à :" }[action],
        [new Row().addComponents(new StringSelectMenuBuilder().setCustomId(`voc:${action}ok`).setPlaceholder("Choisis un membre…").addOptions(options))]);
    }

    if (action === "nameok" || action === "limitok") {
      await interaction.deferReply({ ephemeral: true });
      const v = interaction.fields.getTextInputValue("v").replace(/\s+/g, " ").trim();
      if (action === "limitok") {
        if (!/^\d{1,2}$/.test(v)) return await say("❌ Écris un nombre entre 0 et 99");
        await change(null, () => channel.setUserLimit(Number(v)));
        return await say(Number(v) ? `✅ ${Number(v)} place(s)` : "✅ Sans limite de places");
      }
      if (!v) return await say("❌ Écris un nom");
      const recent = (renames.get(r.id) || []).filter(t => Date.now() - t < RENAME.ms);
      if (recent.length >= RENAME.max) return await say(`⏳ Discord limite à ${RENAME.max} changements de nom toutes les 10 minutes. Réessaie <t:${Math.ceil((recent[0] + RENAME.ms) / 1000)}:R>`);
      renames.set(r.id, [...recent, Date.now()]);
      const old = channel.name;
      await change(null, () => channel.setName(v));
      record(guild, "vocaux", { title: "Vocal renommé", text: `<#${r.id}>\n${escapeMarkdown(old)} → ${escapeMarkdown(v)}`, userId: member.id, web: false });
      return await say("✅ Nom changé");
    }

    await interaction.deferUpdate();
    if (action === "take") {
      await change(() => { r.owner = member.id; for (const k of ["allow", "block", "mute"]) r[k] = r[k].filter(id => id !== member.id); });
      return log("Gestion d’un vocal reprise");
    }
    const picked = [...interaction.values];
    if (action === "allowok") {
      const ids = picked.filter(id => id !== r.owner);
      await change(() => { r.allow = ids; r.block = r.block.filter(id => !ids.includes(id)); });
      return await say(ids.length ? `✅ Liste blanche : ${ids.length} membre(s)` : "✅ Liste blanche vidée");
    }
    if (action === "blockok") {
      const ids = [], safe = [];
      for (const id of picked) {
        const m = guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
        if (id !== r.owner && m) (isTeam(m) ? safe : ids).push(id);
      }
      const fresh = ids.filter(id => !r.block.includes(id));
      await change(() => { r.block = ids; r.allow = r.allow.filter(id => !ids.includes(id)); });
      for (const id of ids) if (guild.voiceStates.cache.get(id)?.channelId === r.id) await guild.voiceStates.cache.get(id).disconnect("Bloqué dans ce vocal").catch(e => console.log("[VOCAL]", e.message));
      if (fresh.length) log("Membres bloqués dans un vocal", fresh);
      return await say(`✅ ${ids.length} membre(s) bloqué(s)${safe.length ? `. ${safe.map(id => `<@${id}>`).join(" ")} fait partie de l’équipe et ne peut pas l’être` : ""}`);
    }

    const id = picked[0], state = guild.voiceStates.cache.get(id), target = guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
    if (!target || state?.channelId !== r.id) return await say("❌ Cette personne n’est plus dans ce vocal");
    if (action === "giveok") {
      await change(() => { r.owner = id; for (const k of ["allow", "block", "mute"]) r[k] = r[k].filter(x => x !== id); });
      await repairMic(guild, id, r.id);
      log("Gestion d’un vocal donnée", [id]);
      return await say(`✅ <@${id}> gère maintenant ce vocal`);
    }
    const off = action === "muteok" && !r.mute.includes(id);
    if ((off || action === "kickok") && isTeam(target)) return await say(`❌ <@${id}> fait partie de l’équipe du serveur`);
    if (action === "kickok") {
      await state.disconnect("Expulsé du vocal");
      log("Membre expulsé d’un vocal", [id]);
      return await say(`✅ <@${id}> est sorti du vocal`);
    }
    if (action === "muteok") {
      // la permission seule ne coupe pas un membre déjà connecté : son micro est aussi coupé, et le bot retient de le rendre
      await change(() => { r.mute = off ? [...r.mute, id] : r.mute.filter(x => x !== id); });
      if (off && !state.serverMute) { muted.set(`${guild.id}:${id}`, r.id); await repo.addMute(guild.id, id, r.id); await state.setMute(true, "Micro coupé dans ce vocal"); }
      if (!off) await repairMic(guild, id, r.id);
      log(off ? "Micro coupé dans un vocal" : "Micro rendu dans un vocal", [id]);
      return await say(off ? `🔇 Micro de <@${id}> coupé` : `🎙️ Micro de <@${id}> rendu`);
    }
  } catch (e) {
    console.log("[VOCAL]", e.message);
    const text = GONE.includes(e.code) ? "❌ Ce vocal n’existe plus" : "❌ Action impossible : vérifie les permissions du bot";
    await (interaction.deferred || interaction.replied ? interaction.followUp({ content: text, ephemeral: true }) : say(text)).catch(() => {});
  }
}

// rend un micro coupé par le bot dans ce vocal ; un micro coupé par l'équipe du serveur n'est pas touché
async function repairMic(guild, userId, channelId) {
  const key = `${guild.id}:${userId}`;
  if (muted.get(key) !== channelId) return;
  await guild.voiceStates.cache.get(userId)?.setMute(false, "Micro rendu dans ce vocal");
  muted.delete(key);
  await repo.removeMute(guild.id, userId);
}

// ---------- réglages (panel web) ----------
async function save(guild, raw) {
  const list = Array.isArray(raw?.hubs) ? raw.hubs : [], hubs = [];
  if (list.length > MAX_HUBS) return { error: `${MAX_HUBS} hubs au maximum` };
  await load();
  for (const h of list) {
    const hub = { channelId: String(h?.channelId || ""), categoryId: String(h?.categoryId || ""), name: String(h?.name || "").replace(/\s+/g, " ").trim().slice(0, 80) || DEFAULT_NAME, limit: Number(h?.limit) || 0, locked: h?.locked === true };
    if (hub.categoryId && guild.channels.cache.get(hub.categoryId)?.type !== ChannelType.GuildCategory) return { error: "Choisis une catégorie du serveur" };
    if (!Number.isInteger(hub.limit) || hub.limit < 0 || hub.limit > 99) return { error: "Nombre de places : de 0 à 99" };
    if (hub.channelId !== "new" && (guild.channels.cache.get(hub.channelId)?.type !== ChannelType.GuildVoice || rooms.has(hub.channelId))) return { error: "Choisis un salon vocal pour chaque hub" };
    if (hub.channelId !== "new" && hubs.some(x => x.channelId === hub.channelId)) return { error: "Le même salon vocal est choisi deux fois" };
    const lack = missing(guild, hub);
    if (lack.length) return { error: `Il manque des permissions au bot : ${lack.join(", ")}` };
    hubs.push(hub);
  }
  let made = 0;
  for (const hub of hubs) if (hub.channelId === "new") {
    hub.channelId = (await guild.channels.create({ name: "➕ Créer un vocal", type: ChannelType.GuildVoice, parent: hub.categoryId || null, reason: "Hub vocal" })).id;
    made++;
  }
  await repo.saveConfig(guild.id, { hubs });
  configs.set(guild.id, { hubs });
  sweep(guild.client).catch(e => console.log("[VOCAL]", e.message));
  return { message: !hubs.length ? "✅ Hub vocal désactivé" : `✅ Hub vocal enregistré${made ? ` : ${made} salon(s) créé(s)` : ""}` };
}

function start(client) {
  client.on("voiceStateUpdate", onVoice);
  client.on("channelDelete", (c) => { if (rooms.has(c.id)) forget(c.id); });
  const run = () => sweep(client).catch(e => console.log("[VOCAL]", e.message));
  client.once("ready", () => { run(); setInterval(run, SWEEP_MS).unref(); });
}

module.exports = { MAX_HUBS, DEFAULT_NAME, config, missing, isRoom, openRooms, save, sweep, start, handle };
