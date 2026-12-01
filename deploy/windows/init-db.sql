-- Run once by the installer as root (safe to re-run: only resets the app account password).
-- The app uses its own account hwangso_app so it never clashes with another account named hwangso
-- (e.g. a developer PC). Both host forms are created because MariaDB may resolve 127.0.0.1 as localhost.
CREATE DATABASE IF NOT EXISTS hwangso CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'hwangso_app'@'127.0.0.1' IDENTIFIED BY '@APP_DB_PASSWORD@';
CREATE USER IF NOT EXISTS 'hwangso_app'@'localhost' IDENTIFIED BY '@APP_DB_PASSWORD@';
ALTER USER 'hwangso_app'@'127.0.0.1' IDENTIFIED BY '@APP_DB_PASSWORD@';
ALTER USER 'hwangso_app'@'localhost' IDENTIFIED BY '@APP_DB_PASSWORD@';
GRANT ALL PRIVILEGES ON hwangso.* TO 'hwangso_app'@'127.0.0.1';
GRANT ALL PRIVILEGES ON hwangso.* TO 'hwangso_app'@'localhost';
FLUSH PRIVILEGES;
