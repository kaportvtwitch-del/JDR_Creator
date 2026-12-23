-- Le bot crée ces tables tout seul au premier usage : ce fichier sert si tu préfères le faire à la main.

-- Rôles staff / modérateurs (accès aux salons des JDR)
CREATE TABLE IF NOT EXISTS jdr_access_roles (
  guildId VARCHAR(32) NOT NULL,
  roleId VARCHAR(32) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  PRIMARY KEY (guildId, roleId, kind)
) DEFAULT CHARSET=utf8mb4;

-- MJ secondaires d'un JDR
CREATE TABLE IF NOT EXISTS jdr_co_mj (
  guildId VARCHAR(32) NOT NULL,
  jdrId VARCHAR(32) NOT NULL,
  userId VARCHAR(32) NOT NULL,
  PRIMARY KEY (jdrId, userId)
) DEFAULT CHARSET=utf8mb4;
