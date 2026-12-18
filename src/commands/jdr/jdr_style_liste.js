const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { getAllJdr } = require("../../database/jdrRepository");
const { getProfilesByGuild } = require("../../database/profileRepository");
const { getStyles } = require("../../utils/styles");
const { NO_STYLE } = require("../../config/styleDefaults");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_style_liste")
    .setDescription("Liste des styles de JDR disponibles"),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    try {
      const gid = interaction.guild.id;
      const [styles, jdrs, profiles] = await Promise.all([getStyles(gid), getAllJdr(gid), getProfilesByGuild(gid)]);

      const counts = new Map();
      for (const j of jdrs) {
        const key = profiles.get(j.id)?.style;
        const k = styles.some(s => s.key === key) ? key : "none";
        counts.set(k, (counts.get(k) || 0) + 1);
      }

      const line = (emoji, label, n) => `${emoji} **${label}** — ${n || 0} JDR`;
      const lines = styles.map(s => line(s.emoji, s.label, counts.get(s.key)));
      lines.push(line(NO_STYLE.emoji, `${NO_STYLE.label} (par défaut)`, counts.get("none")));

      return interaction.reply({
        embeds: [new EmbedBuilder().setTitle("🎨 Styles de JDR").setColor(0x9b59b6).setDescription(lines.join("\n"))
          .setFooter({ text: `${styles.length} style(s)` })],
        ephemeral: true
      });
    } catch (err) {
      console.log(err);
      return interaction.reply({ content: "❌ Erreur lors de la lecture des styles", ephemeral: true });
    }
  }
};
