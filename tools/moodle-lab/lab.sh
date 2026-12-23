#!/usr/bin/env bash
# Local Moodle lab (issue #12): a real Moodle in a podman pod, only on
# 127.0.0.1, with quizzes seeded by a script.
#
# Usage: tools/moodle-lab/lab.sh <up|seed|status|stop|destroy>
#   up       downloads Moodle (verified by SHA-256), creates the pod, installs
#            Moodle if needed and seeds the content.
#   seed     seeds the course, the users and the quizzes (again), in the
#            language of MQX_LAB_LANG.
#   status   shows the status of the pod and the URL.
#   stop     stops the pod (keeps the data).
#   destroy  deletes the pod and all the data of the lab.
#
# Variables: MQX_LAB_DIR (default ~/.cache/mqx-moodle-lab),
#            MQX_LAB_PORT (default 8765),
#            MQX_LAB_LANG (es or en, default es): language of the interface and
#            of all the content. `up` and `seed` read it each time: without it,
#            the lab goes back to Spanish.
#
# Everything stays outside the repository. Nothing listens outside 127.0.0.1.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LAB_DIR="${MQX_LAB_DIR:-$HOME/.cache/mqx-moodle-lab}"
PORT="${MQX_LAB_PORT:-8765}"
LAB_LANG="${MQX_LAB_LANG:-es}"
POD="mqx-moodle-lab"
WWWROOT="http://127.0.0.1:${PORT}"

# Pinned versions. To update: change the three values together and check
# with `lab.sh destroy && lab.sh up`.
MOODLE_URL="https://packaging.moodle.org/stable503/moodle-5.3.tgz"
MOODLE_SHA256="7e5edf110555956571f40e42acffde0eb23681ebebd212a2fec0fe7d795dd511"
PHP_IMAGE="docker.io/moodlehq/moodle-php-apache:8.3@sha256:501f19fa75ad3cdc8962f2a742f39d179b8aa8ffdc2ff233d8d27a32f14e0e05"
DB_IMAGE="docker.io/library/postgres:17@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3"

# Credentials only for this local lab (they are not secrets).
DB_PASS="mqx-lab"
ADMIN_PASS="Admin-lab-1"

log() { printf '\033[1m[lab]\033[0m %s\n' "$*"; }

check_lang() {
  [[ "$LAB_LANG" =~ ^(es|en)$ ]] || { echo "MQX_LAB_LANG is \"${LAB_LANG}\": it can only be es or en" >&2; exit 2; }
}

php_cli() {
  podman exec -u www-data "${POD}-web" php "$@"
}

fetch_moodle() {
  local tgz="${LAB_DIR}/moodle-5.3.tgz"
  if [[ ! -f "$tgz" ]] || ! echo "${MOODLE_SHA256}  ${tgz}" | sha256sum -c --status; then
    log "Downloading Moodle 5.3…"
    curl -sSfL -o "$tgz.part" "$MOODLE_URL"
    echo "${MOODLE_SHA256}  ${tgz}.part" | sha256sum -c --status || { echo "SHA-256 does not match" >&2; exit 1; }
    mv "$tgz.part" "$tgz"
  fi
  if [[ ! -f "${LAB_DIR}/www/public/version.php" ]]; then
    log "Extracting Moodle…"
    rm -rf "${LAB_DIR}/www"
    mkdir -p "${LAB_DIR}/www"
    tar -xzf "$tgz" -C "${LAB_DIR}/www" --strip-components=1
  fi
  # Our own config.php: without debug mode, so that the HTML is like in
  # production.
  cat > "${LAB_DIR}/www/config.php" <<PHP
<?php
unset(\$CFG);
global \$CFG;
\$CFG = new stdClass();
\$CFG->dbtype    = 'pgsql';
\$CFG->dblibrary = 'native';
\$CFG->dbhost    = '127.0.0.1';
\$CFG->dbname    = 'moodle';
\$CFG->dbuser    = 'moodle';
\$CFG->dbpass    = '${DB_PASS}';
\$CFG->prefix    = 'm_';
\$CFG->dboptions = [];
\$CFG->wwwroot   = '${WWWROOT}';
\$CFG->dataroot  = '/var/www/moodledata';
\$CFG->admin     = 'admin';
\$CFG->directorypermissions = 0777;
\$CFG->noemailever = true;
require_once(__DIR__ . '/lib/setup.php');
PHP
}

published_port() {
  podman pod inspect "$POD" --format \
    '{{range $_, $binds := .InfraConfig.PortBindings}}{{range $binds}}{{.HostPort}}{{end}}{{end}}'
}

pod_up() {
  mkdir -p "${LAB_DIR}/pgdata" "${LAB_DIR}/moodledata"
  # Apache/PHP runs as www-data (uid 33 inside the container).
  podman unshare chown 33:33 "${LAB_DIR}/moodledata"
  # The published port is set when the pod is created: with another MQX_LAB_PORT
  # it has to be recreated. The data is kept because it lives in LAB_DIR.
  if podman pod exists "$POD" && [[ "$(published_port)" != "$PORT" ]]; then
    log "The pod uses port $(published_port); it is recreated on ${PORT} (the data is kept)."
    podman pod rm -f "$POD" >/dev/null
  fi
  if ! podman pod exists "$POD"; then
    log "Creating the pod ${POD} on 127.0.0.1:${PORT}…"
    podman pod create --name "$POD" -p "127.0.0.1:${PORT}:80" >/dev/null
    podman run -d --pod "$POD" --name "${POD}-db" \
      -e POSTGRES_USER=moodle -e POSTGRES_PASSWORD="$DB_PASS" -e POSTGRES_DB=moodle \
      -v "${LAB_DIR}/pgdata:/var/lib/postgresql/data:U" \
      "$DB_IMAGE" >/dev/null
    podman run -d --pod "$POD" --name "${POD}-web" \
      -v "${LAB_DIR}/www:/var/www/html:ro" \
      -v "${LAB_DIR}/moodledata:/var/www/moodledata" \
      -v "${HERE}:/lab:ro" \
      "$PHP_IMAGE" >/dev/null
  else
    podman pod start "$POD" >/dev/null
  fi
  log "Waiting for PostgreSQL…"
  for _ in $(seq 1 60); do
    podman exec "${POD}-db" pg_isready -U moodle -h 127.0.0.1 >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "PostgreSQL did not respond" >&2
  exit 1
}

install_moodle() {
  if php_cli /var/www/html/admin/cli/cfg.php --name=release >/dev/null 2>&1; then
    log "Moodle is already installed."
    return 0
  fi
  log "Installing Moodle (it takes a few minutes)…"
  php_cli /var/www/html/admin/cli/install_database.php \
    --agree-license --lang=en --fullname="Moodle laboratorio MQX" --shortname="mqx-lab" \
    --adminuser=admin --adminpass="$ADMIN_PASS" --adminemail=admin@example.invalid \
    --summary="Laboratorio local de quiztractor" | tail -3
}

# Language packs es and es_mx (the UnADM uses es_mx). They have no fixed
# version: Moodle publishes them continuously for each branch.
install_langs() {
  local lang
  for lang in es es_mx; do
    if ! podman exec "${POD}-web" test -f "/var/www/moodledata/lang/${lang}/langconfig.php"; then
      log "Installing language ${lang}…"
      curl -sSfL -o "${LAB_DIR}/${lang}.zip" "https://packaging.moodle.org/langpack/5.3/${lang}.zip"
      podman cp "${LAB_DIR}/${lang}.zip" "${POD}-web:/tmp/${lang}.zip"
      podman exec -u www-data "${POD}-web" php -r '
        $z = new ZipArchive();
        if ($z->open($argv[1]) !== true) { exit(1); }
        @mkdir("/var/www/moodledata/lang", 0777, true);
        exit($z->extractTo("/var/www/moodledata/lang") ? 0 : 1);' "/tmp/${lang}.zip"
    fi
  done
  php_cli /var/www/html/admin/cli/purge_caches.php
}

seed() {
  log "Seeding content (${LAB_LANG})…"
  # The pod does not get the environment: the language goes as an argument.
  php_cli /lab/seed.php "$LAB_LANG" > "${LAB_DIR}/seed.json"
  log "Attempts and cmids in ${LAB_DIR}/seed.json"
}

case "${1:-}" in
  up)
    check_lang
    mkdir -p "$LAB_DIR"
    fetch_moodle
    pod_up
    install_moodle
    install_langs
    seed
    log "Ready: ${WWWROOT}  (admin / ${ADMIN_PASS}; students in seed.php)"
    ;;
  seed) check_lang; seed ;;
  status)
    podman pod ps --filter "name=^${POD}\$"
    echo "URL: ${WWWROOT}"
    ;;
  stop) podman pod stop "$POD" >/dev/null && log "Stopped." ;;
  destroy)
    podman pod rm -f "$POD" >/dev/null 2>&1 || true
    # pgdata and moodledata belong to UIDs of the container: they are deleted
    # from the podman namespace.
    podman unshare rm -rf "${LAB_DIR}/pgdata" "${LAB_DIR}/moodledata" "${LAB_DIR}/www"
    log "Deleted (the Moodle download is kept in ${LAB_DIR})."
    ;;
  *)
    sed -n '2,19p' "${BASH_SOURCE[0]}"
    exit 2
    ;;
esac
