---
name: test-feature
description: >
  Test UI/UX features by actually clicking through them in a real browser while
  recording video. Analyzes code changes to understand what was built, plans a
  test path, opens a headed browser with video recording, clicks through every
  step of the feature, runs assertions at every level (visual, API, console,
  state), checks logs, diagnoses failures, and produces a video demo + test
  report. Video is sped up and delivered to Desktop, iMessage, or GitHub PR.
  Triggers: "test this feature", "demo this change", "verify the UI works",
  "record a feature demo", "generate PR demo", "test the new UI".
argument-hint: "<dev-server-url> [--feature 'description'] [--speed 3] [--deliver desktop|imessage|pr|all]"
allowed-tools:
  - Read
  - Write
  - Bash
  - Grep
  - Glob
  - Agent
  - AskUserQuestion
---

<objective>
After a UI/UX change, actually USE the new feature in a real browser — click through it, fill forms, trigger actions, and verify at every level that it actually works. Record the entire walkthrough as video. Produce a test report with pass/fail evidence. Deliver the video to Desktop, iMessage, or a GitHub PR.

This is NOT a screenshot walkthrough. You must think about what each feature should do, interact with it like a real user, and verify outcomes at the visual, API, console, and state levels.
</objective>

<engine_setup>
The browser engine is at the plugin root under `engine/`. It provides a CLI at `engine/cli.mjs`.

**Find the plugin directory:**
```bash
# The plugin is installed at one of these locations:
PLUGIN_DIR="$HOME/.claude/plugins/test-feature"
[ -d "$PLUGIN_DIR/engine" ] || PLUGIN_DIR="$(find "$HOME" -maxdepth 3 -name 'test-feature' -type d 2>/dev/null | head -1)"
```

**Ensure dependencies are installed:**
```bash
cd "$PLUGIN_DIR/engine" && [ -d node_modules ] || npm install --silent
```

**CLI commands** — all use `node "$PLUGIN_DIR/engine/cli.mjs" <command> [args]`:

| Command | Purpose |
|---------|---------|
| `start --url <url> --video <dir>` | Launch browser (headed) with video recording |
| `stop` | Stop browser, save video |
| `navigate <url>` | Go to URL |
| `snapshot [--mode interactive\|form\|errors\|headings]` | Get versioned refs (@v1:e1, @v1:e2...) |
| `click-ref @vN:eM` | Click element by ref |
| `fill-ref @vN:eM "text"` | Type into element by ref |
| `hover-ref @vN:eM` | Hover element by ref |
| `click <selector>` | Click by CSS selector |
| `type <selector> "text" [--submit]` | Type into field |
| `press <key>` | Press keyboard key |
| `caption [step-num] "description"` | Set step caption overlay on page (visible in video) |
| `clear-caption` | Remove caption overlay |
| `screenshot [path] [--full-page]` | Take screenshot |
| `assert '<checks-json>'` | Run assertions (17 kinds) |
| `wait-for <condition> [value] [--timeout N]` | Wait for condition |
| `analyze-form` | Discover form fields and labels |
| `fill-form '<values-json>' [--submit]` | Smart form fill by label |
| `act <intent>` | Semantic action (15 intents) |
| `find --text\|--role\|--selector <val>` | Find elements |
| `console [--clear]` | Get console logs |
| `network [--filter errors]` | Get network logs |
| `eval '<js>'` | Evaluate JavaScript |
| `accessibility-tree` | Get semantic page structure |
| `visual-diff --name <name>` | Visual regression test |
| `debug-bundle` | Full diagnostic snapshot on failure |
| `session-summary` | Session statistics |

**Assertion kinds** (for `assert`):
`url_contains`, `text_visible`, `text_hidden`, `selector_visible`, `selector_hidden`,
`value_equals`, `checked`, `element_count`, `no_console_errors`, `no_failed_requests`,
`request_url_seen`, `response_status`, `console_message_matches`, `network_count`,
`console_count`, `no_console_errors_since`, `no_failed_requests_since`

**Wait conditions** (for `wait-for`):
`delay`, `selector_visible`, `selector_hidden`, `url_contains`, `text_visible`,
`text_hidden`, `network_idle`, `request_completed`, `element_count`, `region_stable`

**Semantic intents** (for `act`):
`submit_form`, `close_dialog`, `primary_cta`, `search_field`, `next_step`, `dismiss`,
`auth_action`, `back_navigation`, `fill_email`, `fill_password`, `fill_username`,
`accept_cookies`, `main_content`, `pagination_next`, `pagination_prev`

**Snapshot modes** (for `snapshot --mode`):
`interactive` (default), `form`, `dialog`, `navigation`, `errors`, `headings`, `visible_only`

**CRITICAL RULES:**
1. Always re-snapshot after page changes. Old refs (@v1:eN) become stale after navigation/clicks.
2. Browser always runs headed — you and the user see it live.
3. Add `wait-for delay 500` between major actions so the video is watchable.
4. On failure, run `debug-bundle` before moving on.
5. **Always set a caption before each step** using `caption <N> "description"`. This makes the video self-documenting — viewers see what the agent is doing and why.
6. **Clicks show a red ripple indicator** automatically at the click coordinates. No action needed — it's built into every `click`, `click-ref`, and `act` command.
7. **Always export to Desktop at 3x speed** after the test completes. Additional delivery (iMessage, PR) is additive.
</engine_setup>

<process>

## Phase 1: Parse Arguments and Setup

Parse `$ARGUMENTS` for:
- `<url>` — dev server URL (required)
- `--feature "description"` — what to test (optional, will auto-detect from git diff)
- `--speed N` — video speed multiplier (default: 3)
- `--deliver desktop|imessage|pr|all` — where to send the video (default: desktop)

Create artifacts directory:
```bash
mkdir -p ./test-feature-artifacts/screenshots
```

Ensure engine dependencies:
```bash
cd "$PLUGIN_DIR/engine" && [ -d node_modules ] || npm install --silent
```

## Phase 2: Analyze What Changed

Understand the feature being tested:

1. If `--feature` was provided, use that description
2. Otherwise, analyze recent code changes:
   ```bash
   git diff --name-only HEAD~1 | grep -E '\.(tsx?|jsx?|vue|svelte|html|css|scss)$'
   ```
3. Read the changed files to understand what the feature does
4. Synthesize a description: "Added X component that does Y when user does Z"

## Phase 3: Pre-Plan Every Step Before Touching the Browser

**This is critical.** Before launching the browser, write out a concrete, numbered action plan with the exact commands you anticipate running. This is your source of truth — the video captions will match these steps.

Think through the entire user journey in advance:

1. **What is the goal?** (from Phase 2 or `--feature`)
2. **What is the starting URL?**
3. **What is the exact sequence of actions?**

Write a plan like this to `./test-feature-artifacts/TEST-PLAN.md`:

```markdown
# Test Plan: [feature description]

## Starting URL: http://localhost:3000

## Planned Steps

| Step | Caption | Action | Command | Expected Outcome |
|------|---------|--------|---------|-----------------|
| 1 | Opening homepage | Navigate to URL | `navigate http://localhost:3000` | Page loads, title visible |
| 2 | Checking page loaded | Verify elements | `assert text_visible "Welcome"` | Welcome text present |
| 3 | Clicking Settings link | Click nav item | `snapshot` → `click-ref @vN:eM` | Navigate to /settings |
| 4 | Verifying Settings page | Check URL + content | `assert url_contains "/settings"` | Settings page loads |
| 5 | Clicking Appearance tab | Click tab | `snapshot` → `click-ref @vN:eM` | Appearance panel shows |
| 6 | Testing color picker | Click color wheel | `snapshot` → `click-ref @vN:eM` | Color picker opens |
| 7 | Selecting a color | Click color swatch | `click-ref @vN:eM` | Color updates |
| 8 | Verifying color applied | Check state | `assert selector_visible ".selected-color"` | New color shown |
| 9 | Final verification | Check no errors | `assert no_console_errors, no_failed_requests` | Clean |

## Edge Cases
- Submit empty form → expect validation
- Click back → expect state preserved
```

**Available commands to plan with:**
- `navigate <url>` — go to a page
- `snapshot` → `click-ref @vN:eM` — snapshot elements, then click by ref
- `fill-ref @vN:eM "text"` — type into a field
- `fill-form '{"Label":"value"}' --submit` — smart form fill
- `act <intent>` — semantic action (submit_form, accept_cookies, etc.)
- `press Enter/Tab/Escape` — keyboard input
- `scroll --direction down --amount 500` — scroll the page
- `assert '[{"kind":"..."}]'` — verify outcomes
- `wait-for <condition> [value]` — wait for state change
- `find --text "..." / --role button` — discover elements
- `console` / `network` — check logs

**The plan is your source of truth, but you handle deviations.** If a snapshot shows different elements than expected, or a page doesn't load as anticipated, adapt — re-snapshot, find the correct element, adjust the caption, and continue. Don't blindly follow a broken plan. Log any deviations in the report.

## Phase 4: Start Browser Engine

```bash
node "$PLUGIN_DIR/engine/cli.mjs" start --url "$URL" --video ./test-feature-artifacts
```

Wait for "Engine started" confirmation. If the URL was provided, the browser navigates there automatically.

## Phase 5: Execute — Actually USE the Feature and VERIFY It Works

For EACH step in your test plan, follow this verification-first loop:

### 5a. Set the caption for this step
Before each action, set a visible caption on the page so the video shows what's happening:
```bash
node "$PLUGIN_DIR/engine/cli.mjs" caption 1 "Navigating to login page"
```
The caption appears as a bar at the bottom of the browser window with the step number and description. It stays visible until you set the next caption or clear it. This makes the video self-documenting.

### 5b. State what should happen
Before each action, reason: "If I click this button, I expect the API to return 200, a success message to appear, and no console errors."

### 5c. Interact — actually USE the feature
```bash
node "$PLUGIN_DIR/engine/cli.mjs" snapshot
# Read the refs output, identify the element to interact with
node "$PLUGIN_DIR/engine/cli.mjs" caption 2 "Clicking the login button"
node "$PLUGIN_DIR/engine/cli.mjs" click-ref @v1:e3
# Click shows a red ripple indicator at the click point in the video
# OR: fill-ref @v1:e1 "hello@example.com"
# OR: fill-form '{"Email":"test@example.com","Password":"test123"}' --submit
# OR: act submit_form
node "$PLUGIN_DIR/engine/cli.mjs" wait-for delay 500
```

**Every click shows a red ripple animation** at the exact click coordinates, so the video viewer can see exactly where the agent is clicking.

### 5c. Verify the outcome at EVERY level

```bash
# VISUAL: Did the right things appear/disappear?
node "$PLUGIN_DIR/engine/cli.mjs" assert '[{"kind":"text_visible","text":"Success"},{"kind":"selector_hidden","selector":".loading"}]'

# URL: Did we navigate where expected?
node "$PLUGIN_DIR/engine/cli.mjs" assert '[{"kind":"url_contains","text":"/dashboard"}]'

# API/NETWORK: Did the right requests fire and succeed?
node "$PLUGIN_DIR/engine/cli.mjs" network
node "$PLUGIN_DIR/engine/cli.mjs" assert '[{"kind":"request_url_seen","url":"/api/data"},{"kind":"no_failed_requests"}]'

# CONSOLE: Any JS errors?
node "$PLUGIN_DIR/engine/cli.mjs" console
node "$PLUGIN_DIR/engine/cli.mjs" assert '[{"kind":"no_console_errors"}]'

# STATE: Did values update correctly?
node "$PLUGIN_DIR/engine/cli.mjs" assert '[{"kind":"value_equals","selector":"input[name=email]","value":"test@example.com"}]'
```

### 5e. Diagnose failures (don't just note them)
```bash
node "$PLUGIN_DIR/engine/cli.mjs" debug-bundle
node "$PLUGIN_DIR/engine/cli.mjs" eval 'document.querySelector(".error")?.textContent'
```

### 5f. Screenshot for the record
```bash
node "$PLUGIN_DIR/engine/cli.mjs" screenshot ./test-feature-artifacts/screenshots/step-N.png
```

### 5g. Test edge cases
- Submit empty forms → verify validation errors
- Check loading states → wait for spinners to appear then disappear
- Test back navigation → verify state is preserved

**Screenshots are evidence, not verification. The assertions, network checks, console logs, and state inspections ARE the verification.**

## Phase 6: Stop Engine, Speed Up, and Export to Desktop

```bash
# Clear any remaining caption
node "$PLUGIN_DIR/engine/cli.mjs" clear-caption

# Stop engine (saves video)
node "$PLUGIN_DIR/engine/cli.mjs" stop

# Speed up video (3x default, configurable via --speed)
node "$PLUGIN_DIR/deliver/video-post.mjs" \
  --input ./test-feature-artifacts/video \
  --output ./test-feature-artifacts/demo.mp4 \
  --speed ${SPEED:-3}

# ALWAYS export to Desktop by default
cp ./test-feature-artifacts/demo.mp4 ~/Desktop/feature-demo-$(date +%Y%m%d-%H%M%S).mp4
```

The sped-up video is ALWAYS saved to Desktop. Additional delivery options are additive.

## Phase 7: Report + Additional Delivery

Write `./test-feature-artifacts/DEMO-REPORT.md` with:
- Feature description
- Step-by-step results table (Step | Action | Expected | Result | Status)
- Console errors (if any)
- Network failures (if any)
- Overall verdict: PASS or FAIL

Then handle additional delivery if `--deliver` was specified:

**imessage**: Use AskUserQuestion to get phone number (first time only). Save to `$PLUGIN_DIR/.imessage-config`. Then:
```bash
osascript -e 'tell application "Messages"
  set targetService to 1st account whose service type = iMessage
  set targetBuddy to participant "PHONE_NUMBER" of targetService
  send POSIX file "VIDEO_PATH" to targetBuddy
end tell'
```

**pr**: Attach to current GitHub PR:
```bash
PR_NUM=$(gh pr view --json number -q .number 2>/dev/null)
GIST_URL=$(gh gist create ./test-feature-artifacts/demo.mp4 --desc "Feature demo for PR #$PR_NUM" 2>/dev/null | tail -1)
gh pr comment $PR_NUM --body-file ./test-feature-artifacts/DEMO-REPORT.md
```

**all**: Do all three.

</process>

<success_criteria>
The test is complete when:
- Every step in the test plan has been executed and verified
- Assertions passed at visual, API, console, and state levels
- Video recording captured the full walkthrough
- Video was sped up and delivered to the specified destination
- DEMO-REPORT.md contains step-by-step evidence
- Any failures were diagnosed with root cause, not just "assertion failed"
</success_criteria>
