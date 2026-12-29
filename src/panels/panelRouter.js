const { isAdmin, isAllowed } = require("../utils/permissions");
const { canViewWeek } = require("../utils/sessionUtils");
const { unstash, runCommand, say } = require("./panelCore");

const main = require("./mainPanel");
const player = require("./playerPanel");
const admin = require("./adminPanel");
const gestion = require("./gestionPanel");
const eventPanel = require("./eventPanel");
const cm = require("./cmPanel");
const mj = require("./mjPanel");

const actions = {
  ...main.actions,
  ...player.actions,
  ...admin.actions,
  ...gestion.actions,
  ...eventPanel.actions,
  ...cm.actions,
  ...mj.actions,

  // « Valider quand même » après un conflit de créneau
  async force(interaction, args) {
    const data = unstash(args[0], interaction.user.id);
    if (!data) return say(interaction, "⌛ Confirmation expirée, recommence depuis le panel");

    return runCommand(interaction, data.name, data.values, data.opts);
  }
};

// Anciens boutons de l'ébauche => nouveau panel
const LEGACY = { panel_admin: "adm", panel_gestion: "ges", panel_mj: "mj", back_panel: "home" };

function isPanelId(interaction) {
  const id = interaction.customId;
  return typeof id === "string" && (id.startsWith("pnl:") || Object.prototype.hasOwnProperty.call(LEGACY, id));
}

// Première barrière (les commandes et le panel MJ revérifient ensuite)
async function gate(interaction, action) {
  if (action === "adm" || action.startsWith("adm_")) {
    return isAdmin(interaction) ? null : "⛔ Admin uniquement";
  }
  if (action === "ges" || action.startsWith("ges_")) {
    return (await isAllowed(interaction)) ? null : "⛔ Tu n’as pas la permission";
  }
  if (action === "sem" || action.startsWith("sem_")) {
    return (await canViewWeek(interaction)) ? null : "⛔ Réservé aux gestionnaires et aux CM";
  }
  return null;
}

async function handlePanelInteraction(interaction) {
  try {
    if (!interaction.guild) return say(interaction, "❌ Utilisable sur un serveur uniquement");

    const raw = interaction.customId;
    const parts = raw.startsWith("pnl:") ? raw.split(":").slice(1) : [LEGACY[raw]];
    const [action, ...args] = parts;

    const fn = actions[action];
    if (!fn) return say(interaction, "⚠️ Action non disponible");

    const denied = await gate(interaction, action);
    if (denied) return say(interaction, denied);

    return await fn(interaction, args);

  } catch (err) {
    console.log("[PANEL] erreur :", err);
    try {
      await say(interaction, "❌ Erreur du panel");
    } catch {}
  }
}

module.exports = { isPanelId, handlePanelInteraction, actions };
