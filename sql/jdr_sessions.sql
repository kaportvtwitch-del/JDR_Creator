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

-- Réglages du serveur : salon d'annonces général, terme Twitch, rôles à notifier (live / session), styles par défaut déjà installés
CREATE TABLE IF NOT EXISTS jdr_guild_settings (
  guildId VARCHAR(32) PRIMARY KEY,
  generalChannelId VARCHAR(32) NULL,
  twitchTerm VARCHAR(100) NULL,
  stylesSeeded TINYINT(1) NOT NULL DEFAULT 0,
  twitchRoleId VARCHAR(32) NULL,
  sessionRoleId VARCHAR(32) NULL
) DEFAULT CHARSET=utf8mb4;
-- Installations existantes : les colonnes twitchRoleId et sessionRoleId sont ajoutées
-- automatiquement par le bot au premier accès (rien à exécuter à la main).

-- Styles de JDR (modifiables avec /jdr_style_add, /jdr_style_delete)
CREATE TABLE IF NOT EXISTS jdr_styles (
  guildId VARCHAR(32) NOT NULL,
  styleKey VARCHAR(32) NOT NULL,
  label VARCHAR(50) NOT NULL,
  emoji VARCHAR(64) NOT NULL,
  color INT NOT NULL DEFAULT 0,
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (guildId, styleKey)
) DEFAULT CHARSET=utf8mb4;

-- Streamers Twitch surveillés (lastStreamId = dernier live déjà annoncé)
CREATE TABLE IF NOT EXISTS jdr_twitch_streamers (
  guildId VARCHAR(32) NOT NULL,
  login VARCHAR(32) NOT NULL,
  displayName VARCHAR(64) NOT NULL,
  twitchId VARCHAR(32) NULL,
  addedBy VARCHAR(32) NULL,
  lastStreamId VARCHAR(32) NULL,
  PRIMARY KEY (guildId, login)
) DEFAULT CHARSET=utf8mb4;

-- Rôles spectateurs (lecture des salons JDR + connexion aux vocaux) — la table se crée aussi toute seule au premier usage
CREATE TABLE IF NOT EXISTS jdr_spec_roles (
  guildId VARCHAR(32) NOT NULL,
  roleId VARCHAR(32) NOT NULL,
  PRIMARY KEY (guildId, roleId)
) DEFAULT CHARSET=utf8mb4;

-- Envoi automatique du planning de la semaine (/jdr_planning) — se crée aussi tout seul au premier usage
CREATE TABLE IF NOT EXISTS jdr_planning (
  guildId VARCHAR(32) NOT NULL PRIMARY KEY,
  channelId VARCHAR(32) NOT NULL,
  dayOfWeek TINYINT NOT NULL,
  sendTime CHAR(5) NOT NULL,
  weekOffset TINYINT NOT NULL DEFAULT 0,
  lastSent CHAR(10) NULL
) DEFAULT CHARSET=utf8mb4;
