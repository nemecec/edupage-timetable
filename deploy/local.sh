#!/usr/bin/env bash
# One update, from a Mac that EduPage answers. launchd runs this out of a clone
# of its own; `./deploy.sh mac` puts both in place.
#
# It publishes what is on main and never what somebody is in the middle of
# writing, so the clone is brought up to date first. Everything is inside a
# function because that update can replace this very file, and bash reads a
# script as it goes.

set -euo pipefail

main() {
  local repo item
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  item="$1"                         # the Keychain entry holding the key
  echo "== $(date '+%Y-%m-%d %H:%M:%S')"

  # None of the owner's own git or AWS settings: this has a public address to
  # read and one key to use, and must not find another.
  export GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
  export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
  unset AWS_PROFILE

  git -C "$repo" fetch --quiet --depth 1 origin main
  git -C "$repo" reset --quiet --hard FETCH_HEAD

  AWS_ACCESS_KEY_ID="$(security find-generic-password -s "$item" |
    sed -n 's/.*"acct"<blob>="\(.*\)"/\1/p')"
  AWS_SECRET_ACCESS_KEY="$(security find-generic-password -s "$item" -w)"
  export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY

  python3 "$repo/deploy/publish.py"
}

main "$@"; exit
