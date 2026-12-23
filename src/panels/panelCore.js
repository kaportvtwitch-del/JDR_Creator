const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder
} = require("discord.js");
const crypto = require("crypto");
const { parisParts } = require("../utils/sessionUtils");

// ==================================================
// IDENTIFIANTS DE COMPOSANTS : pnl:<action>[:<arg>]
// ==================================================
const cid = (action, arg) => (arg === undefined ? `pnl:${action}` : `pnl:${action}:${arg}`);

// ==================================================
// VALEURS EN ATTENTE (confirmation "valider quand même", choix d'un MJ avant formulaire…)
// ==================================================
const pending = new Map();
const TTL = 10 * 60 * 1000;

function stash(userId, data) {
  const now = Date.now();
  for (const [k, v] of pending) if (v.exp < now) pending.delete(k);

  const token = crypto.randomBytes(6).toString("hex");
  pending.set(token, { userId, data, exp: now + TTL });
  return token;
}

function unstash(token, userId) {
  const e = pending.get(token);
  if (!e || e.exp < Date.now() || e.userId !== userId) return null;
  return e.data;
}

// ==================================================
// BUILDERS
// ==================================================
const button = (customId, label, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);

const row = (...components) => new ActionRowBuilder().addComponents(...components);

const embed = (title, description, color = 0x00aeff) => {
  const e = new EmbedBuilder().setTitle(title).setColor(color);
  if (description) e.setDescription(description);
  return e;
};

function stringSelect(customId, placeholder, options) {
  return row(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder(placeholder)
      .addOptions(options.slice(0, 25).map(o => ({
        label: String(o.label).slice(0, 100),
        value: String(o.value),
        description: o.description ? String(o.description).slice(0, 100) : undefined,
        default: !!o.default
      })))
  );
}

const userSelect = (customId, placeholder) =>
  row(new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));

const roleSelect = (customId, placeholder) =>
  row(new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));

const channelSelect = (customId, placeholder, types = [ChannelType.GuildText, ChannelType.GuildAnnouncement]) =>
  row(
    new ChannelSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder(placeholder)
      .setChannelTypes(...types)
      .setMinValues(1)
      .setMaxValues(1)
  );

// fields : [{ id, label, paragraph, required, value, placeholder, max }]
function modal(customId, title, fields) {
  const m = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));

  m.addComponents(
    ...fields.map(f => {
      const t = new TextInputBuilder()
        .setCustomId(f.id)
        .setLabel(f.label.slice(0, 45))
        .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(f.required !== false);

      if (f.placeholder) t.setPlaceholder(f.placeholder);
      if (f.max) t.setMaxLength(f.max);
      if (f.value) t.setValue(String(f.value).slice(0, f.max || 4000));

      return new ActionRowBuilder().addComponents(t);
    })
  );

  return m;
}

// ==================================================
// AFFICHAGE : met à jour le panel (message éphémère) ou répond
// ==================================================
async function render(interaction, payload) {
  const data = { content: "", ...payload };

  if (interaction.replied || interaction.deferred) return interaction.editReply(data);

  const isModal = typeof interaction.isModalSubmit === "function" && interaction.isModalSubmit();
  const fromMessage = !isModal || (typeof interaction.isFromMessage === "function" && interaction.isFromMessage());

  if (typeof interaction.update === "function" && fromMessage) return interaction.update(data);

  return interaction.reply({ ...data, ephemeral: true });
}

async function say(interaction, content) {
  const payload = { content, ephemeral: true };
  if (interaction.replied || interaction.deferred) return interaction.followUp(payload);
  return interaction.reply(payload);
}

// ==================================================
// EXÉCUTION D'UNE VRAIE COMMANDE avec des options fournies par le panel
// (mêmes contrôles de droits, mêmes annonces, aucune logique dupliquée)
// ==================================================
async function runCommand(interaction, name, values = {}, opts = {}) {
  const command = interaction.client.commands.get(name);
  if (!command) return say(interaction, "⚠️ Commande indisponible");

  const get = (n) => (values[n] === undefined ? null : values[n]);
  const options = {
    getString: get,
    getInteger: get,
    getNumber: get,
    getBoolean: get,
    getUser: get,
    getMember: get,
    getChannel: get,
    getRole: get,
    getFocused: () => ""
  };

  const proxy = new Proxy(interaction, {
    get(target, prop) {
      if (prop === "options") return options;
      if (prop === "commandName") return name;
      if (prop === "isChatInputCommand") return () => true;

      // conflit de créneau : proposer un bouton « Valider quand même »
      if (prop === "editReply" && opts.forcable) {
        return async (payload) => {
          if (typeof payload === "string" && payload.includes("Conflit de créneau")) {
            const token = stash(target.user.id, { name, values: { ...values, forcer: true }, opts });
            return target.editReply({
              content: payload,
              components: [row(button(cid("force", token), "⚠️ Valider quand même", ButtonStyle.Danger))]
            });
          }
          return target.editReply(payload);
        };
      }

      const v = target[prop];
      return typeof v === "function" ? v.bind(target) : v;
    }
  });

  try {
    await command.execute(proxy);
  } catch (err) {
    console.log(err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "❌ Erreur commande", ephemeral: true }).catch(() => {});
    }
  }
}

// ==================================================
// FORMATS
// ==================================================
const pad = (n) => String(n).padStart(2, "0");

function toInputDate(ts) {
  const p = parisParts(ts);
  return `${pad(p.d)}/${pad(p.m)}/${p.y} ${pad(p.h)}:${pad(p.mi)}`;
}

module.exports = {
  cid,
  stash,
  unstash,
  button,
  row,
  embed,
  stringSelect,
  userSelect,
  roleSelect,
  channelSelect,
  modal,
  render,
  say,
  runCommand,
  toInputDate,
  ButtonStyle
};
