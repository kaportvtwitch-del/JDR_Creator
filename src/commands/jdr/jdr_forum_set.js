const { SlashCommandBuilder, ChannelType, PermissionFlagsBits: P } = require("discord.js");
const { isAdmin } = require("../../utils/permissions");
const { getGuildSettings, setForumChannel } = require("../../database/guildSettingsRepository");
const { syncAllPosts, removeAllPosts } = require("../../utils/forum");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("jdr_forum_set")
    .setDescription("Salon forum des JDR : un sujet par JDR, avec des tags liés à ses statuts (admin)")
    .addChannelOption(o =>
      o.setName("salon").setDescription("Salon forum (sans option : affiche le forum actuel)")
        .addChannelTypes(ChannelType.GuildForum))
    .addBooleanOption(o =>
      o.setName("retirer").setDescription("Ne plus utiliser de forum (supprime les sujets créés par le bot)")),

  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content: "❌ Commande utilisable sur un serveur uniquement", ephemeral: true });
    if (!isAdmin(interaction)) return interaction.reply({ content: "⛔ Admin uniquement", ephemeral: true });

    await interaction.deferReply({ ephemeral: true });

    try {
      const guild = interaction.guild;
      const { forumChannelId } = await getGuildSettings(guild.id);
      const picked = interaction.options.getChannel("salon");
      const remove = interaction.options.getBoolean("retirer");

      if (remove) {
        if (!forumChannelId) return interaction.editReply("ℹ️ Aucun forum n'est défini");
        const n = await removeAllPosts(guild);
        await setForumChannel(guild.id, null);
        return interaction.editReply(`✅ Forum retiré (${n} sujet(s) supprimé(s))`);
      }

      if (!picked) {
        return interaction.editReply(forumChannelId
          ? `📚 Forum des JDR : <#${forumChannelId}>`
          : "❌ Aucun forum défini : choisis un salon forum avec l'option `salon`");
      }

      const forum = await guild.channels.fetch(picked.id).catch(() => null);
      if (!forum || forum.type !== ChannelType.GuildForum) return interaction.editReply("❌ Ce salon n'est pas un forum");

      const perms = forum.permissionsFor(guild.members.me);
      if (!perms?.has(P.ViewChannel) || !perms.has(P.SendMessages)) {
        return interaction.editReply(`❌ Le bot ne peut pas créer de sujets dans <#${forum.id}> : vérifie ses permissions`);
      }

      // nouveau forum => les anciens sujets sont supprimés, puis recréés dans le nouveau
      let moved = "";
      if (forumChannelId && forumChannelId !== forum.id) {
        moved = `\n🗑️ ${await removeAllPosts(guild)} ancien(s) sujet(s) supprimé(s)`;
      }

      await setForumChannel(guild.id, forum.id);
      const r = await syncAllPosts(guild);

      return interaction.editReply(
        `✅ Forum des JDR : <#${forum.id}>${moved}\n` +
        `📚 ${r.created} sujet(s) créé(s), ${r.updated} mis à jour` +
        (r.failed ? `\n⚠️ ${r.failed} en échec : le bot doit pouvoir créer des sujets et gérer les tags (« Gérer les salons »)` : "")
      );
    } catch (err) {
      console.log(err);
      return interaction.editReply("❌ Erreur lors de la configuration du forum");
    }
  }
};
