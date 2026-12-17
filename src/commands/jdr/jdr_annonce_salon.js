const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { setAnnounceChannel } = require("../../database/sessionRepository");
const { canManageJdr } = require("../../utils/sessionUtils");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_annonce_salon")
    .setDescription("Définit le salon où partent les annonces et rappels d'un JDR")
    .addStringOption(o =>
      o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)
    )
    .addChannelOption(o =>
      o.setName("salon")
        .setDescription("Salon d'annonces")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));

      if (!jdr) {
        return interaction.reply({ content: "❌ JDR introuvable", ephemeral: true });
      }

      if (!(await canManageJdr(interaction, jdr))) {
        return interaction.reply({ content: "⛔ Tu n’es pas MJ de ce JDR", ephemeral: true });
      }

      const channel = interaction.options.getChannel("salon");
      await setAnnounceChannel(interaction.guild.id, jdr.id, channel.id);

      return interaction.reply({
        content: `✅ Les annonces et rappels de **${jdr.name}** partiront dans <#${channel.id}>`,
        ephemeral: true
      });

    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la configuration du salon", ephemeral: true });
    }
  }
};
