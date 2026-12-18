const { getAllJdr } = require("../database/jdrRepository");
const { getStyles } = require("./styles");
const { listStreamers } = require("../database/twitchRepository");

const match = (name, q) => name.toLowerCase().includes(q.toLowerCase());

async function respondJdr(interaction) {
  const q = interaction.options.getFocused();
  const jdrs = await getAllJdr(interaction.guild.id);

  return interaction.respond(
    jdrs.filter(j => match(j.name, q)).slice(0, 25).map(j => ({ name: j.name, value: j.id }))
  );
}

async function respondStyles(interaction, { withNone = false } = {}) {
  const q = interaction.options.getFocused();
  const styles = await getStyles(interaction.guild.id);

  const list = styles.map(s => ({ name: `${s.emoji} ${s.label}`.slice(0, 100), value: s.key }));
  if (withNone) list.unshift({ name: "❌ Aucun style", value: "none" });

  return interaction.respond(list.filter(c => match(c.name, q)).slice(0, 25));
}

async function respondStreamers(interaction) {
  const q = interaction.options.getFocused();
  const rows = await listStreamers(interaction.guild.id);

  return interaction.respond(
    rows
      .filter(r => match(r.login, q) || match(r.displayName, q))
      .slice(0, 25)
      .map(r => ({ name: r.displayName, value: r.login }))
  );
}

module.exports = { respondJdr, respondStyles, respondStreamers };
