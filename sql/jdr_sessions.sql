-- Sessions de JDR (dates stockées en millisecondes UTC => aucun souci de fuseau)
CREATE TABLE IF NOT EXISTS jdr_sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  guildId VARCHAR(32) NOT NULL,
  jdrId VARCHAR(32) NOT NULL,
  title VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  startTs BIGINT NOT NULL,
  durationMin INT NOT NULL,
  createdBy VARCHAR(32) NOT NULL,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_guild_start (guildId, startTs),
  INDEX idx_jdr (jdrId)
) DEFAULT CHARSET=utf8mb4;

-- Salon + message du calendrier (un par serveur)
CREATE TABLE IF NOT EXISTS jdr_calendar (
  guildId VARCHAR(32) PRIMARY KEY,
  channelId VARCHAR(32) NOT NULL,
  messageId VARCHAR(32) NULL
) DEFAULT CHARSET=utf8mb4;

-- Rôles CM (accès en lecture à /jdr_session_semaine uniquement)
CREATE TABLE IF NOT EXISTS jdr_cm_roles (
  guildId VARCHAR(32) NOT NULL,
  roleId VARCHAR(32) NOT NULL,
  PRIMARY KEY (guildId, roleId)
) DEFAULT CHARSET=utf8mb4;

-- Réglages par JDR : salon d'annonces (mémorisé par identifiant) + rappels ON/OFF (ON par défaut)
CREATE TABLE IF NOT EXISTS jdr_settings (
  jdrId VARCHAR(32) PRIMARY KEY,
  guildId VARCHAR(32) NOT NULL,
  announceChannelId VARCHAR(32) NULL,
  reminderEnabled TINYINT(1) NOT NULL DEFAULT 1
) DEFAULT CHARSET=utf8mb4;

-- Rappels déjà envoyés (évite les doublons, même après un redémarrage)
CREATE TABLE IF NOT EXISTS jdr_session_reminders (
  sessionId INT NOT NULL,
  kind VARCHAR(8) NOT NULL,
  sentAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (sessionId, kind)
) DEFAULT CHARSET=utf8mb4;

-- Profil d'un JDR : style (liste prédéfinie) + description, définis par le MJ
CREATE TABLE IF NOT EXISTS jdr_profile (
  jdrId VARCHAR(32) PRIMARY KEY,
  guildId VARCHAR(32) NOT NULL,
  style VARCHAR(32) NULL,
  description TEXT NULL
) DEFAULT CHARSET=utf8mb4;

-- Messages de la liste des JDR (un salon par serveur, un ou plusieurs messages)
CREATE TABLE IF NOT EXISTS jdr_list_message (
  guildId VARCHAR(32) PRIMARY KEY,
  channelId VARCHAR(32) NOT NULL,
  messageIds TEXT NULL
) DEFAULT CHARSET=utf8mb4;
