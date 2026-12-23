const { SlashCommandBuilder } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { addStyle } = require("../../utils/styles");
const { syncForumTags, tagNote } = require("../../utils/forum");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_style_add")
    .setDescription("Ajoute un style de JDR (émote + nom)")
    .addStringOption(o =>
      o.setName("emote").setDescription("Un émoji standard, ex : 🏴‍☠️").setRequired(true).setMaxLength(16)
    )
    .addStringOption(o =>
      o.setName("nom").setDescription("Nom du style (2 à 20 caractères)").setRequired(true).setMaxLength(20)
    ),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }
    if (!(await isAllowed(interaction))) {
      return interaction.reply({ content: "⛔ Tu n’as pas la permission", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const r = await addStyle(
        interaction.guild.id,
        interaction.options.getString("emote"),
        interaction.options.getString("nom")
      );

      if (!r.ok) return interaction.editReply(r.error);

      const tags = await syncForumTags(interaction.guild);

      return interaction.editReply(
        `✅ Style ajouté : ${r.style.emoji} **${r.style.label}**\nIl est disponible dans \`/jdr_profil\` et dans le panel.` + tagNote(tags)
      );
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de l’ajout du style");
    }
  }
};
