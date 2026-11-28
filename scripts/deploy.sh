#!/usr/bin/env bash
#
# One-command deploy for Ratos Bar (a single Cloudflare Worker: SPA + API + room Durable Object + D1).
#
# Safe to re-run: each step detects what is already set up and only does the missing pieces.
#   * logs in to Cloudflare (interactive, only when not logged in)
#   * creates the D1 database and records its id in wrangler.toml (first time only)
#   * applies unapplied schema migrations (never drops data)
#   * runs the check gate, then deploys the Worker, its static assets, and the Durable Object
#   * sets missing secrets: generates SESSION_SECRET and TOKEN_ENC_KEY, copies the Spotify client id
#     and secret from the keyring (prompting with hidden input if they are not there), and derives
#     SPOTIFY_REDIRECT_URI from the deployed URL
#
# Usage:  ./scripts/deploy.sh   (run from anywhere; it cds to the repo root)
#
set -euo pipefail
cd "$(dirname "$0")/.."

DB_NAME="ratos-bar"
SERVICE="ratos-bar"

step() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

# Wrangler needs Node 22+. This non-interactive shell may not have nvm loaded, so try it.
node_ok() {
    local major
    major="$(node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1)"
    [ -n "$major" ] && [ "$major" -ge 22 ] 2>/dev/null
}
if ! node_ok; then
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    # shellcheck disable=SC1091
    [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && nvm use 22 >/dev/null 2>&1 || true
fi
if ! node_ok; then
    echo "Error: Node.js 22 or newer is required; found $(node -v 2>/dev/null || echo 'none')." >&2
    echo "Activate it and re-run, e.g.:  nvm install 22 && nvm use 22 && ./scripts/deploy.sh" >&2
    exit 1
fi

# 1. Cloudflare auth. `wrangler whoami` exits 0 even when logged out, so match the account table
#    header it prints only when an account is actually listed.
step "Checking Cloudflare login"
whoami_out="$(npx wrangler whoami </dev/null 2>&1 || true)"
if printf '%s' "$whoami_out" | grep -qiE 'Account Name'; then
    echo "    already logged in."
else
    echo "    not logged in: a browser window will open for 'wrangler login'."
    npx wrangler login
fi

# 2. D1 database: create it once and write its id into wrangler.toml.
step "Ensuring D1 database '$DB_NAME'"
if grep -q 'PLACEHOLDER_SET_AT_DEPLOY' wrangler.toml; then
    create_out="$(npx wrangler d1 create "$DB_NAME" </dev/null 2>&1 || true)"
    printf '%s\n' "$create_out"
    db_id="$(printf '%s' "$create_out" | grep -oiE '[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}' | head -n1)"
    if [ -z "$db_id" ]; then
        db_id="$(npx wrangler d1 list --json </dev/null 2>/dev/null | node -e '
            let s = "";
            process.stdin.on("data", (d) => (s += d)).on("end", () => {
                try {
                    const row = JSON.parse(s).find((x) => x.name === process.argv[1]);
                    process.stdout.write(row ? (row.uuid || row.database_id || "") : "");
                } catch { /* left empty, handled below */ }
            });
        ' "$DB_NAME")"
    fi
    if [ -z "$db_id" ]; then
        echo "    Could not detect the database id. Run 'npx wrangler d1 list', put ${DB_NAME}'s id" >&2
        echo "    in place of PLACEHOLDER_SET_AT_DEPLOY in wrangler.toml, and re-run." >&2
        exit 1
    fi
    sed -i.bak "s/PLACEHOLDER_SET_AT_DEPLOY/$db_id/" wrangler.toml && rm -f wrangler.toml.bak
    echo "    created; wrote database_id=$db_id into wrangler.toml."
else
    echo "    already configured."
fi

# 3. Check gate first, so a failing build never touches the production schema.
step "Running the check gate"
npm run check

# 4. Schema migrations (only unapplied ones run), then deploy. The output names the workers.dev URL.
step "Applying D1 migrations (remote)"
npx wrangler d1 migrations apply "$DB_NAME" --remote </dev/null

step "Deploying"
deploy_out="$(npx wrangler deploy </dev/null 2>&1)"
printf '%s\n' "$deploy_out"
app_url="$(printf '%s' "$deploy_out" | grep -oE 'https://[a-z0-9.-]+\.workers\.dev' | head -n1)"

# 5. Secrets. The Worker must exist first; `wrangler secret put` updates it live.
step "Ensuring secrets"
# A failed listing must stop the run: treating every secret as missing would regenerate
# TOKEN_ENC_KEY and make every stored Spotify token unreadable.
if ! secrets="$(npx wrangler secret list </dev/null 2>/dev/null)"; then
    echo "Error: could not list the Worker's secrets; nothing was changed. Re-run the script." >&2
    exit 1
fi
has_secret() { printf '%s' "$secrets" | grep -q "\"$1\""; }

# Generates a random base64 secret and stores it, refusing an empty value.
put_generated() {
    local value
    value="$(openssl rand -base64 "$2" | tr -d '\n')"

    if [ -z "$value" ]; then
        echo "Error: openssl produced no value for $1; nothing was set." >&2
        exit 1
    fi

    printf '%s' "$value" | npx wrangler secret put "$1"
}

if has_secret SESSION_SECRET; then
    echo "    SESSION_SECRET already set."
else
    put_generated SESSION_SECRET 48
fi

if has_secret TOKEN_ENC_KEY; then
    # Never rotate this blindly: stored Spotify tokens would become unreadable.
    echo "    TOKEN_ENC_KEY already set."
else
    put_generated TOKEN_ENC_KEY 32
fi

# Spotify credentials come from the keyring (see README); prompt only when they are not there.
# An empty value is refused: once set, a secret is skipped on every later run.
for name in SPOTIFY_CLIENT_ID SPOTIFY_CLIENT_SECRET; do
    if has_secret "$name"; then
        echo "    $name already set."
        continue
    fi

    key="$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]')"
    value="$(timeout 5 secret-tool lookup service "$SERVICE" key "$key" 2>/dev/null || true)"

    if [ -z "$value" ]; then
        printf '    Enter %s from the Spotify Developer Dashboard (input hidden): ' "$name"
        read -r -s value; echo
    fi

    if [ -z "$value" ]; then
        echo "Error: $name is empty; nothing was set. Re-run once it is in the keyring." >&2
        exit 1
    fi

    printf '%s' "$value" | npx wrangler secret put "$name"
    unset value
done

if has_secret SPOTIFY_REDIRECT_URI; then
    echo "    SPOTIFY_REDIRECT_URI already set."
elif [ -n "$app_url" ]; then
    printf '%s' "$app_url/api/auth/callback" | npx wrangler secret put SPOTIFY_REDIRECT_URI
else
    echo "    Could not read the deployed URL; set it with:" >&2
    echo "    printf '%s' 'https://<your-worker>.workers.dev/api/auth/callback' | npx wrangler secret put SPOTIFY_REDIRECT_URI" >&2
fi

step "Done"
if [ -n "$app_url" ]; then
    echo "    App: $app_url"
    echo "    1. Add $app_url/api/auth/callback as a Redirect URI in your Spotify app settings."
    echo "    2. List each friend's Spotify email under User Management in the Spotify dashboard."
    echo "    3. Put Cloudflare Access in front: Worker > Settings > Domains & Routes > workers.dev >"
    echo "       Enable Cloudflare Access, then allow your friends' emails."
fi
