const { parisParts, isoWeekOf } = require("../utils/sessionUtils");
const { cid, button, row, embed, modal, render, say, runCommand, ButtonStyle } = require("./panelCore");

function weekWithOffset(offset) {
  const p = parisParts(Date.now());
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d + offset * 7));
  return isoWeekOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

const runWeek = (interaction, offset) => {
  const w = weekWithOffset(offset);
  return runCommand(interaction, "jdr_session_semaine", { semaine: w.week, annee: w.year });
};

const actions = {
  async sem(interaction) {
    return render(interaction, {
      embeds: [embed("📣 Sessions de la semaine", "Les sessions de tous les JDR, avec leurs descriptifs (pratique pour les annonces).", 0xe67e22)],
      components: [
        row(
          button(cid("sem_prev"), "⬅ Précédente"),
          button(cid("sem_this"), "📅 Cette semaine", ButtonStyle.Primary),
          button(cid("sem_next"), "Prochaine ➡")
        ),
        row(
          button(cid("sem_pick"), "🔢 Choisir une semaine"),
          button(cid("home"), "⬅ Retour")
        )
      ]
    });
  },

  async sem_this(interaction) { return runWeek(interaction, 0); },
  async sem_next(interaction) { return runWeek(interaction, 1); },
  async sem_prev(interaction) { return runWeek(interaction, -1); },

  async sem_pick(interaction) {
    const cur = weekWithOffset(0);
    return interaction.showModal(
      modal(cid("sem_pick_m"), "Choisir une semaine", [
        { id: "semaine", label: "Numéro de semaine (1 à 53)", placeholder: String(cur.week), max: 2 },
        { id: "annee", label: "Année (facultatif)", placeholder: String(cur.year), required: false, max: 4 }
      ])
    );
  },

  async sem_pick_m(interaction) {
    const semaine = parseInt(interaction.fields.getTextInputValue("semaine"), 10);
    const anneeRaw = (interaction.fields.getTextInputValue("annee") || "").trim();
    const annee = anneeRaw ? parseInt(anneeRaw, 10) : null;

    if (!(semaine >= 1 && semaine <= 53) || (annee !== null && !(annee >= 2024 && annee <= 2100))) {
      return say(interaction, "❌ Semaine (1-53) ou année (2024-2100) invalide");
    }

    return runCommand(interaction, "jdr_session_semaine", { semaine, annee });
  }
};

module.exports = { actions };
