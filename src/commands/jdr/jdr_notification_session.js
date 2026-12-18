const { buildNotificationCommand } = require("../../utils/notificationRole");
const { setSessionRole } = require("../../database/guildSettingsRepository");

module.exports = buildNotificationCommand({
  name: "jdr_notification_session",
  description: "Rôle mentionné au début d'une session (« Session en cours ! »)",
  field: "sessionRoleId",
  setter: setSessionRole,
  what: "le début des sessions"
});
