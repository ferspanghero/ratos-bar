#!/usr/bin/env bash
#
# Starts `wrangler dev` (Worker + local D1 + room on 127.0.0.1:8787) with its secrets read from the
# Secret Service keyring (service "ratos-bar").
#
#   * spotify_client_id, spotify_client_secret: you store these once with secret-tool (see README)
#   * session_secret, token_enc_key: generated into the keyring on first run (local dev only)
#
# Values travel through pipes and exported variables, never command-line arguments.
#
set -euo pipefail
cd "$(dirname "$0")/.."

SERVICE="ratos-bar"

# Wrangler would load any of these files too, alongside (or instead of) the keyring values.
for file in .dev.vars .dev.vars.* .env .env.*; do
    if [ -e "$file" ]; then
        echo "Error: $file exists and would be loaded as Worker variables. Remove it and re-run." >&2
        exit 1
    fi
done

for arg in "$@"; do
    case "$arg" in
        --env | --env=* | -e)
            echo "Error: --env is not supported here; it would load per-environment variable files." >&2
            exit 1
            ;;
    esac
done

# Prints a keyring value. Returns 2 when the entry is absent and 3 when the keyring is unreachable:
# secret-tool exits 1 in both cases, but only a D-Bus failure writes to stderr.
kr() {
    local errfile value err rc=0
    errfile="$(mktemp)"
    value="$(timeout 5 secret-tool lookup service "$SERVICE" key "$1" 2>"$errfile")" || rc=$?
    err="$(cat "$errfile")"
    rm -f "$errfile"

    if [ "$rc" -eq 0 ]; then
        printf '%s' "$value"
        return 0
    fi

    if [ "$rc" -eq 1 ] && [ -z "$err" ]; then
        return 2
    fi

    echo "Error: the keyring is unavailable (looking up '$1', exit $rc). ${err}" >&2
    return 3
}

# Prints a required value, or explains how to store it.
required() {
    local rc=0
    kr "$1" || rc=$?

    if [ "$rc" -eq 2 ]; then
        echo "Error: '$1' is not in the keyring. Store it with:" >&2
        echo "  secret-tool store --label='$2' service $SERVICE key $1" >&2
    fi

    return "$rc"
}

# Prints a local-only key, generating it into the keyring when (and only when) it is truly absent.
generated() {
    local value rc=0
    value="$(kr "$1")" || rc=$?

    if [ "$rc" -eq 2 ]; then
        value="$(openssl rand -base64 "$2" | tr -d '\n')"

        if [ -z "$value" ]; then
            echo "Error: openssl produced no value for $1." >&2
            return 3
        fi

        if ! printf '%s' "$value" | timeout 10 secret-tool store --label="Ratos Bar local $1" service "$SERVICE" key "$1"; then
            echo "Error: could not store $1 in the keyring." >&2
            return 3
        fi

        echo "    generated local $1 in the keyring." >&2
    elif [ "$rc" -ne 0 ]; then
        return "$rc"
    fi

    if [ -z "$value" ]; then
        echo "Error: the keyring entry $1 is empty. Delete it (secret-tool clear service $SERVICE key $1) and re-run." >&2
        return 3
    fi

    printf '%s' "$value"
}

# Read everything while the full environment (D-Bus address included) is still present.
client_id="$(required spotify_client_id 'Ratos Bar Spotify client id')"
client_secret="$(required spotify_client_secret 'Ratos Bar Spotify client secret')"
session_secret="$(generated session_secret 48)"
token_enc_key="$(generated token_enc_key 32)"

# With CLOUDFLARE_INCLUDE_PROCESS_ENV every exported variable becomes a Worker binding, so keep only
# what the toolchain needs before adding the app's own values.
for name in $(compgen -e); do
    case "$name" in
        PATH | HOME | USER | LANG | TERM | SHELL | TMPDIR | NVM_DIR | NVM_BIN | NVM_INC | XDG_*) ;;
        *) unset "$name" 2>/dev/null || true ;;
    esac
done

export SPOTIFY_CLIENT_ID="$client_id"
export SPOTIFY_CLIENT_SECRET="$client_secret"
export SESSION_SECRET="$session_secret"
export TOKEN_ENC_KEY="$token_enc_key"
export SPOTIFY_REDIRECT_URI="http://127.0.0.1:5173/api/auth/callback"
export CLOUDFLARE_INCLUDE_PROCESS_ENV=true
unset client_id client_secret session_secret token_enc_key

# Run wrangler directly: `npx` would re-inject npm's own variables as bindings.
exec ./node_modules/.bin/wrangler dev --ip 127.0.0.1 --port 8787 "$@"
