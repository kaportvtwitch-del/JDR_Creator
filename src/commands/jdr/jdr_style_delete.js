const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { isAllowed } = require("../../utils/permissions");
const { removeStyle } = require("../../utils/styles");
const { syncForumTags, syncJdrPost, tagNote } = require("../../utils/forum");
const { applyCategoryName } = require("../../utils/categoryName");
const { updateJdrList } = require("../../utils/jdrList");
const { respondStyles } = require("../../utils/autocomplete");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_style_delete")
    .setDescription("Supprime un style de JDR")
    .addStringOption(o =>
      o.setName("nom").setDescription("Style à supprimer").setRequired(true).setAutocomplete(true)
    ),

  async autocomplete(interaction) {
    return respondStyles(interaction);
  },

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const r = await removeStyle(guild.id, interaction.options.getString("nom"));
      if (!r.ok) return interaction.editReply(r.error);

      // les JDR qui avaient ce style repassent « sans style » : leur catégorie reprend l'émote par défaut
      for (const id of r.jdrIds) {
        const jdr = await getJdr(guild.id, id);
        if (!jdr) continue;
        await applyCategoryName(guild, jdr);
        await syncJdrPost(guild, jdr);
      }
      await updateJdrList(interaction.client, guild.id);
      const tags = await syncForumTags(guild, [r.style.label]);

      return interaction.editReply(
        `🗑️ Style ${r.style.emoji} **${r.style.label}** supprimé` +
        (r.jdrIds.length ? `\n${r.jdrIds.length} JDR repassent « sans style ».` : "") +
        tagNote(tags)
      );
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la suppression du style");
    }
  }
};
