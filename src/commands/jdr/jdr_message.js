const { SlashCommandBuilder, ChannelType, PermissionFlagsBits: P } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_message")
    .setDescription("Envoyer un message avec le bot dans un salon (admin)")
    .addChannelOption(o =>
      o.setName("salon").setDescription("Salon où envoyer le message")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
    .addStringOption(o =>
      o.setName("message").setDescription("Texte du message (\\n = retour à la ligne)").setRequired(true).setMaxLength(2000)),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const picked = interaction.options.getChannel("salon");
      const channel = picked && guild.channels.cache.get(picked.id);
      if (!channel || !channel.isTextBased() || channel.isThread()) return interaction.editReply("❌ Salon introuvable ou non textuel");

      const text = String(interaction.options.getString("message") || "").replace(/\\n/g, "\n").trim();
      if (!text) return interaction.editReply("❌ Le message est vide");
      if (text.length > 2000) return interaction.editReply(`❌ Message trop long (${text.length} / 2000 caractères)`);

      const perms = channel.permissionsFor(guild.members.me);
      if (!perms?.has(P.ViewChannel) || !perms.has(P.SendMessages)) {
        return interaction.editReply(`❌ Le bot ne peut pas écrire dans <#${channel.id}> : vérifie ses permissions sur ce salon`);
      }

      // les mentions de personnes et de rôles fonctionnent ; @everyone / @here restent du simple texte
      const sent = await channel.send({ content: text, allowedMentions: { parse: ["users", "roles"] } });

      console.log(`[MESSAGE] ${interaction.user?.id} a fait écrire le bot dans #${channel.name} (${guild.id})`);
      return interaction.editReply({ content: `✅ Message envoyé dans <#${channel.id}>\n${sent.url}`, allowedMentions: { parse: [] } });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Impossible d’envoyer le message");
    }
  }
};
