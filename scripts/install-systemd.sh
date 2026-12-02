#!/bin/bash
# Install Systemd user services for ClawOS

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
SERVICE_DIR="$HOME/.config/systemd/user"
DSH_PROJECT_DIR="${DSH_PROJECT_DIR:-$HOME/.local/share/clawos/dsh/deepseek-harness}"
DSH_HOME="${DSH_HOME:-$HOME/.local/share/clawos/dsh/dsh-home}"
mkdir -p "$SERVICE_DIR"

install_template() {
  local template="$1"
  local target="$2"
  echo "Installing ${target}..."
  sed -e "s|__PROJECT_DIR__|${PROJECT_DIR}|g" \
      -e "s|__HOME__|${HOME}|g" \
      -e "s|__DSH_PROJECT_DIR__|${DSH_PROJECT_DIR}|g" \
      -e "s|__DSH_HOME__|${DSH_HOME}|g" \
      "$SCRIPT_DIR/$template" > "$SERVICE_DIR/$target"
}

install_template "clawos.service.template" "clawos.service"
install_template "clawos-filebrowser.service.template" "clawos-filebrowser.service"
install_template "clawos-alist.service.template" "clawos-alist.service"
install_template "clawos-watchdog.service.template" "clawos-watchdog.service"
install_template "clawos-watchdog.timer.template" "clawos-watchdog.timer"
install_template "clawos-display-inhibit.service.template" "clawos-display-inhibit.service"
install_template "remote-desktop-watchdog.service.template" "remote-desktop-watchdog.service"
install_template "remote-desktop-watchdog.timer.template" "remote-desktop-watchdog.timer"

DSH_SERVICE_INSTALLED=false
if [[ -f "$DSH_PROJECT_DIR/apps/cli/src/bin.ts" ]]; then
  mkdir -p "$HOME/.clawos"
  install_template "clawos-dsh.service.template" "clawos-dsh.service"
  DSH_SERVICE_INSTALLED=true
else
  echo "Skipping clawos-dsh.service: DSH checkout not found at ${DSH_PROJECT_DIR}"
fi

echo "Reloading systemd user daemon..."
systemctl --user daemon-reload

echo "Enabling and starting services..."
systemctl --user enable --now clawos.service
systemctl --user enable --now clawos-filebrowser.service
systemctl --user enable --now clawos-watchdog.timer
systemctl --user enable --now clawos-display-inhibit.service
systemctl --user enable --now remote-desktop-watchdog.timer
if [[ "$DSH_SERVICE_INSTALLED" == true ]]; then
  systemctl --user enable --now clawos-dsh.service
fi

echo "Checking status..."
systemctl --user status clawos.service --no-pager
systemctl --user status clawos-filebrowser.service --no-pager
systemctl --user status clawos-watchdog.timer --no-pager
systemctl --user status clawos-display-inhibit.service --no-pager
systemctl --user status remote-desktop-watchdog.timer --no-pager
if [[ "$DSH_SERVICE_INSTALLED" == true ]]; then
  systemctl --user status clawos-dsh.service --no-pager
fi

echo "Running health check..."
"$SCRIPT_DIR/health-check.sh"

echo ""
echo "======================================"
echo "ClawOS is now running persistently!"
echo "Access it at: http://localhost:3001"
echo "======================================"
