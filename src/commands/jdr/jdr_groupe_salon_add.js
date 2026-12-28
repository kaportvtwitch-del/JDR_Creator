const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { canRunJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete, resolveGroup } = require("../../utils/groups");
const { createGroupSpaces, wantedSpaces } = require("../../utils/groupRoles");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_salon_add")
    .setDescription("Créer (ou recréer) les salons privés d’un groupe : texte, vocal, fil")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("groupe").setDescription("Groupe").setRequired(true).setAutocomplete(true))
    .addBooleanOption(o => o.setName("salon_texte").setDescription("Créer le salon texte (oui par défaut, sauf si un fil est choisi)"))
    .addBooleanOption(o => o.setName("salon_vocal").setDescription("Créer le salon vocal (oui par défaut)"))
    .addBooleanOption(o => o.setName("fil").setDescription("Créer un fil privé dans le salon général du JDR (non par défaut ; remplace le salon texte)")),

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

      const wanted = wantedSpaces(interaction.options);
      if (!wanted.text && !wanted.voice && !wanted.thread) return interaction.editReply("❌ Coche au moins un choix (texte, vocal ou fil)");

      const { made, kept, errors } = await createGroupSpaces(interaction.guild, jdr, group, wanted);
      const lines = [];
      if (made.length) lines.push(`✅ Créé pour **${group.name}** : ${made.join(" · ")}`);
      if (kept.length) lines.push(`ℹ️ **${group.name}** a déjà : ${kept.join(" · ")}`);
      for (const e of errors) lines.push(`${made.length || kept.length ? "⚠️" : "❌"} ${e}`);

      return interaction.editReply({ content: lines.join("\n"), allowedMentions: { parse: [] } });
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la création des salons du groupe");
    }
  }
};
