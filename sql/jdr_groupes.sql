-- Groupes de joueurs par JDR (ex : 2 groupes de 4 joueurs en campagne sur le même JDR)
-- Le bot crée aussi ces tables / cette colonne tout seul au premier usage : ce fichier sert si tu préfères le faire à la main (phpMyAdmin).

CREATE TABLE IF NOT EXISTS jdr_groups (
  id INT AUTO_INCREMENT PRIMARY KEY,
  guildId VARCHAR(32) NOT NULL,
  jdrId VARCHAR(32) NOT NULL,
  name VARCHAR(50) NOT NULL,
  roleId VARCHAR(32) NULL,
  textChannelId VARCHAR(32) NULL,
  voiceChannelId VARCHAR(32) NULL,
  threadId VARCHAR(32) NULL,
  threadLinked TINYINT(1) NOT NULL DEFAULT 0,
  INDEX idx_groups_jdr (jdrId)
) DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS jdr_group_members (
  groupId INT NOT NULL,
  userId VARCHAR(32) NOT NULL,
  PRIMARY KEY (groupId, userId)
) DEFAULT CHARSET=utf8mb4;

-- Si la table jdr_groups existait déjà (version précédente) sans la colonne du rôle Discord du groupe :
ALTER TABLE jdr_groups ADD COLUMN roleId VARCHAR(32) NULL;
-- et sans les colonnes des salons du groupe :
ALTER TABLE jdr_groups ADD COLUMN textChannelId VARCHAR(32) NULL, ADD COLUMN voiceChannelId VARCHAR(32) NULL;

-- Groupe concerné par une session (NULL = tous les joueurs du JDR).
-- À exécuter UNE seule fois (erreur « Duplicate column » si la colonne existe déjà : sans conséquence).
ALTER TABLE jdr_sessions ADD COLUMN groupId INT NULL;

-- Numéro de session choisi par le MJ (ajouté tout seul par le bot, comme les colonnes du même nom de jdr_polls et jdr_journal)
ALTER TABLE jdr_sessions ADD COLUMN num INT NULL;
