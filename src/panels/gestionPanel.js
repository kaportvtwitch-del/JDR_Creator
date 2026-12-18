const { getJdr } = require("../database/jdrRepository");
const {
  cid, button, row, embed, stringSelect, userSelect, roleSelect, channelSelect, modal,
  stash, unstash, render, say, runCommand, ButtonStyle
} = require("./panelCore");
const { pickerScreen } = require("./jdrPicker");
const { parisParts } = require("../utils/sessionUtils");
const { getStyles } = require("../utils/styles");
const { listStreamers } = require("../database/twitchRepository");
const { getGuildSettings } = require("../database/guildSettingsRepository");

// rôle actuellement notifié, formaté pour un embed
const roleLine = (id) => (id ? `<@&${id}>` : "*non défini*");

const back = (to = "ges") => row(button(cid(to), "⬅ Retour"));

const actions = {
  async ges(interaction) {
    return render(interaction, {
      embeds: [embed("🛠️ Panel Gestion", "Gestion des JDR, du calendrier et des listes", 0x3498db)],
      components: [
        row(
          button(cid("ges_create"), "➕ Créer un JDR", ButtonStyle.Success),
          button(cid("ges_list"), "📜 Liste des JDR", ButtonStyle.Primary),
          button(cid("ges_delete"), "🗑 Supprimer un JDR", ButtonStyle.Danger)
        ),
        row(
          button(cid("ges_sessions"), "🗓 Toutes les sessions"),
          button(cid("ges_cal"), "📅 Calendrier"),
          button(cid("ges_lst"), "📚 Liste par style"),
          button(cid("ges_cm"), "📣 Rôles CM")
        ),
        row(
          button(cid("ges_style"), "🎨 Styles"),
          button(cid("ges_gen"), "📢 Annonce générale"),
          button(cid("ges_tw"), "🎥 Twitch"),
          button(cid("ges_notif"), "🔔 Rôles notifiés")
        ),
        row(
          button(cid("ges_owner"), "👤 Propriétaire"),
          button(cid("ges_hist"), "📜 Historique"),
          button(cid("home"), "⬅ Retour")
        )
      ]
    });
  },

  // ---------- Créer un JDR : MJ principal -> nom ----------
  async ges_create(interaction) {
    return render(interaction, {
      embeds: [embed("➕ Créer un JDR", "Étape 1/2 : choisis le **MJ principal** 👇", 0x3498db)],
      components: [userSelect(cid("ges_create_user"), "MJ principal"), back()]
    });
  },

  async ges_create_user(interaction) {
    const owner = interaction.users.first();
    const token = stash(interaction.user.id, { owner });

    return interaction.showModal(
      modal(cid("ges_create_m", token), "Créer un JDR", [
        { id: "nom", label: "Nom du JDR", placeholder: "ex : chronomorphos", max: 50 }
      ])
    );
  },

  async ges_create_m(interaction, args) {
    const data = unstash(args[0], interaction.user.id);
    if (!data) return say(interaction, "⌛ Formulaire expiré, recommence depuis le panel");

    return runCommand(interaction, "jdr_create", {
      nom: interaction.fields.getTextInputValue("nom"),
      proprietaire: data.owner
    });
  },

  async ges_list(interaction) {
    return runCommand(interaction, "jdr_list");
  },

  // ---------- Supprimer un JDR (même confirmation que /jdr_list) ----------
  async ges_delete(interaction) {
    return pickerScreen(interaction, "del");
  },

  async ges_delete_pick(interaction) {
    const jdr = await getJdr(interaction.guild.id, interaction.values[0]);
    if (!jdr) return say(interaction, "❌ JDR introuvable");

    return render(interaction, {
      content: `Supprimer **${jdr.name}** ? Cette action est définitive.`,
      embeds: [],
      components: [
        row(
          button(`confirm_delete_${jdr.id}`, "✔ Oui", ButtonStyle.Danger),
          button("cancel_delete", "❌ Non")
        )
      ]
    });
  },

  async ges_delete_find(interaction) {
    return interaction.showModal(
      modal(cid("ges_delete_find_m"), "Rechercher un JDR", [{ id: "q", label: "Nom (ou début du nom)", max: 50 }])
    );
  },

  async ges_delete_find_m(interaction) {
    return pickerScreen(interaction, "del", interaction.fields.getTextInputValue("q"));
  },

  // ---------- Styles de JDR ----------
  async ges_style(interaction) {
    return render(interaction, {
      embeds: [embed("🎨 Styles de JDR", "Ajouter, supprimer ou consulter les styles proposés aux MJ.", 0x9b59b6)],
      components: [
        row(
          button(cid("ges_style_add"), "➕ Ajouter", ButtonStyle.Success),
          button(cid("ges_style_del"), "➖ Supprimer", ButtonStyle.Danger),
          button(cid("ges_style_list"), "📋 Liste", ButtonStyle.Primary)
        ),
        back()
      ]
    });
  },

  async ges_style_add(interaction) {
    return interaction.showModal(
      modal(cid("ges_style_add_m"), "Ajouter un style", [
        { id: "emote", label: "Émote (un seul émoji)", placeholder: "🏴‍☠️", max: 16 },
        { id: "nom", label: "Nom du style", placeholder: "Pirates", max: 30 }
      ])
    );
  },

  async ges_style_add_m(interaction) {
    return runCommand(interaction, "jdr_style_add", {
      emote: interaction.fields.getTextInputValue("emote"),
      nom: interaction.fields.getTextInputValue("nom")
    });
  },

  async ges_style_del(interaction) {
    const styles = await getStyles(interaction.guild.id);

    if (!styles.length) {
      return render(interaction, {
        embeds: [embed("➖ Supprimer un style", "❌ Aucun style à supprimer.", 0x9b59b6)],
        components: [back("ges_style")]
      });
    }

    return render(interaction, {
      embeds: [embed("➖ Supprimer un style", "Les JDR qui l’utilisent repasseront « sans style ».", 0x9b59b6)],
      components: [
        stringSelect(cid("ges_style_del_ok"), "Style à supprimer", styles.map(s => ({ label: `${s.emoji} ${s.label}`, value: s.key }))),
        back("ges_style")
      ]
    });
  },

  async ges_style_del_ok(interaction) {
    return runCommand(interaction, "jdr_style_delete", { nom: interaction.values[0] });
  },

  async ges_style_list(interaction) {
    return runCommand(interaction, "jdr_style_liste");
  },

  // ---------- Salon d'annonces général ----------
  async ges_gen(interaction) {
    const s = await getGuildSettings(interaction.guild.id);

    return render(interaction, {
      embeds: [embed(
        "📢 Salon d’annonces général",
        `Début de chaque session (« Session en cours ! ») et lives Twitch JDR.\n\n**Actuel** : ${s.generalChannelId ? `<#${s.generalChannelId}>` : "*non défini*"}`,
        0x3498db
      )],
      components: [channelSelect(cid("ges_gen_ok"), "Salon d’annonces général"), back()]
    });
  },

  async ges_gen_ok(interaction) {
    return runCommand(interaction, "jdr_annonce", { salon: interaction.channels.first() });
  },

  // ---------- Twitch ----------
  async ges_tw(interaction) {
    return render(interaction, {
      embeds: [embed("🎥 Surveillance Twitch", "Annonce les lives des streamers listés quand ils sont en catégorie JDR sur table avec le terme choisi.", 0x9146ff)],
      components: [
        row(
          button(cid("ges_tw_add"), "➕ Streamer", ButtonStyle.Success),
          button(cid("ges_tw_del"), "➖ Retirer", ButtonStyle.Danger),
          button(cid("ges_tw_list"), "📋 Liste", ButtonStyle.Primary),
          button(cid("ges_tw_term"), "🔎 Terme")
        ),
        back()
      ]
    });
  },

  async ges_tw_add(interaction) {
    return interaction.showModal(
      modal(cid("ges_tw_add_m"), "Ajouter un streamer", [
        { id: "streamer", label: "Pseudo ou lien de la chaîne Twitch", placeholder: "https://twitch.tv/pseudo", max: 100 }
      ])
    );
  },

  async ges_tw_add_m(interaction) {
    return runCommand(interaction, "jdr_twitch_add", { streamer: interaction.fields.getTextInputValue("streamer") });
  },

  async ges_tw_del(interaction) {
    const rows = await listStreamers(interaction.guild.id);

    if (!rows.length) {
      return render(interaction, {
        embeds: [embed("➖ Retirer un streamer", "❌ Aucun streamer surveillé.", 0x9146ff)],
        components: [back("ges_tw")]
      });
    }

    return render(interaction, {
      embeds: [embed("➖ Retirer un streamer", "Choisis le streamer à retirer 👇", 0x9146ff)],
      components: [
        stringSelect(cid("ges_tw_del_ok"), "Streamer", rows.map(r => ({ label: r.displayName, value: r.login }))),
        back("ges_tw")
      ]
    });
  },

  async ges_tw_del_ok(interaction) {
    return runCommand(interaction, "jdr_twitch_delete", { streamer: interaction.values[0] });
  },

  async ges_tw_list(interaction) {
    return runCommand(interaction, "jdr_twitch_liste");
  },

  async ges_tw_term(interaction) {
    const s = await getGuildSettings(interaction.guild.id);

    return interaction.showModal(
      modal(cid("ges_tw_term_m"), "Terme des lives JDR", [
        { id: "terme", label: "Terme (titre ou tags) — vide = désactiver", value: s.twitchTerm || "", required: false, max: 50 }
      ])
    );
  },

  async ges_tw_term_m(interaction) {
    const terme = interaction.fields.getTextInputValue("terme").trim();
    return runCommand(interaction, "jdr_twitch_terme", { terme: terme || "-" });
  },

  // ---------- Rôles notifiés (début de session / live Twitch) ----------
  async ges_notif(interaction) {
    const s = await getGuildSettings(interaction.guild.id);

    return render(interaction, {
      embeds: [embed(
        "🔔 Rôles notifiés",
        "Rôle mentionné dans les annonces du salon général.\n\n" +
        `🎲 **Début de session** : ${roleLine(s.sessionRoleId)}\n` +
        `🎥 **Live Twitch** : ${roleLine(s.twitchRoleId)}`,
        0xf1c40f
      )],
      components: [
        row(
          button(cid("ges_notif_se"), "🎲 Rôle session", ButtonStyle.Primary),
          button(cid("ges_notif_tw"), "🎥 Rôle Twitch", ButtonStyle.Primary)
        ),
        back()
      ]
    });
  },

  async ges_notif_se(interaction) {
    return render(interaction, {
      embeds: [embed("🎲 Rôle notifié — début de session", "Choisis le rôle à mentionner dans « Session en cours ! » 👇", 0xf1c40f)],
      components: [
        roleSelect(cid("ges_notif_se_ok"), "Rôle à notifier"),
        row(
          button(cid("ges_notif_se_rm"), "🔕 Retirer la mention", ButtonStyle.Danger),
          button(cid("ges_notif"), "⬅ Retour")
        )
      ]
    });
  },

  async ges_notif_se_ok(interaction) {
    return runCommand(interaction, "jdr_notification_session", { role: interaction.roles.first() });
  },

  async ges_notif_se_rm(interaction) {
    return runCommand(interaction, "jdr_notification_session", { retirer: true });
  },

  async ges_notif_tw(interaction) {
    return render(interaction, {
      embeds: [embed("🎥 Rôle notifié — live Twitch", "Choisis le rôle à mentionner dans l’annonce d’un live 👇", 0xf1c40f)],
      components: [
        roleSelect(cid("ges_notif_tw_ok"), "Rôle à notifier"),
        row(
          button(cid("ges_notif_tw_rm"), "🔕 Retirer la mention", ButtonStyle.Danger),
          button(cid("ges_notif"), "⬅ Retour")
        )
      ]
    });
  },

  async ges_notif_tw_ok(interaction) {
    return runCommand(interaction, "jdr_notification_twitch", { role: interaction.roles.first() });
  },

  async ges_notif_tw_rm(interaction) {
    return runCommand(interaction, "jdr_notification_twitch", { retirer: true });
  },

  // ---------- Changer le propriétaire ----------
  async ges_owner(interaction) {
    return pickerScreen(interaction, "own");
  },

  async ges_owner_pick(interaction) {
    const jdr = await getJdr(interaction.guild.id, interaction.values[0]);
    if (!jdr) return say(interaction, "❌ JDR introuvable");

    return render(interaction, {
      embeds: [embed("👤 Changer le propriétaire", `JDR **${jdr.name}** : choisis le nouveau MJ propriétaire 👇\nLe rôle MJ sera transféré.`, 0x3498db)],
      components: [userSelect(cid("ges_owner_ok", jdr.id), "Nouveau propriétaire"), back()]
    });
  },

  async ges_owner_ok(interaction, args) {
    return runCommand(interaction, "jdr_proprietaire", { jdr: args[0], nouveau: interaction.users.first() });
  },

  // ---------- Historique d'un JDR ----------
  async ges_hist(interaction) {
    return pickerScreen(interaction, "hist");
  },

  async ges_hist_pick(interaction) {
    const jdr = await getJdr(interaction.guild.id, interaction.values[0]);
    if (!jdr) return say(interaction, "❌ JDR introuvable");

    return interaction.showModal(
      modal(cid("ges_hist_m", jdr.id), "Historique des sessions", [
        { id: "annee", label: "Année", value: String(parisParts(Date.now()).y), max: 4 }
      ])
    );
  },

  async ges_hist_m(interaction, args) {
    const annee = parseInt(interaction.fields.getTextInputValue("annee"), 10);
    if (!(annee >= 2020 && annee <= 2100)) return say(interaction, "❌ Année invalide (2020-2100)");

    return runCommand(interaction, "jdr_historique", { jdr: args[0], annee });
  },

  async ges_sessions(interaction) {
    return runCommand(interaction, "jdr_session_list");
  },

  // ---------- Calendrier / liste ----------
  async ges_cal(interaction) {
    return render(interaction, {
      embeds: [embed("📅 Calendrier des sessions", "Choisis le salon où afficher le calendrier 👇", 0x3498db)],
      components: [channelSelect(cid("ges_cal_ok"), "Salon du calendrier"), back()]
    });
  },

  async ges_cal_ok(interaction) {
    return runCommand(interaction, "jdr_calendrier_set", { salon: interaction.channels.first() });
  },

  async ges_lst(interaction) {
    return render(interaction, {
      embeds: [embed("📚 Liste des JDR par style", "Choisis le salon où publier la liste 👇", 0x3498db)],
      components: [channelSelect(cid("ges_lst_ok"), "Salon de la liste"), back()]
    });
  },

  async ges_lst_ok(interaction) {
    return runCommand(interaction, "jdr_liste_send", { salon: interaction.channels.first() });
  },

  // ---------- Rôles CM ----------
  async ges_cm(interaction) {
    return render(interaction, {
      embeds: [embed("📣 Rôles CM", "Les CM ont un accès en lecture seule à la vue semaine.", 0xe67e22)],
      components: [
        row(
          button(cid("ges_cm_add"), "➕ Ajouter", ButtonStyle.Success),
          button(cid("ges_cm_del"), "➖ Retirer", ButtonStyle.Danger),
          button(cid("ges_cm_list"), "📋 Liste", ButtonStyle.Primary)
        ),
        back()
      ]
    });
  },

  async ges_cm_add(interaction) {
    return render(interaction, {
      embeds: [embed("➕ Ajouter un rôle CM", "Choisis le rôle 👇", 0xe67e22)],
      components: [roleSelect(cid("ges_cm_add_ok"), "Rôle CM"), back("ges_cm")]
    });
  },

  async ges_cm_add_ok(interaction) {
    return runCommand(interaction, "jdr_cm_add", { role: interaction.roles.first() });
  },

  async ges_cm_del(interaction) {
    return render(interaction, {
      embeds: [embed("➖ Retirer un rôle CM", "Choisis le rôle 👇", 0xe67e22)],
      components: [roleSelect(cid("ges_cm_del_ok"), "Rôle à retirer"), back("ges_cm")]
    });
  },

  async ges_cm_del_ok(interaction) {
    return runCommand(interaction, "jdr_cm_del", { role: interaction.roles.first() });
  },

  async ges_cm_list(interaction) {
    return runCommand(interaction, "jdr_cm_list");
  }
};

// Recherche par nom quand il y a plus de 25 JDR (modes « propriétaire » et « historique »)
for (const [key, mode] of [["owner", "own"], ["hist", "hist"]]) {
  actions[`ges_${key}_find`] = (interaction) =>
    interaction.showModal(
      modal(cid(`ges_${key}_find_m`), "Rechercher un JDR", [{ id: "q", label: "Nom (ou début du nom)", max: 50 }])
    );
  actions[`ges_${key}_find_m`] = (interaction) =>
    pickerScreen(interaction, mode, interaction.fields.getTextInputValue("q"));
}

module.exports = { actions };
