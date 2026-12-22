const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { canManageJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { ensureGroupChannels } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_salon_add")
    .setDescription("Créer (ou recréer) les salons privés d’un groupe : texte + vocal")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe").setRequired(true).setAutocomplete(true)),

  autocomplete: makeAutocomplete(),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canManageJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const { group } = await resolveGroup(jdr.id, interaction.options.getString("groupe"));
      if (!group) return interaction.editReply("❌ Groupe introuvable dans ce JDR");

      const r = await ensureGroupChannels(interaction.guild, jdr, group);

      if (r.error === "role") return interaction.editReply("❌ Rôle du groupe introuvable et impossible à créer : le bot a-t-il « Gérer les rôles » ?");
      if (r.error === "category") return interaction.editReply("❌ Catégorie du JDR introuvable");
      if (r.error) return interaction.editReply("❌ Salons non créés : vérifie les permissions du bot (« Gérer les salons »)");

      return interaction.editReply({
        content: r.created
          ? `✅ Salons privés de **${group.name}** créés : <#${r.text.id}> et <#${r.voice.id}>`
          : `ℹ️ **${group.name}** a déjà ses salons : <#${r.text.id}> et <#${r.voice.id}>`,
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la création des salons du groupe");
    }
  }
};
