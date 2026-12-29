const { ChannelType } = require("discord.js");
const { cid, button, row, embed, stringSelect, roleSelect, channelSelect, modal, render, runCommand, say, ButtonStyle } = require("./panelCore");
const { StringSelectMenuBuilder } = require("discord.js");
const { getGuildSettings } = require("../database/guildSettingsRepository");
const { getGuild } = require("../database/guildRepository");
const { getKindRoles } = require("../database/accessRepository");
const { getCmRoles, getCalendar } = require("../database/sessionRepository");
const { getSpecRoles } = require("../database/specRepository");
const { getListMessage } = require("../database/profileRepository");
const { BASE_URL } = require("../web/config");

const TYPES = {
  gestion: { title: "🛡️ Gestionnaires", info: "créent et gèrent tous les JDR", load: async (g) => (await getGuild(g)).allowedRoles },
  staff: { title: "🧰 Staff", info: "accèdent aux salons des JDR", load: (g) => getKindRoles(g, "staff") },
  modo: { title: "🔨 Modérateurs", info: "accèdent aux salons des JDR", load: (g) => getKindRoles(g, "modo") },
  cm: { title: "📣 CM", info: "consultent la vue semaine", load: (g) => getCmRoles(g) },
  spec: { title: "👁️ Spectateurs", info: "lisent les salons et se connectent aux vocaux", load: (g) => getSpecRoles(g) },
  mjrole: { title: "🎲 Rôle MJ", info: "donné automatiquement aux MJ principaux et secondaires (un seul rôle)", single: true, load: (g) => getKindRoles(g, "mjrole") }
};

const mentions = (ids) => ids.map(id => `<@&${id}>`).join(" ").slice(0, 1000) || "*aucun*";

// écran unique : tous les rôles, puis on choisit la catégorie à modifier
async function overview(interaction) {
  const blocks = await Promise.all(Object.values(TYPES).map(async t =>
    `**${t.title}** (${t.info})\n${mentions(await t.load(interaction.guild.id))}`));

  return render(interaction, {
    embeds: [embed("🧩 Gestion des rôles", blocks.join("\n\n").slice(0, 4000), 0xe74c3c)],
    components: [
      stringSelect(cid("adm_type"), "Quels rôles modifier ?",
        Object.entries(TYPES).map(([value, t]) => ({ value, label: t.title, description: t.info }))),
      row(
        button(cid("adm_sync"), "🔄 Synchroniser", ButtonStyle.Primary),
        button(cid("adm_msg"), "✉️ Message"),
        button(cid("adm_forum"), "📚 Forum"),
        button(cid("adm_cal"), "🔗 Intégration site/Discord"),
        button(cid("home"), "⬅ Retour")
      ),
      row(
        button(cid("adm_recrut"), "🔔 Rôle recrutement"),
        button(cid("adm_perms"), "🔑 Permissions MJ")
      )
    ]
  });
}

async function typeScreen(interaction, kind) {
  const t = TYPES[kind];
  return render(interaction, {
    embeds: [embed(t.title, mentions(await t.load(interaction.guild.id)), 0xe74c3c)],
    components: [
      ...(t.single
        ? [
            roleSelect(cid("adm_radd", kind), "🎲 Définir le rôle MJ (remplace l’actuel)"),
            row(button(cid("adm_rdel", kind), "🗑 Ne plus donner de rôle", ButtonStyle.Danger), button(cid("adm"), "⬅ Retour"))
          ]
        : [
            roleSelect(cid("adm_radd", kind), "➕ Ajouter un rôle"),
            roleSelect(cid("adm_rdel", kind), "➖ Retirer un rôle"),
            row(button(cid("adm"), "⬅ Retour"))
          ])
    ]
  });
}

const change = (verb) => (interaction, [kind]) =>
  runCommand(interaction, `jdr_${kind}_${verb}`, { role: interaction.roles?.first() });

// 📚 forum des JDR : un sujet par JDR, avec des tags liés à ses statuts
async function forumScreen(interaction) {
  const { forumChannelId } = await getGuildSettings(interaction.guild.id);
  return render(interaction, {
    embeds: [embed("📚 Forum des JDR",
      (forumChannelId ? `Forum actuel : <#${forumChannelId}>\n\n` : "Aucun forum défini.\n\n") +
      "Chaque JDR y a un sujet à son nom, créé avec le JDR. Ses tags suivent les statuts choisis par le MJ : En cours / À venir, Recrutement ouvert / fermé, ainsi que son style (la liste des tags suit celle des styles).\n" +
      "Changer de forum supprime les anciens sujets et les recrée dans le nouveau.", 0xe74c3c)],
    components: [
      channelSelect(cid("adm_forum_ch"), "Choisir le salon forum", [ChannelType.GuildForum]),
      row(
        button(cid("adm_forum_sync"), "🔄 Mettre à jour les sujets", ButtonStyle.Primary),
        ...(forumChannelId ? [button(cid("adm_forum_off"), "🗑 Retirer le forum", ButtonStyle.Danger)] : []),
        button(cid("adm"), "⬅ Retour")
      )
    ]
  });
}

// ✉️ message envoyé par le bot : salon, puis texte dans une fenêtre
async function messageScreen(interaction) {
  return render(interaction, {
    embeds: [embed("✉️ Envoyer un message avec le bot",
      "Choisis le salon, puis écris le message : le bot l’enverra comme s’il l’avait écrit lui-même.\nLes mentions de personnes et de rôles fonctionnent ; @everyone et @here sont envoyés comme du simple texte.", 0xe74c3c)],
    components: [channelSelect(cid("adm_msg_ch"), "Salon où envoyer le message"), row(button(cid("adm"), "⬅ Retour"))]
  });
}

// 📅 salons du calendrier et de la liste, avec le salon actuel présélectionné
async function calendarScreen(interaction) {
  const gid = interaction.guild.id;
  const calendar = (await getCalendar(gid))?.channelId;
  const list = (await getListMessage(gid))?.channelId;
  const line = (id) => (id ? `<#${id}>` : "❌ non défini");
  const select = (id, placeholder, current) => {
    const r = channelSelect(cid(id), placeholder, [ChannelType.GuildText]);
    if (current && interaction.guild.channels.cache.has(current)) r.components[0].setDefaultChannels(current);
    return r;
  };
  return render(interaction, {
    embeds: [embed("🔗 Intégration site/Discord", `Choisis un salon dans un menu pour publier ou déplacer.\n\nPour afficher le calendrier, les JDR ou les streamers sur un site, ouvre [ce menu dans le panel web](${BASE_URL}/#/${interaction.guild.id}/admin/calendrier).`, 0xe74c3c).addFields(
      { name: "📅 Calendrier des sessions", value: line(calendar), inline: true },
      { name: "📚 Liste des JDR par style", value: line(list), inline: true }
    )],
    components: [
      select("adm_cal_ch", "📅 Salon du calendrier", calendar),
      select("adm_lst_ch", "📚 Salon de la liste", list),
      row(button(cid("adm"), "⬅ Retour"))
    ]
  });
}

const actions = {
  adm_cal: calendarScreen,
  adm_recrut: async (interaction) => {
    const current = await require("../utils/recrutement").getRole(interaction.guild.id);
    return render(interaction, {
      embeds: [embed("🔔 Rôle recrutement", current ? `Rôle notifié à l’ouverture : <@&${current}>` : "Aucun rôle notifié.", 0xe74c3c)],
      components: [roleSelect(cid("adm_recrut_set"), "Choisir le rôle"), row(button(cid("adm_recrut_off"), "🗑 Aucun rôle", ButtonStyle.Danger), button(cid("adm"), "⬅ Retour"))]
    });
  },
  adm_recrut_set: (interaction) => runCommand(interaction, "jdr_notification_recrutement", { role: interaction.roles?.first() }),
  adm_recrut_off: (interaction) => runCommand(interaction, "jdr_notification_recrutement"),
  adm_perms: async (interaction) => {
    const { LIST, getPerms } = require("../utils/mjPerms");
    const on = await getPerms(interaction.guild.id);
    const menu = new StringSelectMenuBuilder().setCustomId(cid("adm_perms_set")).setPlaceholder("Permissions des MJ")
      .setMinValues(0).setMaxValues(LIST.length).addOptions(LIST.map(([value, label]) => ({ value, label, default: on.includes(value) })));
    return render(interaction, {
      embeds: [embed("🔑 Permissions des MJ", "Coche les droits des MJ dans la catégorie de leur JDR, puis ferme la liste : ils sont enregistrés et appliqués à tous les JDR.", 0xe74c3c)],
      components: [row(menu), row(button(cid("adm"), "⬅ Retour"))]
    });
  },
  adm_perms_set: async (interaction) => {
    if (!require("../utils/permissions").isAdmin(interaction)) return say(interaction, "⛔ Admin uniquement");
    await require("../utils/mjPerms").setPerms(interaction.guild.id, interaction.values);
    return runCommand(interaction, "jdr_mj_perms");
  },
  adm_cal_ch: (interaction) => runCommand(interaction, "jdr_calendrier_set", { salon: interaction.channels.first() }),
  adm_lst_ch: (interaction) => runCommand(interaction, "jdr_liste_send", { salon: interaction.channels.first() }),
  adm: overview,
  adm_type: (interaction) => typeScreen(interaction, interaction.values[0]),
  adm_radd: change("add"),
  adm_rdel: change("del"),
  adm_sync: (interaction) => runCommand(interaction, "jdr_acces_sync"),
  adm_forum: forumScreen,
  adm_forum_ch: (interaction) => runCommand(interaction, "jdr_forum_set", { salon: interaction.channels.first() }),
  adm_forum_sync: (interaction) => runCommand(interaction, "jdr_forum_sync"),
  adm_forum_off: (interaction) => runCommand(interaction, "jdr_forum_set", { retirer: true }),
  adm_msg: messageScreen,
  adm_msg_ch: (interaction) => interaction.showModal(
    modal(cid("adm_msg_m", interaction.channels.first().id), "Message du bot", [
      { id: "texte", label: "Message à envoyer", paragraph: true, max: 2000, placeholder: "Le texte envoyé par le bot (Markdown Discord accepté)" }
    ])
  ),
  adm_msg_m: (interaction, [channelId]) => runCommand(interaction, "jdr_message", {
    salon: interaction.guild.channels.cache.get(channelId),
    message: interaction.fields.getTextInputValue("texte")
  })
};

module.exports = { actions };
