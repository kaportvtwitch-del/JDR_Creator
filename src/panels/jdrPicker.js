const { getAllJdr } = require("../database/jdrRepository");
const { getCoMjJdrIds } = require("../database/accessRepository");
const { isAllowed } = require("../utils/permissions");
const { cid, button, row, embed, stringSelect, render } = require("./panelCore");

const MODES = {
  mj:  { select: "mj_pick",         find: "mj_find",         back: "home", all: false, title: "🎲 Choisis ton JDR" },
  del: { select: "ges_delete_pick", find: "ges_delete_find", back: "ges",  all: true,  title: "🗑️ Quel JDR supprimer ?" },
  own: { select: "ges_owner_pick",  find: "ges_owner_find",  back: "ges",  all: true,  title: "👤 Quel JDR change de propriétaire ?" },
  hist: { select: "ges_hist_pick",  find: "ges_hist_find",   back: "ges",  all: true,  title: "📜 Historique : quel JDR ?" }
};

const byName = (a, b) => a.name.localeCompare(b.name, "fr");

async function jdrChoices(interaction, mode, query = "") {
  const staff = await isAllowed(interaction);
  const jdrs = await getAllJdr(interaction.guild.id);

  const co = await getCoMjJdrIds(interaction.guild.id, interaction.user.id);

  const mine = jdrs.filter(j =>
    co.has(j.id) ||
    MODES[mode].all ||
    staff ||
    j.ownerId === interaction.user.id ||
    interaction.member.roles.cache.has(j.mjRoleId)
  );

  const q = query.trim().toLowerCase();
  const found = (q ? mine.filter(j => j.name.toLowerCase().includes(q)) : mine).sort(byName);

  return { total: mine.length, found, list: found.slice(0, 25) };
}

// Écran de choix d'un JDR (liste déroulante, 25 max, avec recherche au-delà)
async function pickerScreen(interaction, mode, query = "", onSingle = null) {
  const cfg = MODES[mode];
  const { total, found, list } = await jdrChoices(interaction, mode, query);

  if (!total) {
    return render(interaction, {
      embeds: [embed(cfg.title, "❌ Aucun JDR disponible.")],
      components: [row(button(cid(cfg.back), "⬅ Retour"))]
    });
  }

  if (!query && total === 1 && onSingle) return onSingle(interaction, list[0]);

  const components = [];
  let text = "Sélectionne un JDR dans la liste 👇";

  if (list.length) {
    components.push(stringSelect(cid(cfg.select), "Choisir un JDR", list.map(j => ({ label: j.name, value: j.id }))));
    if (found.length > 25) text = `${found.length} résultats, 25 affichés : affine avec 🔎 Rechercher.`;
  } else {
    text = `Aucun résultat pour « ${query} ».`;
  }

  const btns = [];
  if (total > 25) btns.push(button(cid(cfg.find), "🔎 Rechercher"));
  btns.push(button(cid(cfg.back), "⬅ Retour"));
  components.push(row(...btns));

  return render(interaction, { embeds: [embed(cfg.title, text)], components });
}

module.exports = { pickerScreen, jdrChoices };
