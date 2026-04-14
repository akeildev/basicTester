# basicTester

Test UI features by actually clicking through them in a real browser, recording video with step captions and click indicators.

## Install

### One-liner (recommended)
```bash
claude plugin install --from https://github.com/akeildev/basicTester
```

### Or manually
```bash
git clone https://github.com/akeildev/basicTester.git
cd basicTester && ./install.sh
cp skills/test-feature/SKILL.md ~/.claude/commands/test-feature.md
```

### Or from inside Claude Code
```
/plugin marketplace add akeildev/basicTester
/plugin install basicTester@basicTester
```

Requirements: Node.js 18+, ffmpeg (`brew install ffmpeg`)

## Usage

```bash
# Test a feature — video saved to Desktop at 3x speed
/test-feature http://localhost:3000

# Specify what to test
/test-feature http://localhost:3000 --feature "new signup form"

# Send video to your phone via iMessage
/test-feature http://localhost:3000 --deliver imessage

# Attach video + report to current GitHub PR
/test-feature http://localhost:3000 --deliver pr

# All delivery methods
/test-feature http://localhost:3000 --deliver all

# Custom speed
/test-feature http://localhost:3000 --speed 5
```

## First Run

On first use with `--deliver imessage`, it asks for your phone number and saves it to `~/.basictester-config.json`. Edit that file to set defaults:

```json
{
  "phone": "+15551234567",
  "speed": 3,
  "deliver": "desktop",
  "devServerUrl": "http://localhost:3000"
}
```

## What it produces

```
test-feature-artifacts/
├── demo.mp4                  # Sped-up video of the full walkthrough
├── TEST-PLAN.md              # What was tested and why
├── DEMO-REPORT.md            # Step-by-step results (pass/fail)
├── video/                    # Raw recording
└── screenshots/              # Step-by-step evidence
```

## How it works

The plugin bundles its own browser automation engine built on Playwright. No external dependencies on gsd-browser or agent-browser.

The engine provides 30+ commands for browser interaction: navigation, element snapshots with versioned refs, clicking, typing, form filling, 17 assertion kinds, 15 semantic intents, console/network log inspection, visual diffing, and more.

The browser always runs headed — you see it working in real time.

## Engine CLI (for advanced use)

You can also use the engine directly:

```bash
cd test-feature/engine
node cli.mjs start --url http://localhost:3000 --video ./artifacts
node cli.mjs snapshot
node cli.mjs click-ref @v1:e3
node cli.mjs assert '[{"kind":"text_visible","text":"Welcome"}]'
node cli.mjs console
node cli.mjs network
node cli.mjs screenshot ./step.png
node cli.mjs stop
```
