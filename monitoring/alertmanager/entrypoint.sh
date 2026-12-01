#!/bin/sh
# Builds the real Alertmanager config from the template and the environment.
set -eu

OUT=/alertmanager/alertmanager.generated.yml

if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
  sed -e "s|__TELEGRAM_BOT_TOKEN__|${TELEGRAM_BOT_TOKEN}|" \
      -e "s|__TELEGRAM_CHAT_ID__|${TELEGRAM_CHAT_ID}|" \
      /etc/alertmanager/alertmanager.yml > "$OUT"
  echo "Alertmanager: sending alerts to Telegram"
else
  echo "Alertmanager: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set, alerts only show in Prometheus and Grafana" >&2
  printf 'route:\n  receiver: "none"\nreceivers:\n  - name: "none"\n' > "$OUT"
fi

exec /bin/alertmanager --config.file="$OUT" --storage.path=/alertmanager "$@"
