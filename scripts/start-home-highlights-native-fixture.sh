#!/usr/bin/env bash
# Usage: bash scripts/start-home-highlights-native-fixture.sh /path/to/patched-gitea
set -euo pipefail
binary="$(realpath "${1:?pass a local Gitea binary with the WHU publication patch}")"
test -x "$binary"
state="$(mktemp -d /tmp/whu-task03-native.XXXXXXXX)"
cd "$state"
ini="$state/app.ini"
printf '{"version":1,"repositories":{}}' > "$state/policy.json"
printf '%s\n' '[security]' 'INSTALL_LOCK = true' '[repository]' "ROOT = $state/repos" 'FORCE_PRIVATE = true' \
  '[service]' 'REQUIRE_SIGNIN_VIEW = true' 'DISABLE_REGISTRATION = true' '[database]' 'DB_TYPE = sqlite3' "PATH = $state/gitea.db" \
  '[server]' 'HTTP_ADDR = 127.0.0.1' 'HTTP_PORT = 4897' 'ROOT_URL = http://127.0.0.1:4897/' "APP_DATA_PATH = $state/data" \
  'DISABLE_SSH = true' 'SSH_CREATE_AUTHORIZED_KEYS_FILE = false' "SSH_ROOT_PATH = $state/ssh" 'LFS_START_SERVER = false' \
  '[log]' 'LEVEL = Warn' > "$ini"
export WHU_PUBLICATION_POLICY_FILE="$state/policy.json" WHU_PUBLICATION_SERVICE_USER_ID=1
args=(--work-path "$state" --config "$ini")
"$binary" "${args[@]}" migrate > "$state/setup.log" 2>&1
for actor in task03-admin task03-owner task03-reader task03-reader2; do
  role=()
  if [[ "$actor" = task03-admin ]]; then role=(--admin); fi
  pw="$(openssl rand -hex 16)"
  printf '%s %s\n' "$actor" "$pw" >> "$state/fixture-logins"
  chmod 600 "$state/fixture-logins"
  "$binary" "${args[@]}" admin user create --username "$actor" --password "$pw" --email "$actor@example.invalid" --must-change-password=false "${role[@]}" >> "$state/setup.log" 2>&1
done
printf 'TASK03_STATE=%s\n' "$state"
exec "$binary" "${args[@]}" web
