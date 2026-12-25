#!/usr/bin/env bash
# Deploys QuarkScan to a Linux server over SSH:  DEPLOY_HOST=root@your.server bash deploy/deploy.sh your.domain
# :443 on that box is an nginx stream SNI router, so the site listens on 127.0.0.1:8443 with proxy_protocol.
# The node server serves the pages and the API itself; nginx only terminates TLS and guards against floods.
set -euo pipefail
DOMAIN="${1:?usage: bash deploy/deploy.sh <domain>}"; HOST="${DEPLOY_HOST:?set DEPLOY_HOST, for example root@your.server}"; APP=/opt/quarkscan; DATA=/var/lib/quarkscan; ACME=/var/www/quarkscan-acme; PORT=5520
SSH="ssh -o ConnectTimeout=25 -o ServerAliveInterval=10 -o BatchMode=yes -i ${DEPLOY_KEY:-$HOME/.ssh/id_ed25519} $HOST"
cd "$(dirname "$0")/.."; python build.py "https://$DOMAIN" >/dev/null; trap 'python build.py >/dev/null' EXIT
echo "== app"
tar czf - --exclude=site/assets/source-logo.jpg engine site owner package.json package-lock.json | $SSH "id quarkscan >/dev/null 2>&1 || useradd -r -M -s /usr/sbin/nologin quarkscan; rm -rf $APP.new && mkdir -p $APP.new $DATA $ACME && tar xzf - --no-same-owner -C $APP.new && cd $APP.new && npm ci --omit=dev --no-audit --no-fund >/dev/null && chown -R root:root $APP.new && chmod -R a+rX,go-w $APP.new && rm -rf $APP.old && { [ -d $APP ] && mv $APP $APP.old || true; } && mv $APP.new $APP"
# the launches already checked on the laptop go along the first time, so the site does not open empty
if ! $SSH "[ -f $DATA/launches.json ]"; then echo "== first data"; tar czf - -C data --exclude=./panel . | $SSH "tar xzf - --no-same-owner -C $DATA"; fi
$SSH "chown -R quarkscan:quarkscan $DATA && chmod 700 $DATA"
# The owner panel's address is made on the server at the first deploy and kept from then on, together with OWNER_WALLET and
# BURN_MAX_USD if someone added them to /etc/quarkscan.env. Nothing here prints it; the last line of this script does, once.
$SSH "bash -s -- $PORT $DATA" <<'X'
set -euo pipefail; umask 077; E=/etc/quarkscan.env
keep() { if [ -f "$E" ]; then sed -n "s/^$1=//p" "$E" | head -n 1; fi; }
OP=$(keep OWNER_PATH); OW=$(keep OWNER_WALLET); MAX=$(keep BURN_MAX_USD)
[[ "$OP" =~ ^/owner-[a-f0-9]{32,64}$ ]] || OP="/owner-$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
[[ "$OP" =~ ^/owner-[a-f0-9]{32,64}$ ]] || { echo "could not make the owner panel address" >&2; exit 1; }
{ printf 'PORT=%s\nHOST=127.0.0.1\nDATA_DIR=%s\nTRUST_PROXY=1\nOWNER_PATH=%s\n' "$1" "$2" "$OP"; [ -z "$OW" ] || printf 'OWNER_WALLET=%s\n' "$OW"; [ -z "$MAX" ] || printf 'BURN_MAX_USD=%s\n' "$MAX"; } > "$E.new"
chown root:root "$E.new"; chmod 600 "$E.new"; mv "$E.new" "$E"
X
$SSH "cat > /etc/systemd/system/quarkscan.service" <<'X'
[Unit]
Description=QuarkScan launch bundle checker
After=network-online.target
[Service]
User=quarkscan
Group=quarkscan
WorkingDirectory=/opt/quarkscan
EnvironmentFile=/etc/quarkscan.env
ExecStart=/usr/bin/node --max-old-space-size=160 engine/server.mjs
Restart=always
RestartSec=3
MemoryMax=260M
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/quarkscan
[Install]
WantedBy=multi-user.target
X
$SSH "systemctl daemon-reload && systemctl enable quarkscan >/dev/null 2>&1; systemctl restart quarkscan && sleep 4 && systemctl is-active quarkscan && curl -s -m 10 127.0.0.1:$PORT/healthz; echo"
H80="server { listen 80; listen [::]:80; server_name $DOMAIN www.$DOMAIN; location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; } location ^~ /owner- { access_log off; return 301 https://$DOMAIN\$request_uri; } location / { return 301 https://$DOMAIN\$request_uri; } }"
if ! $SSH "[ -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]"; then
  echo "== certificate"
  $SSH "echo '$H80' > /etc/nginx/conf.d/$DOMAIN.conf && nginx -t && systemctl reload nginx && sleep 3 && (certbot certonly --webroot -w $ACME -d $DOMAIN -d www.$DOMAIN --non-interactive --agree-tos --register-unsafely-without-email || certbot certonly --webroot -w $ACME -d $DOMAIN --non-interactive --agree-tos --register-unsafely-without-email)" || { echo "NO CERTIFICATE YET: the domain does not point here yet. The app is running; run this script again once DNS answers."; exit 2; }
fi
$SSH "cat > /etc/nginx/conf.d/$DOMAIN.conf" <<X
limit_req_zone \$proxy_protocol_addr zone=quarkscan:10m rate=30r/s;
$H80
server {
  listen 127.0.0.1:8443 ssl proxy_protocol; server_name $DOMAIN www.$DOMAIN;
  ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem; ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
  include /etc/letsencrypt/options-ssl-nginx.conf; ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
  absolute_redirect off; client_max_body_size 8k;
  if (\$host = www.$DOMAIN) { return 301 https://$DOMAIN\$request_uri; }
  location / { proxy_pass http://127.0.0.1:$PORT; proxy_http_version 1.1; proxy_set_header Connection ""; proxy_set_header Host \$host; proxy_set_header X-Real-IP \$proxy_protocol_addr; proxy_read_timeout 120s; limit_req zone=quarkscan burst=120 nodelay; limit_req_status 429; add_header Strict-Transport-Security "max-age=31536000" always; }
  # the owner panel's page goes to the same server, but its address stays out of nginx's logs
  location ^~ /owner- { access_log off; error_log /dev/null crit; proxy_pass http://127.0.0.1:$PORT; proxy_http_version 1.1; proxy_set_header Connection ""; proxy_set_header Host \$host; proxy_set_header X-Real-IP \$proxy_protocol_addr; proxy_read_timeout 120s; limit_req zone=quarkscan burst=120 nodelay; limit_req_status 429; add_header Strict-Transport-Security "max-age=31536000" always; }
}
X
$SSH "chmod 640 /etc/nginx/conf.d/$DOMAIN.conf && nginx -t && systemctl reload nginx"
sleep 2; curl -s -o /dev/null -w "https://$DOMAIN -> %{http_code}\n" --max-time 20 "https://$DOMAIN/" || true
echo "The owner panel has no owner until a wallet signs in there: the first wallet that does becomes its only owner. To lock it to one wallet instead, add OWNER_WALLET=0x... to /etc/quarkscan.env and restart quarkscan."
echo ">>> OWNER PANEL, PRIVATE, DO NOT SHARE OR POST: https://$DOMAIN$($SSH "sed -n 's/^OWNER_PATH=//p' /etc/quarkscan.env | head -n 1")"
