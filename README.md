# basicTester

**Get a video demo of every feature you build — texted to your phone or saved to your Desktop.**

basicTester is a Claude Code plugin that watches what you build, opens a real browser, clicks through your new features step by step, and records the whole thing as a polished video demo. You see exactly where it clicks, what it's testing, and whether everything actually works — not just screenshots, real interaction.

Ship a feature. Get a video walkthrough on your phone 30 seconds later.

## What you get

After any UI change, basicTester:

1. **Reads your code changes** and figures out what you just built
2. **Plans the test** — maps out every click, every form fill, every expected outcome before touching the browser
3. **Opens a real browser** and clicks through the feature live (you watch it happen)
4. **Verifies everything actually works** — API responses came back 200, no console errors, the right elements appeared, form values saved correctly
5. **Records a video** with step-by-step captions ("Step 3: Clicking submit button") and green click indicators showing exactly where it's clicking
6. **Speeds it up 3x** and drops it on your Desktop or texts it to your phone

The video isn't a screen recording of a terminal. It's a real browser walkthrough — the kind of demo you'd record manually to show your team, except the agent does it for you every time.

## Install

```bash
claude plugin install --from https://github.com/akeildev/basicTester
```

Or from inside Claude Code:
```
/plugin marketplace add akeildev/basicTester
/plugin install basicTester@basicTester
```

Or manually:
```bash
git clone https://github.com/akeildev/basicTester.git
cd basicTester && ./install.sh
cp skills/test-feature/SKILL.md ~/.claude/commands/test-feature.md
```

Requires Node.js 18+ and ffmpeg (`brew install ffmpeg`).

## Usage

```bash
# Just test whatever you changed — video lands on your Desktop
/test-feature http://localhost:3000

# Tell it what to focus on
/test-feature http://localhost:3000 --feature "new checkout flow"

# Get the video texted to your phone
/test-feature http://localhost:3000 --deliver imessage

# Attach the video + test report to your GitHub PR
/test-feature http://localhost:3000 --deliver pr

# Desktop + text + PR all at once
/test-feature http://localhost:3000 --deliver all
```

## Configure it once, forget about it

On first run with `--deliver imessage`, it asks for your phone number and saves it. After that, every video goes straight to your phone — no prompts.

Edit `~/.basictester-config.json` to set your defaults:

```json
{
  "phone": "+15551234567",
  "speed": 3,
  "deliver": "desktop",
  "devServerUrl": "http://localhost:3000"
}
```

Set `"deliver": "imessage"` and every test run texts you the video automatically. Set `"deliver": "all"` and it saves to Desktop, texts you, and attaches to your PR.

## What the video looks like

- **Step captions** at the bottom of every frame — "STEP 4: Filling in email field"
- **Green click indicators** that pulse at every click point so you can follow along
- **3x speed by default** (configurable with `--speed`) — a 2-minute test becomes a 40-second video
- **Real browser, real interactions** — not a slideshow of screenshots

## When to use it

- **After every PR** — attach a video demo so reviewers can see the feature working without cloning the branch
- **After finishing a feature** — verify it actually works end-to-end before calling it done
- **On staging** — point it at any URL and watch it click through your app
- **Before a demo** — generate a polished walkthrough video in seconds

## What it actually verifies (not just screenshots)

basicTester doesn't just look at the page. It checks:

- **Visual** — text appeared, elements visible/hidden, correct content rendered
- **API/Network** — right requests fired, got 200 responses, no failed requests
- **Console** — no JavaScript errors or uncaught exceptions
- **State** — form values correct, checkboxes checked, URL changed as expected
- **Element counts** — right number of list items, cards, rows rendered

If something fails, it captures a full debug bundle (screenshot + console logs + network logs + accessibility tree) and tells you *why* it failed, not just that it did.

## How it works under the hood

basicTester bundles its own browser automation engine built on Playwright. No external dependencies — everything is self-contained in the plugin.

The engine provides 30+ commands: navigation, element snapshots with versioned refs, clicking, typing, smart form filling (finds fields by label), 17 assertion kinds, 15 semantic intents (like "accept cookies" or "submit form"), console/network log inspection, visual diffing, and more.

The browser always runs headed. You see it working in real time.
