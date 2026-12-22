const { SlashCommandBuilder } = require("discord.js");
const { getJdr } = require("../../database/jdrRepository");
const { listGroups, createGroup, MAX_GROUPS } = require("../../database/groupRepository");
const { canManageJdr } = require("../../utils/sessionUtils");
const { makeAutocomplete } = require("../../utils/groups");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_groupe_add")
    .setDescription("Créer un groupe de joueurs dans un JDR (ex : deux campagnes en parallèle)")
    .addStringOption(o => o.setName("jdr").setDescription("JDR concerné").setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName("nom").setDescription("Nom du groupe").setRequired(true).setMaxLength(50)),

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

      const name = interaction.options.getString("nom").trim();
      if (!name) return interaction.editReply("❌ Nom de groupe vide");

      const groups = await listGroups(jdr.id);
      if (groups.length >= MAX_GROUPS) return interaction.editReply(`❌ ${MAX_GROUPS} groupes maximum par JDR`);
      if (groups.some(g => g.name.toLowerCase() === name.toLowerCase())) {
        return interaction.editReply(`❌ Un groupe **${name}** existe déjà dans **${jdr.name}**`);
      }

      await createGroup(interaction.guild.id, jdr.id, name);

      return interaction.editReply(
        `✅ Groupe **${name}** créé dans **${jdr.name}**\n` +
        "👥 Ajoute-y des joueurs avec `/jdr_groupe_joueur_add` (ils doivent déjà être joueurs du JDR)"
      );
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la création du groupe");
    }
  }
};
