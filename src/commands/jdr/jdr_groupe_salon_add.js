const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { ensureGroupChannels } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_salon_add")
    .setDescription("Créer (ou recréer) les salons privés d’un groupe : texte et/ou vocal")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe").setRequired(true).setAutocomplete(true))
    .addBooleanOption(o => o.setName("salon_texte").setDescription("Créer le salon texte (oui par défaut)"))
    .addBooleanOption(o => o.setName("salon_vocal").setDescription("Créer le salon vocal (oui par défaut)")),

  autocomplete: makeAutocomplete(),

  async execute(interaction) {
    if (!interaction.guild) {
      return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const jdr = await getJdr(interaction.guild.id, interaction.options.getString("jdr"));
      if (!jdr) return interaction.editReply("❌ JDR introuvable");

      if (!(await canRunJdr(interaction, jdr))) return interaction.editReply("⛔ Tu n’es pas MJ de ce JDR");

      const { group } = await resolveGroup(jdr.id, interaction.options.getString("groupe"));
      if (!group) return interaction.editReply("❌ Groupe introuvable dans ce JDR");

      const wanted = {
        text: interaction.options.getBoolean("salon_texte") !== false,
        voice: interaction.options.getBoolean("salon_vocal") !== false
      };
      if (!wanted.text && !wanted.voice) return interaction.editReply("❌ Coche au moins un salon (texte ou vocal)");

      const r = await ensureGroupChannels(interaction.guild, jdr, group, wanted);

      if (r.error === "role") return interaction.editReply("❌ Rôle du groupe introuvable et impossible à créer : le bot a-t-il « Gérer les rôles » ?");
      if (r.error === "category") return interaction.editReply("❌ Catégorie du JDR introuvable");
      if (r.error) return interaction.editReply("❌ Salons non créés : vérifie les permissions du bot (« Gérer les salons »)");

      return interaction.editReply({
        content: (r.created ? `✅ Salon(s) de **${group.name}** créé(s) : ` : `ℹ️ **${group.name}** a déjà : `) +
          [r.text, r.voice].filter(Boolean).map(c => `<#${c.id}>`).join(" et "),
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la création des salons du groupe");
    }
  }
};
