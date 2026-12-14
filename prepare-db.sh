#!/bin/bash

# prepare rails database
# Reads the development connection from config/database.yml (ERB and aliases resolved like
# Rails does). An unclear answer stops the script: it must never fall through to
# create/migrate/seed on an existing database.
# value of the development block; the optional second argument is the fallback for an empty value
read_db() {
  local value
  value=$(ruby -ryaml -rerb -e "puts YAML.load(ERB.new(File.read('config/database.yml')).result, aliases: true)['development']['$1']")
  echo "${value:-$2}"
}

DATABASE_NAME=$(read_db database)
if [ -z "$DATABASE_NAME" ]; then
  echo "!!! Could not read the development database from config/database.yml. Aborting."
  exit 1
fi
DATABASE_USER=$(read_db username postgres)
DATABASE_HOST=$(read_db host postgres)
DATABASE_PORT=$(read_db port 5432)

echo "DATABASE_NAME: $DATABASE_NAME"
echo "DATABASE_USER: $DATABASE_USER"
echo "DATABASE_HOST: $DATABASE_HOST"
echo "DATABASE_PORT: $DATABASE_PORT"

# check if the database for the given environment configuration exists
if ! db_exists=$( psql -w -h $DATABASE_HOST -U $DATABASE_USER -p $DATABASE_PORT -d postgres \
  -XtAc "SELECT 1 FROM pg_database WHERE datname='$DATABASE_NAME'" ); then
  echo "!!! Could not reach the database server. Aborting, nothing created or seeded."
  exit 1
fi
echo "Database exists: $db_exists"

if [ "$db_exists" = '1' ]
then
  echo "==================================================="
  echo "Database already exists, skipping Database creation"
  echo "==================================================="
  if [ "$RAKE_DB_MIGRATE" = "always" ]
  then
    echo "================================================"
    echo "Running 'rake db:migrate'"
    echo "================================================"
      bundle exec rake db:migrate
  fi
else
  # if RAKE_DB_MIGRATE is set to always or once, create/migrate/seed
  if [ "$RAKE_DB_MIGRATE" = "always" ] || [ "$RAKE_DB_MIGRATE" = "once" ]
  then
    echo "================================================"
    echo "Database does not exist"
    echo "running 'rake db:create/migrate/seed'"
    echo "================================================"
    bundle exec rake db:create
    bundle exec rake db:migrate
    bundle exec rake db:seed
  else
    # RAKE_DB_MIGRATE=never on a fresh DB: create the database and load the
    # committed schema. We deliberately avoid `rake db:setup` (which reseeds and
    # was the historical source of confusing failures). Schema load enables the
    # rdkit extension, so it requires the rdkit-enabled Postgres image
    # (see DOCKER_PG_IMAGE in docker-compose.dev.yml).
    echo "================================================"
    echo "Database does not exist, RAKE_DB_MIGRATE=never"
    echo "running 'rake db:create' + 'rake db:schema:load' (no seed)"
    echo "================================================"
    bundle exec rake db:create
    bundle exec rake db:schema:load
  fi
fi
