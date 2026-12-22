const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { getCoMjs } = require("../../database/accessRepository");
const { canRunJdr } = require("../../utils/jdrRights");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_mj2_list")
    .setDescription("MJ principal et MJ secondaires d’un JDR")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");
      if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const ids = await getCoMjs(jdr.id);
      return interaction.editReply({
        content: `**${jdr.name}**\n🎙️ MJ principal : <@${jdr.ownerId}>\n🎙️ MJ secondaire(s) : ${ids.map(id => `<@${id}>`).join(" ") || "*aucun*"}`,
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la lecture des MJ");
    }
  }
};
