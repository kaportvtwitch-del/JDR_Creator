const { SlashCommandBuilder } = require("discord.js");
const { STATUS, RECRUIT, STATUS_CHOICES, RECRUIT_CHOICES, parseChoice, statusText, recruitText } = require("../../utils/jdrStatus");
const { syncJdrPost, syncNote: forumNote } = require("../../utils/forum");
const { getJdr } = require("../../database/jdrRepository");
const { getProfile, setProfile } = require("../../database/profileRepository");
const { canManageJdr } = require("../../utils/sessionUtils");
const { updateJdrList } = require("../../utils/jdrList");
const { applyCategoryName } = require("../../utils/categoryName");
const { getStyles, findStyle } = require("../../utils/styles");
const { respondJdr, respondStyles } = require("../../utils/autocomplete");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_profil")
    .setDescription("Définir le style, la description et les statuts de ton JDR (sans option : affiche l'actuel)")
    .addStringOption(o =>
      o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)
    )
    .addStringOption(o =>
      o.setName("style").setDescription("Style du JDR (liste : /jdr_style_liste)").setAutocomplete(true)
    )
    .addStringOption(o =>
      o.setName("description")
        .setDescription("Descriptif du JDR (400 caractères max, « - » pour effacer)")
        .setMaxLength(400)
    )
    .addStringOption(o =>
      o.setName("statut").setDescription("Statut du JDR : en cours ou à venir").addChoices(...STATUS_CHOICES)
    )
    .addStringOption(o =>
      o.setName("recrutement").setDescription("Recrutement : ouvert ou fermé").addChoices(...RECRUIT_CHOICES)
    ),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    return focused.name === "style" ? respondStyles(interaction, { withNone: true }) : respondJdr(interaction);
  },

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const jdr = await getJdr(guild.id, interaction.options.getString("jdr"));

      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canManageJdr(interaction, jdr))) {
        return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");
      }

      const styles = await getStyles(guild.id);
      const label = (key) => {
        const s = styles.find(x => x.key === key);
        return s ? `${s.emoji} ${s.label}` : "*non défini*";
      };

      const styleInput = interaction.options.getString("style");
      let description = interaction.options.getString("description");

      if (description !== null) {
        description = description.trim() === "-" ? "" : description.replace(/\\n/g, "\n").trim();
      }

      // style : clé ou nom d'un style existant, « none » pour retirer le style
      let style = null;
      if (styleInput !== null) {
        if (["none", "aucun", "aucun style"].includes(styleInput.trim().toLowerCase())) {
          style = "";
        } else {
          const found = findStyle(styles, styleInput);
          if (!found) return interaction.editReply("❌ Style inconnu : choisis-en un dans la liste (voir `/jdr_style_liste`)");
          style = found.key;
        }
      }

      const status = parseChoice(STATUS, interaction.options.getString("statut"));
      const recruitment = parseChoice(RECRUIT, interaction.options.getString("recrutement"));

      const summary = (p) =>
        `Style : ${label(p?.style)}\n` +
        `Statut : ${statusText(p) || "*non défini*"}\n` +
        `Recrutement : ${recruitText(p) || "*non défini*"}\n` +
        `Description : ${p?.description ? p.description : "*aucune*"}`;

      if (style === null && description === null && status === null && recruitment === null) {
        return interaction.editReply(`📖 **${jdr.name}**\n${summary(await getProfile(jdr.id))}`);
      }

      await setProfile(guild.id, jdr.id, { style, description, status, recruitment });

      // nouveau style => nouvelle émote dans le nom de la catégorie
      let renameNote = "";
      if (style !== null) {
        const r = await applyCategoryName(guild, jdr);
        if (r.ok && r.changed) renameNote = "\n🏷️ Nom de la catégorie mis à jour";
        else if (!r.ok && r.reason !== "introuvable") {
          renameNote = "\n⚠️ Catégorie non renommée (Discord limite à 2 renommages / 10 min) : réessaie plus tard";
        }
      }

      await updateJdrList(interaction.client, guild.id);

      // sujet du forum des JDR (tags liés aux statuts)
      const post = await syncJdrPost(guild, jdr);

      return interaction.editReply(
        `✅ Profil de **${jdr.name}** mis à jour\n${summary(await getProfile(jdr.id))}` +
        renameNote + forumNote(post)
      );

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la mise à jour du profil");
    }
  }
};

// fiche du forum (places, recrutement) à jour après la commande
module.exports.execute = require("../../utils/recrutement").after(module.exports.execute);
