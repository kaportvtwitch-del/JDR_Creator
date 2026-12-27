const { SlashCommandBuilder } = require("discord.js");
const { removeJdr } = require("../../utils/deleteJdr");
const { getJdr } = require("../../database/jdrRepository");
const { isAllowed } = require("../../utils/permissions");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_delete")
    .setDescription("Supprimer un JDR (Discord + DB)")
    .addStringOption(o =>
      o.setName("id")
        .setDescription("ID du JDR (category ID)")
        .setRequired(true)
    ),

  async execute(interaction) {
    if (!(await isAllowed(interaction))) {
      return interaction.reply({
        content: "⛔ Tu n’as pas la permission",
        ephemeral: true
      });
    }

    const id = interaction.options.getString("id");
    const guild = interaction.guild;

    const jdr = await getJdr(guild.id, id);

    if (!jdr) {
      return interaction.reply({
        content: "❌ JDR introuvable",
        ephemeral: true
      });
    }

    // la suppression peut dépasser les 3 s accordées par Discord
    await interaction.deferReply({ ephemeral: true });

    try {
      const mjWarning = await removeJdr(guild, jdr);

      return interaction.editReply(`🗑️ JDR **${jdr.name}** supprimé (Discord + DB)${mjWarning}`);

    } catch (err) {
      console.log(err);

      return interaction.editReply("❌ Erreur lors de la suppression complète");
    }
  }
};