#!/usr/bin/env bash
set -Eeuo pipefail

# Configura PostgreSQL local para desenvolvimento do Loginux (Debian/Ubuntu).
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL_FILE="$ROOT_DIR/documentacao/login.sql"
DB_NAME="Loginux"
DB_USER="loginux_app"
DB_PASSWORD='LoginuxLocal_2026!'

if ! command -v apt-get >/dev/null 2>&1; then
  echo "Este script foi preparado para Debian/Ubuntu (apt-get)."
  exit 1
fi
if ! command -v sudo >/dev/null 2>&1; then
  echo "O comando sudo não foi encontrado. Instale/configure sudo e tente novamente."
  exit 1
fi
if [[ ! -f "$SQL_FILE" ]]; then
  echo "Arquivo SQL não encontrado: $SQL_FILE"
  exit 1
fi

 echo "[1/5] Instalando PostgreSQL, caso ainda não esteja instalado..."
sudo apt-get update
sudo apt-get install -y postgresql postgresql-client

 echo "[2/5] Iniciando o serviço PostgreSQL..."
if command -v systemctl >/dev/null 2>&1; then
  sudo systemctl enable --now postgresql
else
  sudo service postgresql start
fi

 echo "[3/5] Criando usuário e banco do Loginux..."
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASSWORD';
  ELSE
    ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASSWORD';
  END IF;
END
\$\$;
SQL

if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q 1; then
  sudo -u postgres createdb --owner="$DB_USER" "$DB_NAME"
else
  sudo -u postgres psql -v ON_ERROR_STOP=1 -c "ALTER DATABASE \"$DB_NAME\" OWNER TO $DB_USER;"
fi

 echo "[4/5] Aplicando documentacao/login.sql..."
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -f "$SQL_FILE"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO $DB_USER; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO $DB_USER; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO $DB_USER; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO $DB_USER;"

 echo "[5/5] Conferindo conexão TCP local..."
PGPASSWORD="$DB_PASSWORD" psql -h 127.0.0.1 -p 5432 -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -c 'SELECT current_database() AS banco, current_user AS usuario;'

cat <<MSG

PostgreSQL configurado.
No pgAdmin 4, registre um servidor com:
  General / Name: Loginux
  Connection / Host: 127.0.0.1
  Connection / Port: 5432
  Connection / Maintenance database: $DB_NAME
  Connection / Username: $DB_USER
  Connection / Password: $DB_PASSWORD

Depois inicie o backend:
  cd "$ROOT_DIR/backend"
  npm start
MSG
