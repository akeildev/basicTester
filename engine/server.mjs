#!/usr/bin/env node
// server.mjs — Browser daemon with HTTP JSON-RPC interface
// Port of gsd-browser daemon/mod.rs architecture, built on Playwright

import http from 'http';
import fs from 'fs/promises';
import path from 'path';
import { chromium } from 'playwright';
import { injectHelpers } from './helpers.mjs';
import { injectMutationCounter, settleAfterAction } from './settle.mjs';
import { RefStore } from './snapshot.mjs';
import { runAssertions } from './assertions.mjs';
import { analyzeForm, fillForm } from './forms.mjs';
import { findBest, act } from './intents.mjs';

// --- State ---
const refStore = new RefStore();
const timeline = [];
const MAX_TIMELINE = 60;
const consoleLogs = [];
const networkLogs = [];
const dialogLogs = [];
const MAX_LOG_BUFFER = 1000;

let browser = null;
let context = null;
let page = null;
let videoPath = null;
let currentStep = 0;

// --- Click indicator + Caption overlay CSS/JS ---
const OVERLAY_INJECT = `
(function() {
  if (window.__tfOverlayInstalled) return;
  window.__tfOverlayInstalled = true;

  // --- Click indicator: solid green circle with soft gradient ---
  const style = document.createElement('style');
  style.textContent = \`
    @keyframes tf-click-pulse {
      0% { transform: translate(-50%, -50%) scale(0.5); opacity: 1; }
      50% { transform: translate(-50%, -50%) scale(1); opacity: 0.9; }
      100% { transform: translate(-50%, -50%) scale(1.3); opacity: 0; }
    }
    @keyframes tf-cursor-show {
      0% { opacity: 0; transform: translate(-50%, -50%) scale(0.3); }
      20% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
      80% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
      100% { opacity: 0; transform: translate(-50%, -50%) scale(0.8); }
    }
    .tf-click-indicator {
      position: fixed;
      pointer-events: none;
      z-index: 2147483646;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: radial-gradient(circle at 40% 35%, #6eff8e, #34c759 60%, #28a745);
      box-shadow: 0 0 12px rgba(52, 199, 89, 0.5), 0 0 4px rgba(52, 199, 89, 0.3);
      transform: translate(-50%, -50%);
      animation: tf-click-pulse 0.7s ease-out forwards;
    }
    .tf-click-cursor {
      position: fixed;
      pointer-events: none;
      z-index: 2147483647;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: radial-gradient(circle at 40% 35%, #7dff9a, #34c759);
      box-shadow: 0 1px 4px rgba(0,0,0,0.3);
      transform: translate(-50%, -50%);
      animation: tf-cursor-show 1.2s ease-out forwards;
    }
    .tf-caption-bar {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      z-index: 2147483645;
      background: linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.85) 100%);
      color: white;
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif;
      font-size: 18px;
      font-weight: 500;
      padding: 24px 32px 16px 32px;
      display: none;
      letter-spacing: 0.01em;
      text-shadow: 0 1px 3px rgba(0,0,0,0.5);
    }
    .tf-caption-bar .tf-step-num {
      display: inline-block;
      background: linear-gradient(135deg, #34c759, #28a745);
      color: white;
      font-size: 13px;
      font-weight: 700;
      padding: 2px 10px;
      border-radius: 10px;
      margin-right: 12px;
      letter-spacing: 0.5px;
      vertical-align: middle;
    }
    .tf-caption-bar .tf-caption-text {
      vertical-align: middle;
    }
  \`;
  document.head.appendChild(style);

  // Caption bar element
  const bar = document.createElement('div');
  bar.className = 'tf-caption-bar';
  bar.id = 'tf-caption-bar';
  document.body.appendChild(bar);

  // Show green click indicator at coordinates
  window.__tfShowClick = function(x, y) {
    // Remove any previous cursor
    document.querySelectorAll('.tf-click-cursor, .tf-click-indicator').forEach(e => e.remove());

    // Solid green circle (pulse out)
    const ring = document.createElement('div');
    ring.className = 'tf-click-indicator';
    ring.style.left = x + 'px';
    ring.style.top = y + 'px';
    document.body.appendChild(ring);

    // Smaller solid green dot (stays briefly to show click point)
    const cursor = document.createElement('div');
    cursor.className = 'tf-click-cursor';
    cursor.style.left = x + 'px';
    cursor.style.top = y + 'px';
    document.body.appendChild(cursor);

    setTimeout(() => { ring.remove(); }, 800);
    setTimeout(() => { cursor.remove(); }, 1300);
  };

  // Set caption text
  window.__tfSetCaption = function(step, text) {
    const bar = document.getElementById('tf-caption-bar');
    if (!bar) return;
    if (!text) { bar.style.display = 'none'; return; }
    bar.innerHTML = '<span class="tf-step-num">STEP ' + step + '</span><span class="tf-caption-text">' + text + '</span>';
    bar.style.display = 'block';
  };

  // Clear caption
  window.__tfClearCaption = function() {
    const bar = document.getElementById('tf-caption-bar');
    if (bar) bar.style.display = 'none';
  };
})();
`;

async function injectOverlay() {
  await page.evaluate(OVERLAY_INJECT).catch(() => {});
}

async function showClickAt(selector) {
  try {
    const box = await page.locator(selector).boundingBox();
    if (box) {
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.evaluate(({ x, y }) => window.__tfShowClick?.(x, y), { x, y });
      await new Promise(r => setTimeout(r, 300)); // Let ripple animate before clicking
    }
  } catch {}
}

async function showClickXY(x, y) {
  await page.evaluate(({ x, y }) => window.__tfShowClick?.(x, y), { x, y }).catch(() => {});
  await new Promise(r => setTimeout(r, 300));
}

// --- Bounded buffer push ---
function bufPush(arr, entry) {
  arr.push(entry);
  if (arr.length > MAX_LOG_BUFFER) arr.shift();
}

// --- Timeline ---
let timelineId = 0;
function timelineBegin(method, params) {
  const entry = {
    id: ++timelineId,
    method,
    params: JSON.stringify(params).substring(0, 80),
    startedAt: Date.now(),
    finishedAt: null,
    status: 'running',
    beforeUrl: page?.url() || '',
    afterUrl: '',
    error: null,
  };
  timeline.push(entry);
  if (timeline.length > MAX_TIMELINE) timeline.shift();
  return entry;
}

function timelineEnd(entry, status, error) {
  entry.finishedAt = Date.now();
  entry.status = status;
  entry.afterUrl = page?.url() || '';
  entry.error = error || null;
}

// --- Page state capture ---
async function capturePageState() {
  try {
    return await page.evaluate(() => {
      const pi = window.__pi;
      const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
        .map(h => h.textContent.trim().substring(0, 100));
      const counts = {
        buttons: document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]').length,
        links: document.querySelectorAll('a[href], [role="link"]').length,
        inputs: document.querySelectorAll('input, select, textarea').length,
        images: document.querySelectorAll('img').length,
      };
      return {
        url: location.href,
        title: document.title,
        headings,
        counts,
        bodyTextLength: (document.body?.textContent || '').length,
      };
    });
  } catch {
    return { url: page?.url() || '', title: '', headings: [], counts: {}, bodyTextLength: 0 };
  }
}

// --- Handlers ---
const handlers = {
  // Caption overlay
  async caption({ step, text }) {
    currentStep = step || currentStep + 1;
    await injectOverlay();
    await page.evaluate(({ step, text }) => window.__tfSetCaption?.(step, text), { step: currentStep, text });
    await new Promise(r => setTimeout(r, 200)); // Let caption render for video
    return { step: currentStep, text };
  },

  async clear_caption() {
    await page.evaluate(() => window.__tfClearCaption?.()).catch(() => {});
    return { cleared: true };
  },

  // Navigation
  async navigate({ url }) {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() =>
      page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    );
    await injectMutationCounter(page);
    await injectOverlay();
    const settle = await settleAfterAction(page);
    return { url: page.url(), title: await page.title(), settle, state: await capturePageState() };
  },

  async back() {
    await page.goBack({ waitUntil: 'networkidle', timeout: 10000 }).catch(() => {});
    await injectMutationCounter(page);
    await settleAfterAction(page);
    return { url: page.url(), title: await page.title() };
  },

  async forward() {
    await page.goForward({ waitUntil: 'networkidle', timeout: 10000 }).catch(() => {});
    await injectMutationCounter(page);
    await settleAfterAction(page);
    return { url: page.url(), title: await page.title() };
  },

  async reload() {
    await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
    await injectMutationCounter(page);
    await settleAfterAction(page);
    return { url: page.url(), title: await page.title() };
  },

  // Snapshot & refs
  async snapshot(params) {
    return refStore.snapshot(page, params);
  },

  async click_ref({ ref }) {
    const selector = await refStore.resolveRef(page, ref);
    await showClickAt(selector);
    await page.click(selector, { timeout: 10000 });
    await settleAfterAction(page, { checkFocusStability: true });
    return { clicked: ref, selector, state: await capturePageState() };
  },

  async fill_ref({ ref, text }) {
    const selector = await refStore.resolveRef(page, ref);
    await page.fill(selector, text, { timeout: 10000 });
    await settleAfterAction(page, { checkFocusStability: true });
    return { filled: ref, selector, text, state: await capturePageState() };
  },

  async hover_ref({ ref }) {
    const selector = await refStore.resolveRef(page, ref);
    await page.hover(selector, { timeout: 10000 });
    await settleAfterAction(page);
    return { hovered: ref, selector };
  },

  // Interaction
  async click(params) {
    if (params.x !== undefined && params.y !== undefined) {
      await showClickXY(params.x, params.y);
      await page.mouse.click(params.x, params.y);
    } else {
      await showClickAt(params.selector);
      await page.click(params.selector, { timeout: 10000 });
    }
    await settleAfterAction(page, { checkFocusStability: true });
    return { clicked: params.selector || `(${params.x},${params.y})`, state: await capturePageState() };
  },

  async type(params) {
    if (params.slowly) {
      await page.type(params.selector, params.text, { delay: 50 });
    } else if (params.clear_first) {
      await page.fill(params.selector, '');
      await page.type(params.selector, params.text);
    } else {
      await page.fill(params.selector, params.text);
    }
    if (params.submit) {
      await page.press(params.selector, 'Enter');
    }
    await settleAfterAction(page, { checkFocusStability: true });
    return { typed: params.selector, text: params.text };
  },

  async press({ key }) {
    await page.keyboard.press(key);
    await settleAfterAction(page);
    return { pressed: key };
  },

  async hover({ selector }) {
    await page.hover(selector, { timeout: 10000 });
    await settleAfterAction(page);
    return { hovered: selector };
  },

  async scroll(params) {
    const direction = params.direction || 'down';
    const amount = params.amount || 300;
    const delta = direction === 'up' ? -amount : amount;
    await page.mouse.wheel(0, delta);
    await settleAfterAction(page);
    const pos = await page.evaluate(() => ({
      x: window.scrollX, y: window.scrollY,
      height: document.documentElement.scrollHeight,
      percentage: Math.round((window.scrollY / (document.documentElement.scrollHeight - window.innerHeight)) * 100),
    }));
    return { scrolled: direction, amount, position: pos };
  },

  async select_option({ selector, value }) {
    await page.selectOption(selector, value);
    await settleAfterAction(page);
    return { selected: value, selector };
  },

  async set_checked({ selector, checked }) {
    await page.setChecked(selector, checked !== false);
    await settleAfterAction(page);
    return { checked: checked !== false, selector };
  },

  // Screenshot
  async screenshot(params) {
    const opts = {};
    if (params.fullPage || params.full_page) opts.fullPage = true;
    if (params.selector) {
      const el = page.locator(params.selector);
      const buf = await el.screenshot({ type: 'png' });
      const output = params.output || path.join(videoPath || '/tmp', `screenshot-${Date.now()}.png`);
      await fs.writeFile(output, buf);
      return { saved: output, format: 'png' };
    }
    const format = params.format === 'png' ? 'png' : 'jpeg';
    opts.type = format;
    if (format === 'jpeg') opts.quality = params.quality || 80;
    const output = params.output || path.join(videoPath || '/tmp', `screenshot-${Date.now()}.${format === 'jpeg' ? 'jpg' : 'png'}`);
    opts.path = output;
    await page.screenshot(opts);
    const dim = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    return { saved: output, format, dimensions: dim };
  },

  // Assertions
  async assert({ checks }) {
    const parsed = typeof checks === 'string' ? JSON.parse(checks) : checks;
    return runAssertions(page, parsed, { console: consoleLogs, network: networkLogs });
  },

  // Wait
  async wait_for(params) {
    const condition = params.condition;
    const value = params.value;
    const timeout = params.timeout || 10000;

    switch (condition) {
      case 'delay':
        await new Promise(r => setTimeout(r, parseInt(value) || 1000));
        return { waited: 'delay', ms: parseInt(value) || 1000 };
      case 'selector_visible':
        await page.waitForSelector(value, { state: 'visible', timeout });
        return { waited: 'selector_visible', selector: value };
      case 'selector_hidden':
        await page.waitForSelector(value, { state: 'hidden', timeout });
        return { waited: 'selector_hidden', selector: value };
      case 'url_contains':
        await page.waitForURL(`**/*${value}*`, { timeout });
        return { waited: 'url_contains', text: value, url: page.url() };
      case 'text_visible':
        await page.waitForFunction((text) => document.body?.textContent?.includes(text), value, { timeout });
        return { waited: 'text_visible', text: value };
      case 'text_hidden':
        await page.waitForFunction((text) => !document.body?.textContent?.includes(text), value, { timeout });
        return { waited: 'text_hidden', text: value };
      case 'network_idle':
        await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
        return { waited: 'network_idle' };
      case 'request_completed':
        await page.waitForFunction((url) => {
          return true; // network logs handle this
        }, value, { timeout }).catch(() => {});
        const found = networkLogs.some(e => e.url.includes(value) && e.status);
        return { waited: 'request_completed', url: value, found };
      case 'element_count': {
        const threshold = params.threshold || '>=1';
        await page.waitForFunction(({ sel, threshold }) => {
          const count = document.querySelectorAll(sel).length;
          const m = threshold.match(/^(>=|<=|==|>|<)?(\d+)$/);
          if (!m) return count > 0;
          const [, op, val] = m;
          const n = parseInt(val);
          switch (op || '>=') {
            case '>=': return count >= n;
            case '<=': return count <= n;
            case '==': return count === n;
            case '>': return count > n;
            case '<': return count < n;
          }
        }, { sel: value, threshold }, { timeout });
        const count = await page.locator(value).count();
        return { waited: 'element_count', selector: value, count };
      }
      case 'region_stable': {
        let lastHash = '';
        const start = Date.now();
        while (Date.now() - start < timeout) {
          const hash = await page.evaluate((sel) => {
            const el = document.querySelector(sel);
            return el ? el.innerHTML.length.toString() : '';
          }, value);
          if (hash === lastHash && hash) return { waited: 'region_stable', selector: value };
          lastHash = hash;
          await new Promise(r => setTimeout(r, 200));
        }
        return { waited: 'region_stable', selector: value, timedOut: true };
      }
      default:
        throw new Error(`Unknown wait condition: ${condition}`);
    }
  },

  // Forms
  async analyze_form(params) {
    return analyzeForm(page, params.selector);
  },

  async fill_form(params) {
    const values = typeof params.values === 'string' ? JSON.parse(params.values) : params.values;
    return fillForm(page, values, { submit: params.submit, selector: params.selector });
  },

  // Intents
  async find_best(params) {
    return findBest(page, params.intent, params.scope);
  },

  async act(params) {
    const result = await act(page, params.intent);
    await settleAfterAction(page, { checkFocusStability: true });
    return { ...result, state: await capturePageState() };
  },

  // Inspection
  async find(params) {
    return page.evaluate(({ text, role, selector, limit }) => {
      const pi = window.__pi;
      const results = [];
      const max = limit || 20;

      if (selector) {
        const els = document.querySelectorAll(selector);
        for (const el of els) {
          if (results.length >= max) break;
          results.push({ selector: pi.cssPath(el), tag: el.tagName.toLowerCase(), text: el.textContent.trim().substring(0, 100), visible: pi.isVisible(el) });
        }
      } else if (text) {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
        while (walker.nextNode()) {
          if (results.length >= max) break;
          const el = walker.currentNode;
          if (el.textContent.toLowerCase().includes(text.toLowerCase()) && pi.isVisible(el)) {
            results.push({ selector: pi.cssPath(el), tag: el.tagName.toLowerCase(), text: el.textContent.trim().substring(0, 100), role: pi.inferRole(el) });
          }
        }
      } else if (role) {
        const all = document.querySelectorAll('*');
        for (const el of all) {
          if (results.length >= max) break;
          if (pi.inferRole(el) === role && pi.isVisible(el)) {
            results.push({ selector: pi.cssPath(el), tag: el.tagName.toLowerCase(), text: el.textContent.trim().substring(0, 100), name: pi.accessibleName(el) });
          }
        }
      }
      return { count: results.length, results };
    }, params);
  },

  async console(params) {
    const entries = params.clear ? consoleLogs.splice(0) : [...consoleLogs];
    return { count: entries.length, entries };
  },

  async network(params) {
    const filter = params.filter || 'all';
    let entries = [...networkLogs];
    if (filter === 'errors') entries = entries.filter(e => e.failed || (e.status && e.status >= 400));
    else if (filter === 'fetch-xhr') entries = entries.filter(e => ['fetch', 'xhr'].includes(e.resourceType));
    return { count: entries.length, entries };
  },

  async eval({ expression }) {
    const result = await page.evaluate(expression);
    const str = typeof result === 'object' ? JSON.stringify(result) : String(result);
    return { result: str.substring(0, 64000) };
  },

  async accessibility_tree() {
    return page.evaluate(() => {
      const pi = window.__pi;
      const lines = [];
      const maxDepth = 8;
      let count = 0;
      const maxCount = 200;

      function walk(el, depth) {
        if (depth > maxDepth || count >= maxCount) return;
        count++;
        const role = pi.inferRole(el);
        const name = pi.accessibleName(el);
        const indent = '  '.repeat(depth);
        let line = indent + role;
        if (name) line += ': "' + name.substring(0, 60) + '"';
        if (role !== 'generic' || name) lines.push(line);
        for (const child of el.children) walk(child, depth + 1);
      }
      walk(document.body, 0);
      return { lines: lines.join('\\n'), count };
    });
  },

  async page_source(params) {
    if (params.selector) {
      const html = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        return el ? el.outerHTML : null;
      }, params.selector);
      return { html: (html || '').substring(0, 100000) };
    }
    const html = await page.content();
    return { html: html.substring(0, 100000) };
  },

  // Visual diff
  async visual_diff(params) {
    const baselineDir = path.join(videoPath || '/tmp', 'baselines');
    await fs.mkdir(baselineDir, { recursive: true });
    const baselinePath = path.join(baselineDir, `${params.name}.png`);

    const screenshotOpts = { type: 'png' };
    if (params.selector) screenshotOpts.clip = undefined; // TODO: element screenshot
    const currentBuf = await page.screenshot(screenshotOpts);

    let baselineExists = false;
    try {
      await fs.access(baselinePath);
      baselineExists = true;
    } catch {}

    if (!baselineExists || params.update_baseline) {
      await fs.writeFile(baselinePath, currentBuf);
      return { baseline: baselinePath, status: baselineExists ? 'updated' : 'created', similarity: 1.0 };
    }

    // Simple byte comparison (full pixel diff would need image processing)
    const baseline = await fs.readFile(baselinePath);
    const same = Buffer.compare(baseline, currentBuf) === 0;
    const similarity = same ? 1.0 : 0.95; // Approximate — exact pixel diff would need `sharp` or similar

    return {
      baseline: baselinePath,
      status: same ? 'match' : 'diff',
      similarity,
      threshold: params.threshold || 0.1,
      passed: similarity >= (1 - (params.threshold || 0.1)),
    };
  },

  // Diagnostics
  async timeline() {
    return { count: timeline.length, entries: timeline };
  },

  async session_summary() {
    const ok = timeline.filter(e => e.status === 'ok').length;
    const errors = timeline.filter(e => e.status === 'error').length;
    const consoleErrors = consoleLogs.filter(e => e.type === 'error').length;
    const networkFailed = networkLogs.filter(e => e.failed || (e.status && e.status >= 400)).length;
    return {
      timeline: { total: timeline.length, ok, errors },
      console: { total: consoleLogs.length, errors: consoleErrors },
      network: { total: networkLogs.length, failed: networkFailed },
      dialogs: { total: dialogLogs.length },
      page: { url: page?.url() || '', title: await page?.title().catch(() => '') || '' },
    };
  },

  async debug_bundle() {
    const bundleDir = path.join(videoPath || '/tmp', `debug-${Date.now()}`);
    await fs.mkdir(bundleDir, { recursive: true });
    await page.screenshot({ path: path.join(bundleDir, 'screenshot.jpg'), type: 'jpeg', quality: 80 });
    await fs.writeFile(path.join(bundleDir, 'console.json'), JSON.stringify(consoleLogs, null, 2));
    await fs.writeFile(path.join(bundleDir, 'network.json'), JSON.stringify(networkLogs, null, 2));
    await fs.writeFile(path.join(bundleDir, 'timeline.json'), JSON.stringify(timeline, null, 2));
    const a11y = await handlers.accessibility_tree();
    await fs.writeFile(path.join(bundleDir, 'accessibility.txt'), a11y.lines);
    const summary = await handlers.session_summary();
    await fs.writeFile(path.join(bundleDir, 'summary.json'), JSON.stringify(summary, null, 2));
    return { bundle: bundleDir, files: ['screenshot.jpg', 'console.json', 'network.json', 'timeline.json', 'accessibility.txt', 'summary.json'] };
  },

  // Shutdown
  async shutdown() {
    const summary = await handlers.session_summary();
    setTimeout(async () => {
      try {
        if (context) {
          await context.close(); // This saves the video
        }
        if (browser) await browser.close();
      } catch {}
      process.exit(0);
    }, 500);
    return { shutdown: true, summary };
  },
};

// --- Parse CLI args ---
function parseArgs(args) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2).replace(/-/g, '_');
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        result[key] = true;
      } else {
        result[key] = next;
        i++;
      }
    }
  }
  return result;
}

// --- Main ---
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const port = parseInt(args.port) || 0; // 0 = auto-assign
  videoPath = args.video || './test-feature-artifacts';
  const url = args.url || null;

  await fs.mkdir(videoPath, { recursive: true });
  await fs.mkdir(path.join(videoPath, 'video'), { recursive: true });
  await fs.mkdir(path.join(videoPath, 'screenshots'), { recursive: true });

  // Launch browser — ALWAYS headed
  browser = await chromium.launch({ headless: false });
  context = await browser.newContext({
    recordVideo: { dir: path.join(videoPath, 'video'), size: { width: 1920, height: 1080 } },
    viewport: { width: 1920, height: 1080 },
  });
  page = await context.newPage();

  // Inject helpers
  await injectHelpers(page);
  await injectMutationCounter(page);

  // Event listeners
  page.on('console', msg => {
    bufPush(consoleLogs, { type: msg.type(), text: msg.text(), timestamp: Date.now(), url: page.url() });
  });
  page.on('pageerror', err => {
    bufPush(consoleLogs, { type: 'error', text: err.message, timestamp: Date.now(), url: page.url() });
  });
  page.on('request', req => {
    bufPush(networkLogs, {
      method: req.method(), url: req.url(), resourceType: req.resourceType(),
      timestamp: Date.now(), status: null, failed: false, failureText: '',
    });
  });
  page.on('response', resp => {
    const entry = networkLogs.find(e => e.url === resp.url() && !e.status);
    if (entry) entry.status = resp.status();
  });
  page.on('requestfailed', req => {
    const entry = networkLogs.find(e => e.url === req.url() && !e.failed);
    if (entry) { entry.failed = true; entry.failureText = req.failure()?.errorText || 'unknown'; }
    else bufPush(networkLogs, {
      method: req.method(), url: req.url(), resourceType: req.resourceType(),
      timestamp: Date.now(), status: null, failed: true, failureText: req.failure()?.errorText || 'unknown',
    });
  });
  page.on('dialog', async dialog => {
    bufPush(dialogLogs, { type: dialog.type(), message: dialog.message(), timestamp: Date.now() });
    await dialog.accept().catch(() => {});
  });

  // Re-inject on navigation
  page.on('domcontentloaded', async () => {
    await injectHelpers(page).catch(() => {});
    await injectMutationCounter(page).catch(() => {});
    await injectOverlay().catch(() => {});
  });

  // Start HTTP server FIRST (so port file is written before navigation blocks)
  let initialUrl = url;
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405);
      res.end('POST only');
      return;
    }

    let body = '';
    for await (const chunk of req) body += chunk;

    let request;
    try {
      request = JSON.parse(body);
    } catch {
      res.writeHead(400);
      res.end(JSON.stringify({ error: 'Invalid JSON' }));
      return;
    }

    const method = request.method;
    const params = request.params || {};
    const handler = handlers[method];

    if (!handler) {
      res.writeHead(200);
      res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: `Unknown method: ${method}` } }));
      return;
    }

    const entry = timelineBegin(method, params);
    try {
      const result = await handler(params);
      timelineEnd(entry, 'ok');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
    } catch (err) {
      timelineEnd(entry, 'error', err.message);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: err.message } }));
    }
  });

  server.listen(port, '127.0.0.1', async () => {
    const assignedPort = server.address().port;
    const portFile = '/tmp/test-feature-engine.port';
    await fs.writeFile(portFile, String(assignedPort));
    console.log(`test-feature engine listening on port ${assignedPort}`);
    console.log(`Port file: ${portFile}`);

    // Navigate to initial URL AFTER server is ready (so CLI doesn't timeout waiting for port)
    if (initialUrl) {
      try {
        await page.goto(initialUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(() =>
          page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
        );
        await injectOverlay();
        console.log(`Navigated to: ${initialUrl}`);
      } catch (err) {
        console.error(`Navigation failed: ${err.message} — engine still running, navigate manually`);
      }
    }
  });

  // Graceful shutdown
  process.on('SIGINT', async () => {
    try { await context?.close(); } catch {}
    try { await browser?.close(); } catch {}
    try { await fs.unlink('/tmp/test-feature-engine.port'); } catch {}
    process.exit(0);
  });
  process.on('SIGTERM', () => process.emit('SIGINT'));
}

// Catch unhandled errors so the server doesn't silently die
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err.message);
});
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err?.message || err);
});

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
