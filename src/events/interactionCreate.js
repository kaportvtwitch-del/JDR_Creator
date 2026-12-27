const { deleteJdrGroupRoles } = require("../utils/groupRoles");
const { refreshMjRole, jdrMjIds } = require("../utils/mjRole");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField,
  EmbedBuilder
} = require("discord.js");

const {
  getJdr,
  deleteJdr,
  getAllJdr
} = require("../database/jdrRepository");

const { getGuild } = require("../database/guildRepository");
const { isPanelId, handlePanelInteraction } = require("../panels/panelRouter");

// ==================================================
// HELPERS
// ==================================================
function isAdmin(member) {
  return member.permissions.has(PermissionsBitField.Flags.Administrator);
}

function isGestionnaire(member, guildData) {
  return guildData?.allowedRoles?.some(roleId =>
    member.roles.cache.has(roleId)
  );
}

function canGestion(member, guildData) {
  return isAdmin(member) || isGestionnaire(member, guildData);
}

// ==================================================
// SAFE REPLY SYSTEM (ANTI CRASH)
// ==================================================
async function safeReply(interaction, payload) {
  if (interaction.replied || interaction.deferred) {
    return interaction.followUp(payload);
  }
  return interaction.reply(payload);
}

// ==================================================
// MAIN
// ==================================================
module.exports = (client) => {

  client.on("interactionCreate", async (interaction) => {

    // ==================================================
    // PANEL (boutons, menus, formulaires)
    // ==================================================
    if (interaction.isButton() && interaction.customId.startsWith("presence:")) {
      return require("../utils/presence").handle(interaction);
    }

    if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith("recrut:")) {
      return require("../utils/recrutement").handle(interaction);
    }

    if (interaction.customId?.startsWith("journal:")) {
      return require("../utils/journal").handle(interaction);
    }

    if (interaction.isButton() && interaction.customId.startsWith("rolebtn:")) {
      return require("../utils/roleMessage").handle(interaction);
    }

    if (interaction.isButton() && interaction.customId.startsWith("sondage:")) {
      return require("../utils/sondage").handle(interaction);
    }

    if (isPanelId(interaction)) return handlePanelInteraction(interaction);

    // ==================================================
    // SLASH COMMANDS
    // ==================================================
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;

      try {
        await command.execute(interaction);
      } catch (err) {
        console.log(err);

        if (!interaction.replied && !interaction.deferred) {
          return interaction.reply({
            content: "❌ Erreur commande",
            ephemeral: true
          });
        }
      }
    }

    // ==================================================
    // AUTOCOMPLETE
    // ==================================================
    if (interaction.isAutocomplete()) {
      try {
        // commandes avec leur propre autocomplétion (styles, streamers…)
        const cmd = client.commands.get(interaction.commandName);
        if (cmd && typeof cmd.autocomplete === "function") return await cmd.autocomplete(interaction);

        const jdrs = await getAllJdr(interaction.guild.id);
        const focused = interaction.options.getFocused();

        return interaction.respond(
          jdrs
            .filter(j => j.name.toLowerCase().includes(focused.toLowerCase()))
            .slice(0, 25)
            .map(j => ({
              name: j.name,
              value: j.id
            }))
        );
      } catch (err) {
        console.log(err);
      }
    }

    // ==================================================
    // BUTTONS
    // ==================================================
    if (!interaction.isButton()) return;

    const id = interaction.customId;
    const guild = interaction.guild;
    const member = interaction.member;

    let guildData = null;
    try {
      guildData = await getGuild(guild.id);
    } catch (e) {
      console.log(e);
    }

    try {

      // ==================================================
      // DELETE FLOW (SAFE FIX)
      // ==================================================
      if (id.startsWith("delete_jdr_")) {

        if (!canGestion(member, guildData)) {
          return safeReply(interaction, {
            content: "⛔ Tu n’as pas la permission",
            ephemeral: true
          });
        }

        const jdrId = id.replace("delete_jdr_", "");
        const jdr = await getJdr(guild.id, jdrId);

        if (!jdr) {
          return safeReply(interaction, {
            content: "❌ JDR introuvable",
            ephemeral: true
          });
        }

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`confirm_delete_${jdrId}`).setStyle(ButtonStyle.Danger).setLabel("✔ Oui"),
          new ButtonBuilder().setCustomId("cancel_delete").setStyle(ButtonStyle.Secondary).setLabel("❌ Non")
        );

        return safeReply(interaction, {
          content: `Supprimer **${jdr.name}** ?`,
          components: [row],
          ephemeral: true
        });
      }

      if (id.startsWith("confirm_delete_")) {

        if (!canGestion(member, guildData)) {
          return safeReply(interaction, {
            content: "⛔ Tu n’as pas la permission",
            ephemeral: true
          });
        }

        const jdrId = id.replace("confirm_delete_", "");
        const jdr = await getJdr(guild.id, jdrId);

        if (!jdr) {
          return safeReply(interaction, {
            content: "❌ introuvable",
            ephemeral: true
          });
        }

        await interaction.deferUpdate();

        const concerned = await jdrMjIds(guild, jdr);

        const category = guild.channels.cache.get(jdr.categoryId);

        if (category) {
          for (const ch of category.children.cache.values()) {
            await ch.delete().catch(() => {});
          }
          await category.delete().catch(() => {});
        }

        guild.roles.cache.get(jdr.playersRoleId)?.delete().catch(() => {});
        guild.roles.cache.get(jdr.mjRoleId)?.delete().catch(() => {});

        // rôles des groupes du JDR (avant la purge des groupes en base)
        await deleteJdrGroupRoles(guild, jdr.id);

        await deleteJdr(guild.id, jdrId);
        for (const uid of concerned) await refreshMjRole(guild, uid);

        return interaction.editReply({
          content: "🗑️ JDR supprimé",
          components: []
        });
      }

      if (id === "cancel_delete") {
        return interaction.update({
          content: "❌ annulé",
          components: []
        });
      }

      // ==================================================
      // FALLBACK SAFE (IMPORTANT FIX)
      // ==================================================
      console.log("⚠️ BUTTON NON GÉRÉ :", id);

      return safeReply(interaction, {
        content: "⚠️ Action non disponible",
        ephemeral: true
      });

    } catch (err) {
      console.log(err);

      if (!interaction.replied && !interaction.deferred) {
        return interaction.reply({
          content: "❌ Erreur interaction",
          ephemeral: true
        });
      }
    }
  });
};