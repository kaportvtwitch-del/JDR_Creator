const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { isAllowed } = require("../../utils/permissions");
const { getListMessage, setListMessage } = require("../../database/profileRepository");
const { updateJdrList } = require("../../utils/jdrList");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_liste_send")
    .setDescription("Publie la liste des JDR (par style) dans un salon, mise à jour automatique")
    .addChannelOption(o =>
      o.setName("salon")
        .setDescription("Salon où publier la liste")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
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
      const guild = interaction.guild;
      const channel = interaction.options.getChannel("salon");
      const old = await getListMessage(guild.id);

      // changement de salon : on retire l'ancienne liste pour éviter les doublons
      if (old && old.channelId !== channel.id) {
        const oldChannel = await guild.channels.fetch(old.channelId).catch(() => null);
        if (oldChannel) {
          for (const id of old.messageIds) {
            const m = await oldChannel.messages.fetch(id).catch(() => null);
            if (m) await m.delete().catch(() => {});
          }
        }
        await setListMessage(guild.id, channel.id, []);
      } else if (!old) {
        await setListMessage(guild.id, channel.id, []);
      }

      const ok = await updateJdrList(interaction.client, guild.id, { force: true });

      if (!ok) {
        return interaction.editReply(
          `⚠️ Salon enregistré (<#${channel.id}>) mais la liste n’a pas pu être publiée. ` +
          "Vérifie que le bot peut voir le salon, y écrire et envoyer des intégrations."
        );
      }

      return interaction.editReply(
        `✅ Liste des JDR publiée dans <#${channel.id}>. Elle se met à jour automatiquement ` +
        "(création, suppression ou modification d’un JDR, en moins d’une minute)."
      );

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la publication de la liste");
    }
  }
};
