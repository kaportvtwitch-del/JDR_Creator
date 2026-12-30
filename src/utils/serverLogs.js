// Logs du serveur : ce que l'équipe fait à la main dans Discord, lu dans le journal d'audit (lui seul dit qui a agi).
// Les bots sont ignorés : leurs actions, dont celles de ce bot, ne sont pas faites à la main.
const { AuditLogEvent: A, PermissionsBitField, escapeMarkdown } = require("discord.js");
const { record } = require("./logs");

const PERMS_FR = { Administrator: "Administrateur", ViewChannel: "Voir le salon", ManageGuild: "Gérer le serveur", ManageRoles: "Gérer les rôles et permissions", ManageChannels: "Gérer les salons", ManageMessages: "Gérer les messages",
  ManageWebhooks: "Gérer les webhooks", KickMembers: "Expulser", BanMembers: "Bannir", ModerateMembers: "Exclure temporairement", MentionEveryone: "Mentionner tout le monde", ManageNicknames: "Gérer les pseudos", ChangeNickname: "Changer de pseudo",
  ViewAuditLog: "Voir les logs du serveur", ManageThreads: "Gérer les fils", CreatePublicThreads: "Créer des fils publics", CreatePrivateThreads: "Créer des fils privés", SendMessagesInThreads: "Écrire dans les fils", SendMessages: "Envoyer des messages",
  ReadMessageHistory: "Voir les anciens messages", EmbedLinks: "Intégrer des liens", AttachFiles: "Joindre des fichiers", AddReactions: "Ajouter des réactions", UseExternalEmojis: "Émojis externes", UseExternalStickers: "Autocollants externes",
  UseApplicationCommands: "Commandes d’application", SendPolls: "Créer des sondages", SendTTSMessages: "Messages vocaux lus", SendVoiceMessages: "Messages vocaux", PinMessages: "Épingler des messages", Connect: "Se connecter", Speak: "Parler", Stream: "Vidéo et partage d’écran",
  UseVAD: "Détection de la voix", PrioritySpeaker: "Voix prioritaire", UseSoundboard: "Soundboard", MuteMembers: "Rendre muet", DeafenMembers: "Mettre en sourdine", MoveMembers: "Déplacer des membres", CreateInstantInvite: "Créer une invitation",
  ManageEvents: "Gérer les événements", CreateEvents: "Créer des événements", ManageGuildExpressions: "Gérer les émojis", CreateGuildExpressions: "Créer des émojis", ViewGuildInsights: "Voir les statistiques" };
const list = (bits) => new PermissionsBitField(bits).toArray().map(p => PERMS_FR[p] || p).join(", ");
const big = (v) => { try { return BigInt(v ?? 0); } catch { return 0n; } };

const txt = (v, max = 80) => { const s = escapeMarkdown(String(v ?? "").replace(/\s+/g, " ").trim()); return s.length > max ? `${s.slice(0, max)}…` : s; };
const show = (v) => (v === true ? "oui" : v === false ? "non" : v === null || v === undefined || v === "" ? "*vide*" : txt(v));

// changements « Nom : avant → après » pour les propriétés connues ; les autres sont techniques
const diff = (entry, labels) => entry.changes.filter(c => labels[c.key]).map(c => {
  const f = labels[c.key], [name, fmt] = Array.isArray(f) ? f : [f, show];
  if (fmt === image && c.old && c.new) return `${name} : changée`;
  return `${name} : ${fmt(c.old)} → ${fmt(c.new)}`;
});
const seconds = (v) => (Number(v) ? `${v} s` : "aucun"), places = (v) => Number(v) || "sans limite", hex = (v) => (Number(v) ? `#${Number(v).toString(16).padStart(6, "0")}` : "aucune");
const CHANNEL = { name: "Nom", topic: "Sujet", nsfw: "Réservé aux adultes", rate_limit_per_user: ["Mode lent", seconds], user_limit: ["Places", places], bitrate: ["Débit", v => `${Math.round((v || 0) / 1000)} kb/s`] };
const ROLE = { name: "Nom", color: ["Couleur", hex], hoist: "Affiché séparément", mentionable: "Mentionnable" };
const image = (v) => (v ? "image" : "aucune");
const SERVER = { name: "Nom", description: "Description", owner_id: ["Propriétaire", v => (v ? `<@${v}>` : "*vide*")], afk_channel_id: ["Salon AFK", v => (v ? `<#${v}>` : "aucun")], system_channel_id: ["Salon système", v => (v ? `<#${v}>` : "aucun")],
  rules_channel_id: ["Salon du règlement", v => (v ? `<#${v}>` : "aucun")], verification_level: "Niveau de vérification", explicit_content_filter: "Filtre de contenu", mfa_level: "Double authentification de l’équipe", vanity_url_code: "Lien personnalisé",
  icon_hash: ["Icône", image], banner_hash: ["Bannière", image], splash_hash: ["Fond d’invitation", image] };

const nameIn = (entry) => { const c = entry.changes.find(x => x.key === "name"); return c?.new ?? c?.old ?? entry.target?.name ?? "?"; };
const isCategory = (guild, entry) => (entry.changes.find(c => c.key === "type")?.new ?? entry.changes.find(c => c.key === "type")?.old ?? guild.channels.cache.get(entry.targetId)?.type) === 4;
const channelRef = (guild, id, name) => { const c = guild.channels.cache.get(id); return !c ? `**#${txt(name)}**` : c.type === 4 ? `**${txt(c.name)}**` : `<#${id}> (${txt(c.name)})`; };
const user = (id) => `<@${id}>`;
const why = (entry) => (entry.reason ? `\nRaison : ${txt(entry.reason, 300)}` : "");

function overwrite(guild, entry) {
  const x = entry.extra || {}, role = guild.roles.cache.get(x.id);
  const who = x.id === guild.id ? "@everyone" : role ? `<@&${x.id}>` : guild.members.cache.has(x.id) || x.user || String(x.type) === "1" ? user(x.id) : `**@${txt(x.name || "rôle supprimé")}**`;
  const at = (key, when) => big(entry.changes.find(c => c.key === key)?.[when]);
  const oa = at("allow", "old"), od = at("deny", "old"), na = at("allow", "new"), nd = at("deny", "new");
  const parts = [["✅ Autorisé", na & ~oa], ["⛔ Refusé", nd & ~od], ["➖ Par défaut", (oa | od) & ~(na | nd)]].filter(([, b]) => b).map(([l, b]) => `${l} : ${list(b)}`);
  return `${channelRef(guild, entry.targetId, entry.target?.name)} pour ${who}${parts.length ? `\n${parts.join("\n")}` : entry.action === A.ChannelOverwriteDelete ? "\nPermissions retirées" : ""}`;
}

// action du journal -> [rubrique, titre, texte] ; null : rien à noter
function describe(guild, entry) {
  const { action, targetId: id } = entry, extra = entry.extra || {};
  const cat = () => (isCategory(guild, entry) ? "Catégorie" : "Salon"), e = () => (isCategory(guild, entry) ? "e" : "");
  switch (action) {
    case A.ChannelCreate: return ["salons", `${cat()} créé${e()}`, channelRef(guild, id, nameIn(entry))];
    case A.ChannelDelete: return ["salons", `${cat()} supprimé${e()}`, `**${isCategory(guild, entry) ? "" : "#"}${txt(nameIn(entry))}**${why(entry)}`];
    case A.ChannelUpdate: { const d = diff(entry, CHANNEL); return d.length ? ["salons", `${cat()} modifié${e()}`, `${channelRef(guild, id, nameIn(entry))}\n${d.join("\n")}`] : null; }
    case A.ChannelOverwriteCreate: case A.ChannelOverwriteUpdate: case A.ChannelOverwriteDelete: return ["salons", "Permissions d’un salon modifiées", overwrite(guild, entry)];
    case A.ThreadDelete: return ["salons", "Fil supprimé", `**${txt(nameIn(entry))}**`];

    case A.RoleCreate: return ["srvroles", "Rôle créé", `<@&${id}> (${txt(guild.roles.cache.get(id)?.name || nameIn(entry))})`];
    case A.RoleDelete: return ["srvroles", "Rôle supprimé", `**@${txt(nameIn(entry))}**`];
    case A.RoleUpdate: {
      const d = diff(entry, ROLE), p = entry.changes.find(c => c.key === "permissions");
      if (p) { const o = big(p.old), n = big(p.new); if (n & ~o) d.push(`✅ Ajouté : ${list(n & ~o)}`); if (o & ~n) d.push(`➖ Retiré : ${list(o & ~n)}`); }
      return d.length ? ["srvroles", "Rôle modifié", `${id === guild.id ? "@everyone" : `<@&${id}> (${txt(guild.roles.cache.get(id)?.name || nameIn(entry))})`}\n${d.join("\n")}`] : null;
    }
    case A.MemberRoleUpdate: {
      const of = (key) => (entry.changes.find(c => c.key === key)?.new || []).map(r => (guild.roles.cache.has(r.id) ? `<@&${r.id}>` : `@${txt(r.name)}`)).join(", ");
      const add = of("$add"), del = of("$remove");
      return add || del ? ["srvroles", "Rôles d’un membre modifiés", `${user(id)}${add ? `\n➕ ${add}` : ""}${del ? `\n➖ ${del}` : ""}`] : null;
    }

    case A.MemberKick: return ["moderation", "Membre expulsé", `${user(id)}${entry.target?.username ? ` (${txt(entry.target.username)})` : ""}${why(entry)}`];
    case A.MemberBanAdd: return ["moderation", "Membre banni", `${user(id)}${entry.target?.username ? ` (${txt(entry.target.username)})` : ""}${why(entry)}`];
    case A.MemberBanRemove: return ["moderation", "Bannissement levé", `${user(id)}${entry.target?.username ? ` (${txt(entry.target.username)})` : ""}`];
    case A.MemberPrune: return ["moderation", "Membres inactifs expulsés", `${extra.removed ?? "?"} membre(s), inactifs depuis ${extra.days ?? "?"} jour(s)`];
    case A.MemberMove: return ["moderation", "Membres déplacés en vocal", `${extra.count || 1} membre(s) vers ${extra.channel ? `<#${extra.channel.id}>` : "un autre vocal"}`];
    case A.MemberDisconnect: return ["moderation", "Membres déconnectés d’un vocal", `${extra.count || 1} membre(s)`];
    case A.MessageDelete: return ["moderation", "Messages supprimés", `${extra.count || 1} message(s) de ${user(id)} dans <#${extra.channel?.id}>`];
    case A.MessageBulkDelete: return ["moderation", "Messages supprimés en masse", `${extra.count || "?"} message(s) dans ${channelRef(guild, id, entry.target?.name)}`];
    case A.MemberUpdate: {
      if (entry.executorId === id) return null; // il change son propre pseudo
      const d = entry.changes.map(c => c.key === "nick" ? `Pseudo : ${show(c.old)} → ${show(c.new)}`
        : c.key === "mute" ? (c.new ? "🔇 Micro coupé" : "🎙️ Micro rendu") : c.key === "deaf" ? (c.new ? "🔕 Mis en sourdine" : "🔔 Sourdine retirée")
          : c.key === "communication_disabled_until" ? (c.new ? `⏳ Exclu jusqu’au <t:${Math.floor(new Date(c.new) / 1000)}:f>` : "Exclusion levée") : null).filter(Boolean);
      return d.length ? ["moderation", "Membre modifié", `${user(id)}\n${d.join("\n")}${why(entry)}`] : null;
    }

    case A.GuildUpdate: { const d = diff(entry, SERVER); return ["serveur", "Réglages du serveur modifiés", d.join("\n") || "Réglages de Discord"]; }
    case A.BotAdd: return ["serveur", "Bot ajouté", `${user(id)}${entry.target?.username ? ` (${txt(entry.target.username)})` : ""}`];
    case A.IntegrationDelete: return ["serveur", "Intégration retirée", `**${txt(nameIn(entry))}**`];
  }
  for (const [name, fem, create, update, del] of [["Webhook", "", A.WebhookCreate, A.WebhookUpdate, A.WebhookDelete], ["Émoji", "", A.EmojiCreate, A.EmojiUpdate, A.EmojiDelete], ["Autocollant", "", A.StickerCreate, A.StickerUpdate, A.StickerDelete],
    ["Événement Discord", "", A.GuildScheduledEventCreate, A.GuildScheduledEventUpdate, A.GuildScheduledEventDelete], ["Règle AutoMod", "e", A.AutoModerationRuleCreate, A.AutoModerationRuleUpdate, A.AutoModerationRuleDelete]]) {
    const verb = action === create ? "créé" : action === update ? "modifié" : action === del ? "supprimé" : null;
    if (verb) return ["serveur", `${name} ${verb}${fem}`, `**${txt(nameIn(entry))}**`];
  }
  return null;
}

// une seule manipulation crée souvent plusieurs entrées (permissions, tri…) : regroupées par personne et par rubrique
const WAIT_MS = 4000, MAX_TEXT = 1400;
const pending = new Map();
const MANY = { salons: "actions sur les salons", srvroles: "actions sur les rôles", moderation: "actions de modération", serveur: "réglages du serveur" };
function flush(key) {
  const p = pending.get(key);
  if (!p) return;
  pending.delete(key);
  const lines = [];
  let size = 0, left = 0;
  const same = p.items.every(([title]) => title === p.items[0][0]);
  for (const [title, text] of p.items) {
    const line = p.items.length > 1 && !same ? `**${title}** · ${text}` : text;
    if (size + line.length > MAX_TEXT && lines.length) { left++; continue; }
    lines.push(line); size += line.length + 2;
  }
  if (left) lines.push(`… et ${left} autre(s) : voir Paramètres du serveur › Logs du serveur`);
  return record(p.guild, p.kind, { title: p.items.length === 1 ? p.items[0][0] : same ? `${p.items[0][0]} (${p.items.length})` : `${p.items.length} ${MANY[p.kind]}`, text: lines.join("\n\n"), userId: p.userId, from: "À la main dans Discord" });
}

async function handle(entry, guild) {
  try {
    if (!entry.executorId || entry.executorId === guild.client.user.id) return;
    const who = entry.executor?.username ? entry.executor : await guild.client.users.fetch(entry.executorId).catch(() => null);
    if (who?.bot) return;
    const d = describe(guild, entry);
    if (!d) return;
    const [kind, title, text] = d, key = `${guild.id}:${entry.executorId}:${kind}`;
    let p = pending.get(key);
    if (!p) { pending.set(key, p = { guild, kind, userId: entry.executorId, items: [] }); setTimeout(() => flush(key), WAIT_MS); }
    p.items.push([title, text]);
  } catch (e) { console.log("[LOGS] serveur :", e.message); }
}

module.exports = { start: (client) => client.on("guildAuditLogEntryCreate", handle), handle, describe };
