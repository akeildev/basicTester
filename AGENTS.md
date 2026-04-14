# basicTester

Automated UI/UX feature testing with real browser interaction, video recording, step captions, and click indicators. Tests features by actually clicking through them — not just screenshots.

## Quick Setup

```bash
git clone https://github.com/akeildev/basicTester.git
cd basicTester && ./install.sh
```

Then add to Claude Code:

```bash
# Copy the skill into your Claude commands
cp skills/test-feature/SKILL.md ~/.claude/commands/test-feature.md
```

That's it. Now you have `/test-feature` available in Claude Code.

## First Run Setup

On first run, basicTester will ask you a few questions to save your preferences:

### Phone Number (for iMessage delivery)
If you want demo videos sent to your phone via iMessage:
```
/test-feature http://localhost:3000 --deliver imessage
```
It will ask for your phone number once and save it to `~/.basictester-config.json` for future runs.

### Preferences File

basicTester stores preferences in `~/.basictester-config.json`:

```json
{
  "phone": "+15551234567",
  "speed": 3,
  "deliver": "desktop",
  "devServerUrl": "http://localhost:3000"
}
```

Create this file manually to skip the setup questions, or let basicTester create it on first use.

## When to Use

### After every new PR
Add this to your workflow — after pushing a PR, run:
```
/test-feature http://localhost:3000 --deliver pr
```
This attaches a video demo + test report directly to your GitHub PR as a comment.

### When new features are done
After finishing a feature, verify it actually works:
```
/test-feature http://localhost:3000 --feature "new checkout flow"
```
The video lands on your Desktop at 3x speed. Send it to your team or attach to the PR.

### When testing staging
Point it at any URL:
```
/test-feature https://staging.myapp.com --feature "login and dashboard"
```

### Automated after every commit (hook)
Add to your Claude Code settings to auto-run after code changes:
```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "echo 'Run /test-feature to verify your changes'"
          }
        ]
      }
    ]
  }
}
```

## Commands

```bash
# Basic — test a feature, video saved to Desktop at 3x
/test-feature http://localhost:3000

# Specify what to test
/test-feature http://localhost:3000 --feature "signup form validation"

# Send video to your phone
/test-feature http://localhost:3000 --deliver imessage

# Attach to current GitHub PR
/test-feature http://localhost:3000 --deliver pr

# All delivery methods (Desktop + iMessage + PR)
/test-feature http://localhost:3000 --deliver all

# Custom speed
/test-feature http://localhost:3000 --speed 5
```

## What It Does (Step by Step)

1. **Pre-plans** every step before touching the browser — knows what to click, what to expect
2. **Opens a real browser** (headed — you watch it live)
3. **Shows step captions** at the bottom of the screen ("STEP 3: Clicking submit button")
4. **Shows green click indicators** at every click point
5. **Actually clicks through** the feature — fills forms, clicks buttons, navigates pages
6. **Verifies at every level** — not just screenshots:
   - Visual: text visible, elements shown/hidden
   - API: correct requests fired, 200 responses
   - Console: no JS errors
   - State: form values correct, checkboxes checked
7. **Records video** of the entire walkthrough
8. **Speeds up 3x** and saves to Desktop
9. **Generates a test report** with pass/fail per step

## What It Produces

```
test-feature-artifacts/
├── demo.mp4              # 3x speed video with captions + click indicators
├── TEST-PLAN.md          # Pre-planned steps
├── DEMO-REPORT.md        # Pass/fail results per step
├── video/                # Raw recording
└── screenshots/          # Step-by-step evidence
```

## Requirements

- Node.js 18+
- Chrome/Chromium (auto-installed by Playwright)
- ffmpeg (optional, for video speed-up — `brew install ffmpeg`)

## Installation Methods

### Method 1: Copy skill file (simplest)
```bash
git clone https://github.com/akeildev/basicTester.git
cd basicTester && ./install.sh
cp skills/test-feature/SKILL.md ~/.claude/commands/test-feature.md
```

### Method 2: Plugin directory
```bash
git clone https://github.com/akeildev/basicTester.git ~/basicTester
cd ~/basicTester && ./install.sh
claude --plugin-dir ~/basicTester
```

### Method 3: Claude Code marketplace (coming soon)
```
/plugin marketplace add akeildev/basicTester
/plugin install basicTester
```
