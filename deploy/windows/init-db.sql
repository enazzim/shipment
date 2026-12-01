-- Run once by the installer as root (safe to re-run: only resets the app account password).
CREATE DATABASE IF NOT EXISTS hwangso CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'hwangso'@'127.0.0.1' IDENTIFIED BY '@APP_DB_PASSWORD@';
ALTER USER 'hwangso'@'127.0.0.1' IDENTIFIED BY '@APP_DB_PASSWORD@';
GRANT ALL PRIVILEGES ON hwangso.* TO 'hwangso'@'127.0.0.1';
FLUSH PRIVILEGES;
