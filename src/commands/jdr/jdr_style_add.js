const { SlashCommandBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { addStyle } = require("../../utils/styles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_style_add")
    .setDescription("Ajoute un style de JDR (émote + nom)")
    .addStringOption(o =>
      o.setName("emote").setDescription("Un émoji standard, ex : 🏴‍☠️").setRequired(true).setMaxLength(16)
    )
    .addStringOption(o =>
      o.setName("nom").setDescription("Nom du style (2 à 30 caractères)").setRequired(true).setMaxLength(30)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    try {
      const r = await addStyle(
        interaction.guild.id,
        interaction.options.getString("emote"),
        interaction.options.getString("nom")
      );

      if (!r.ok) return interaction.reply({ content: r.error, ephemeral: true });

      return interaction.reply({
        content: `✅ Style ajouté : ${r.style.emoji} **${r.style.label}**\nIl est disponible dans \`/jdr_profil\` et dans le panel.`,
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de l’ajout du style", ephemeral: true });
    }
  }
};
