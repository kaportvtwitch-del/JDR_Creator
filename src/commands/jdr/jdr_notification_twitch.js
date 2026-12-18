const { buildNotificationCommand } = require("../../utils/notificationRole");
const { setTwitchRole } = require("../../database/guildSettingsRepository");

module.exports = buildNotificationCommand({
  name: "jdr_notification_twitch",
  description: "Rôle mentionné quand un live Twitch JDR est annoncé",
  field: "twitchRoleId",
  setter: setTwitchRole,
  what: "les lives Twitch"
});
