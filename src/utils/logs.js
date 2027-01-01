// Logs : trace dans un salon des actions faites avec le bot, par rubrique (Admin › Logs du panel web)
const { EmbedBuilder, PermissionFlagsBits: P } = require("discord.js");
const db = require("../database/mysql");
const { getJdr } = require("../database/jdrRepository");
const { META } = require("../web/menus");

// clé, icône, libellé, détail affiché dans le panel, commandes concernées, couleur
const KINDS = [
  ["jdr", "🎭", "JDR", "Création, suppression, changement de propriétaire", /^jdr_(create|delete|proprietaire)$/, 0x5865f2],
  ["roles", "🧩", "Gestion des rôles", "Gestionnaires, staff, modérateurs, CM, spectateurs, rôle MJ, permissions des MJ, synchronisation, transfert du serveur", /^jdr_((gestion|staff|modo|cm|spec|mjrole)_(add|del)|acces_sync|mj_perms)$/, 0xe74c3c],
  ["sessions", "🗓️", "Sessions, sondages et événements", "Ajout, modification, suppression, sondages de date, événements du staff", /^jdr_(session_(add|edit|del)|sondage_(add|valider))$/, 0x57f287],
  ["joueurs", "👥", "Joueurs, groupes et MJ secondaires", "Ajouts, retraits, groupes, candidatures", /^jdr_(joueur_(add|del)|groupe_(add|del|joueur_add|joueur_del|salon_add|fil)|mj2_(add|del))$/, 0x1abc9c],
  ["profil", "📖", "Profil des JDR", "Style, statut, description, recrutement, places, rappels, salon d’annonces, accès aux salons, image, fiches des MJ", /^jdr_(profil|rappel|annonce_salon)$/, 0x9b59b6],
  ["journal", "📝", "Journal des parties", "Résumés publiés ou supprimés, réglages", null, 0xc9a227],
  ["config", "⚙️", "Réglages du serveur", "Forum, publication des fiches des MJ, calendrier, planning, notifications, Twitch, flux RSS, réseaux sociaux, accueil et départs, vocaux temporaires, styles", /^jdr_(forum_(set|sync)|calendrier_set|liste_send|planning|annonce|notification_\w+|twitch_(add|delete|terme)|style_(add|delete)|panel)$/, 0x95a5a6],
  ["tickets", "🎫", "Tickets", "Ouvertures, prises en charge, membres ajoutés ou retirés, fermetures, réglages, archives supprimées", null, 0xe67e22],
  ["messages", "✉️", "Messages du bot", "Qui enregistre, envoie, modifie, retire ou supprime un message, avec son salon", /^jdr_message$/, 0x3498db],
  ["boutons", "🔘", "Rôles pris par les membres", "Chaque clic qui donne ou retire un rôle (peut être fréquent)", null, 0xf1c40f],
  ["vocaux", "🔊", "Vocaux temporaires", "Création, nom, gestion donnée ou reprise, membres bloqués, expulsés ou rendus muets", null, 0x00b0f4],
  // faits à la main dans Discord : lus dans le journal d'audit (serverLogs.js)
  ["salons", "📁", "Salons et catégories", "Création, modification, suppression, permissions", null, 0x3ba55d, true],
  ["srvroles", "🏷️", "Rôles", "Création, modification, suppression, permissions, rôles donnés ou retirés à un membre", null, 0xe91e63, true],
  ["moderation", "🛡️", "Modération", "Expulsions, bannissements, exclusions temporaires, pseudos, micros, messages supprimés par l’équipe", null, 0xed4245, true],
  ["serveur", "🏠", "Serveur Discord", "Nom, icône, émojis, webhooks, bots ajoutés, événements Discord, AutoMod", null, 0x7289da, true]
].map(([key, icon, label, help, commands, color, manual]) => ({ key, icon, label, help, commands, color, manual: !!manual }));

const OLD_KINDS = ["jdr", "roles", "sessions", "joueurs", "profil", "journal", "config", "messages", "boutons"]; // rubriques d'avant les tickets
const TITLES = { jdr_delete: "Supprimer un JDR", jdr_mj_perms: "Permissions des MJ", jdr_panel: "Publier le bouton du panel", jdr_sondage_valider: "Valider ou annuler un sondage" };

let ready = null;
const ensure = () => ready || (ready = db.query("CREATE TABLE IF NOT EXISTS jdr_logs (guildId VARCHAR(32) PRIMARY KEY, channelId VARCHAR(32) NULL, kinds TEXT)")
  .catch(e => { ready = null; throw e; }));
async function config(guildId) {
  await ensure();
  const [r] = await db.execute("SELECT channelId, kinds FROM jdr_logs WHERE guildId = ?", [guildId]);
  if (!r.length) return { channelId: null, kinds: KINDS.map(k => k.key) };
  // une rubrique ajoutée au bot après le dernier enregistrement est active, au lieu de manquer en silence.
  // Ancien format : une simple liste, sans les rubriques connues
  const saved = JSON.parse(r[0].kinds);
  const { on, known } = Array.isArray(saved) ? { on: saved, known: OLD_KINDS } : saved;
  return { channelId: r[0].channelId, kinds: KINDS.map(k => k.key).filter(k => on.includes(k) || !known.includes(k)) };
}

const post = (channel, embed) => channel.send({ embeds: [embed], allowedMentions: { parse: [] } });

async function write(guild, key, { title, text, userId, web, jdr, from }) {
  const cfg = await config(guild.id);
  if (!cfg.channelId || !cfg.kinds.includes(key)) return;
  const channel = guild.channels.cache.get(cfg.channelId);
  if (!channel) return console.log(`[LOGS] salon introuvable (${guild.id})`);
  const kind = KINDS.find(k => k.key === key);
  const embed = new EmbedBuilder().setColor(kind.color).setTitle(`${kind.icon} ${title}`.slice(0, 256)).setTimestamp()
    .addFields({ name: "Par", value: `<@${userId}>`, inline: true });
  if (text) embed.setDescription(String(text).slice(0, 1500));
  if (jdr && !String(text).includes(jdr.name)) embed.addFields({ name: "JDR", value: String(jdr.name).slice(0, 1024), inline: true });
  if (from) embed.addFields({ name: "Depuis", value: from, inline: true });
  else if (web !== undefined) embed.addFields({ name: "Depuis", value: web ? "Panel web" : "Discord", inline: true });
  await post(channel, embed);
}
// un log impossible ne bloque et n'annule jamais l'action
const record = (guild, key, data) => write(guild, key, data).catch(e => console.log("[LOGS]", e.message));

// ---------- commandes : même point de passage pour Discord, son panel et le panel web ----------
const NESTED = Symbol("log");
const DONE = /^(✅|🗑️|🔔|🔕|🎲 Rôle|⚠️ Salon enregistré)/; // réponses des commandes qui ont changé quelque chose
const useful = (text) => text.split("\n").filter((l, i) => !i || !/^(⚠️|ℹ️|👥 Ajoute)/.test(l)).join("\n");

function wrap(command) {
  const name = command.data.name;
  const kind = KINDS.find(k => k.commands?.test(name));
  if (!kind) return command;
  const run = command.execute;
  command.execute = async (interaction) => {
    // commande lancée par une autre (sondage validé → session) : seule la première est notée
    if (!interaction.guild || interaction[NESTED]) return run.call(command, interaction);
    let text = null;
    const result = await run.call(command, new Proxy(interaction, {
      get(target, prop) {
        if (prop === NESTED) return true;
        const v = target[prop];
        if (typeof v !== "function") return v;
        if (!["reply", "editReply", "followUp"].includes(prop)) return v.bind(target);
        return (payload) => {
          const content = typeof payload === "string" ? payload : payload?.content;
          if (content && DONE.test(content)) text = content;
          return v.call(target, payload);
        };
      }
    }));
    if (text) {
      const jdrId = interaction.options.getString("jdr");
      const jdr = jdrId ? await getJdr(interaction.guild.id, jdrId).catch(() => null) : null;
      record(interaction.guild, kind.key, { title: TITLES[name] || META[name]?.label || name, text: useful(text), userId: interaction.user.id, web: !!interaction.fromWeb, jdr });
    }
    return result;
  };
  return command;
}

// ---------- réglages (admin) ----------
async function state(guild) {
  const cfg = await config(guild.id);
  return { channelId: guild.channels.cache.has(cfg.channelId) ? cfg.channelId : "", canAudit: !!guild.members.me?.permissions.has(P.ViewAuditLog), kinds: KINDS.map(({ key, icon, label, help, manual }) => ({ key, manual, label: `${icon} ${label}`, help, on: cfg.kinds.includes(key) })) };
}

async function save(guild, userId, body) {
  const old = await config(guild.id);
  const kinds = KINDS.map(k => k.key).filter(k => Array.isArray(body.kinds) && body.kinds.includes(k));
  const channel = body.channelId ? guild.channels.cache.get(String(body.channelId)) : null;
  if (body.channelId) {
    if (!channel || (channel.type !== 0 && channel.type !== 5)) return "❌ Choisis un salon textuel";
    const perms = channel.permissionsFor(guild.members.me);
    if (![P.ViewChannel, P.SendMessages, P.EmbedLinks].every(p => perms?.has(p))) return "❌ Le bot doit pouvoir voir ce salon, y écrire et intégrer des liens";
  }
  const list = KINDS.filter(k => kinds.includes(k.key)).map(k => `${k.icon} ${k.label}`).join("\n") || "*Aucune rubrique*";
  const note = (text) => new EmbedBuilder().setColor(0x5865f2).setTitle("📋 Réglages des logs").setDescription(text).setTimestamp().addFields({ name: "Par", value: `<@${userId}>` });
  if (channel) {
    // sert aussi de test : rien n'est enregistré si l'envoi échoue
    try { await post(channel, note(`Les logs arrivent dans ce salon.\n\n${list}`)); }
    catch (e) { console.log("[LOGS]", e.message); return "❌ Envoi impossible dans ce salon : vérifie les droits du bot"; }
  }
  await db.execute("REPLACE INTO jdr_logs (guildId, channelId, kinds) VALUES (?, ?, ?)", [guild.id, channel?.id || null, JSON.stringify({ on: kinds, known: KINDS.map(k => k.key) })]);
  // l'ancien salon garde une trace de l'arrêt ou du déplacement
  const before = old.channelId && old.channelId !== channel?.id && guild.channels.cache.get(old.channelId);
  if (before) await post(before, note(channel ? `Les logs sont maintenant envoyés dans <#${channel.id}>.` : "Les logs sont désactivés.")).catch(() => {});
  if (!channel) return "✅ Logs désactivés";
  return "✅ Logs activés" + (channel.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel) ? ". ⚠️ Ce salon est visible par tous les membres" : "");
}

module.exports = { KINDS, record, wrap, state, save };
