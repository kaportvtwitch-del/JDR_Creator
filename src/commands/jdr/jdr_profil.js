const { SlashCommandBuilder } = require("discord.js");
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
    .setDescription("Définir le style et la description de ton JDR (sans option : affiche l'actuel)")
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

      if (style === null && description === null) {
        const p = await getProfile(jdr.id);
        return interaction.editReply(
          `📖 **${jdr.name}**\n` +
          `Style : ${label(p?.style)}\n` +
          `Description : ${p?.description ? p.description : "*aucune*"}`
        );
      }

      await setProfile(guild.id, jdr.id, { style, description });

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

      const p = await getProfile(jdr.id);

      return interaction.editReply(
        `✅ Profil de **${jdr.name}** mis à jour\n` +
        `Style : ${label(p?.style)}\n` +
        `Description : ${p?.description ? p.description : "*aucune*"}` +
        renameNote
      );

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la mise à jour du profil");
    }
  }
};
