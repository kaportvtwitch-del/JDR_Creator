const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { setReminderEnabled } = require("../../database/sessionRepository");
const { canManageJdr, resolveAnnounceChannel } = require("../../utils/sessionUtils");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_rappel")
    .setDescription("Active ou désactive les rappels automatiques (24h et 1h avant chaque session)")
    .addStringOption(o =>
      o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true)
    )
    .addStringOption(o =>
      o.setName("etat")
        .setDescription("ON ou OFF")
        .setRequired(true)
        .addChoices({ name: "ON", value: "on" }, { name: "OFF", value: "off" })
    ),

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

      const enabled = interaction.options.getString("etat") === "on";
      await setReminderEnabled(guild.id, jdr.id, enabled);

      if (!enabled) {
        return interaction.editReply(`🔕 Rappels **désactivés** pour **${jdr.name}**`);
      }

      let reply =
        `🔔 Rappels **activés** pour **${jdr.name}** : un message avec mention des joueurs ` +
        "sera envoyé 24h puis 1h avant chaque session.";

      const channel = await resolveAnnounceChannel(guild, jdr);
      if (!channel) {
        reply += "\n⚠️ Salon d’annonces introuvable : utilise `/jdr_annonce_salon` pour le définir.";
      } else {
        reply += `\n📢 Salon utilisé : <#${channel.id}>`;
      }

      return interaction.editReply(reply);

    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors du changement d’état des rappels");
    }
  }
};
