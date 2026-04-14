#!/bin/bash
set -e

echo "=== test-feature plugin installer ==="
echo ""

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# Check Node.js
if ! command -v node &>/dev/null; then
  echo "ERROR: Node.js is required. Install from https://nodejs.org"
  exit 1
fi

NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
  echo "ERROR: Node.js 18+ required (found v$NODE_VERSION)"
  exit 1
fi

# Install engine dependencies
echo "Installing engine dependencies..."
cd "$SCRIPT_DIR/engine"
npm install --silent 2>&1 | tail -1

# Install Playwright Chromium
echo "Installing Chromium for browser automation..."
npx playwright install chromium 2>&1 | tail -3

# Check ffmpeg for video speed-up
if ! command -v ffmpeg &>/dev/null; then
  echo ""
  if command -v brew &>/dev/null; then
    read -p "ffmpeg not found (needed for video speed-up). Install via brew? [Y/n] " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Nn]$ ]]; then
      brew install ffmpeg
    fi
  else
    echo "NOTE: ffmpeg not found. Video speed-up will copy raw video instead."
    echo "  macOS:  brew install ffmpeg"
    echo "  Linux:  sudo apt install ffmpeg"
  fi
else
  echo "ffmpeg found: $(which ffmpeg)"
fi

echo ""
echo "=== Installation complete ==="
echo ""
echo "To use with Claude Code:"
echo ""
echo "  Option 1: Load directly (for testing)"
echo "    claude --plugin-dir $SCRIPT_DIR"
echo ""
echo "  Option 2: Add as marketplace (for permanent use)"
echo "    /plugin marketplace add <your-github-user>/test-feature"
echo "    /plugin install test-feature@test-feature"
echo ""
echo "  Then run:"
echo "    /test-feature:test-feature http://localhost:3000 --feature \"your feature\""
echo ""
