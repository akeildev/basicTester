# test-feature

Claude Code plugin that tests UI features by actually clicking through them in a real browser, recording video, and producing artifacts for GitHub PRs.

## What it does

After you build a UI feature, run `/test-feature:test-feature` and it will:

1. Analyze your code changes to understand what you built
2. Plan a test — what to click, what to expect at each step
3. Open a real browser (headed, you watch it live)
4. Click through the feature, fill forms, trigger actions
5. Verify at every level: visual, API responses, console errors, state
6. Record the entire session as video
7. Speed up the video (3x default) and deliver it to Desktop, iMessage, or your PR

## Install

```bash
git clone https://github.com/YOUR_ORG/test-feature.git
cd test-feature
./install.sh
```

Requirements: Node.js 18+, Chrome/Chromium (auto-installed by Playwright), ffmpeg (optional, for video speed-up).

## Usage

```bash
# Test a feature on your local dev server
/test-feature:test-feature http://localhost:3000

# Specify what to test
/test-feature:test-feature http://localhost:3000 --feature "new color picker in settings"

# Speed up video 5x and save to Desktop
/test-feature:test-feature http://localhost:3000 --speed 5 --deliver desktop

# Send demo video via iMessage
/test-feature:test-feature http://localhost:3000 --deliver imessage

# Attach to current GitHub PR
/test-feature:test-feature http://localhost:3000 --deliver pr

# All delivery options
/test-feature:test-feature http://localhost:3000 --deliver all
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
