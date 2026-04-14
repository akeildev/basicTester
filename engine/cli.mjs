#!/usr/bin/env node
// cli.mjs — Thin CLI wrapper for the browser engine server
// Usage:
//   node cli.mjs start --url http://localhost:3000 --video ./artifacts
//   node cli.mjs snapshot
//   node cli.mjs click-ref @v1:e3
//   node cli.mjs fill-ref @v1:e1 "hello"
//   node cli.mjs assert '[{"kind":"text_visible","text":"Welcome"}]'
//   node cli.mjs screenshot ./step1.png
//   node cli.mjs wait-for text_visible "Welcome"
//   node cli.mjs console
//   node cli.mjs network
//   node cli.mjs stop

import { spawn, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT_FILE = '/tmp/test-feature-engine.port';

async function waitForPortFile(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const port = fs.readFileSync(PORT_FILE, 'utf8').trim();
      if (port && !isNaN(port)) return port;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Engine did not start within timeout. Check if Playwright/Chromium is installed.');
}

async function sendCommand(method, params = {}) {
  let port;
  try {
    port = fs.readFileSync(PORT_FILE, 'utf8').trim();
  } catch {
    throw new Error('Engine not running. Start with: node cli.mjs start --url <url>');
  }

  const resp = await fetch(`http://127.0.0.1:${port}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });

  const data = await resp.json();
  if (data.error) {
    throw new Error(data.error.message || JSON.stringify(data.error));
  }
  return data.result;
}

function parseCommandArgs(command, args) {
  switch (command) {
    case 'start': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--url' && args[i + 1]) { params.url = args[++i]; }
        else if (args[i] === '--video' && args[i + 1]) { params.video = args[++i]; }
        else if (args[i] === '--port' && args[i + 1]) { params.port = args[++i]; }
      }
      return params;
    }

    case 'snapshot': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--mode' && args[i + 1]) params.mode = args[++i];
        else if (args[i] === '--selector' && args[i + 1]) params.selector = args[++i];
        else if (args[i] === '--limit' && args[i + 1]) params.limit = parseInt(args[++i]);
      }
      return params;
    }

    case 'click-ref':
      return { ref: args[0] };

    case 'fill-ref':
      return { ref: args[0], text: args[1] };

    case 'hover-ref':
      return { ref: args[0] };

    case 'click':
      if (args[0]?.startsWith('--x')) return { x: parseInt(args[1]), y: parseInt(args[3]) };
      return { selector: args[0] };

    case 'type':
      return { selector: args[0], text: args[1], slowly: args.includes('--slowly'), submit: args.includes('--submit'), clear_first: args.includes('--clear-first') };

    case 'press':
      return { key: args[0] };

    case 'hover':
      return { selector: args[0] };

    case 'scroll': {
      const params = { direction: 'down', amount: 300 };
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--direction' && args[i + 1]) params.direction = args[++i];
        else if (args[i] === '--amount' && args[i + 1]) params.amount = parseInt(args[++i]);
      }
      return params;
    }

    case 'select-option':
      return { selector: args[0], value: args[1] };

    case 'set-checked':
      return { selector: args[0], checked: !args.includes('--uncheck') };

    case 'screenshot': {
      const params = {};
      if (args[0] && !args[0].startsWith('--')) params.output = args[0];
      if (args.includes('--full-page')) params.fullPage = true;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--selector' && args[i + 1]) params.selector = args[++i];
        if (args[i] === '--format' && args[i + 1]) params.format = args[++i];
        if (args[i] === '--quality' && args[i + 1]) params.quality = parseInt(args[++i]);
        if (args[i] === '--output' && args[i + 1]) params.output = args[++i];
      }
      return params;
    }

    case 'assert': {
      const checksStr = args[0];
      return { checks: checksStr };
    }

    case 'wait-for': {
      const condition = args[0];
      const value = args[1];
      const params = { condition, value };
      for (let i = 2; i < args.length; i++) {
        if (args[i] === '--timeout' && args[i + 1]) params.timeout = parseInt(args[++i]);
        if (args[i] === '--threshold' && args[i + 1]) params.threshold = args[++i];
        if (args[i] === '--condition' && args[i + 1]) params.condition = args[++i];
        if (args[i] === '--value' && args[i + 1]) params.value = args[++i];
      }
      return params;
    }

    case 'analyze-form': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--selector' && args[i + 1]) params.selector = args[++i];
      }
      return params;
    }

    case 'fill-form': {
      const params = { values: args[0] };
      if (args.includes('--submit')) params.submit = true;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--selector' && args[i + 1]) params.selector = args[++i];
      }
      return params;
    }

    case 'find-best': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--intent' && args[i + 1]) params.intent = args[++i];
        else if (args[i] === '--scope' && args[i + 1]) params.scope = args[++i];
      }
      return params;
    }

    case 'act': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--intent' && args[i + 1]) params.intent = args[++i];
        else if (!args[i].startsWith('--')) params.intent = args[i];
      }
      return params;
    }

    case 'find': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--text' && args[i + 1]) params.text = args[++i];
        else if (args[i] === '--role' && args[i + 1]) params.role = args[++i];
        else if (args[i] === '--selector' && args[i + 1]) params.selector = args[++i];
        else if (args[i] === '--limit' && args[i + 1]) params.limit = parseInt(args[++i]);
      }
      return params;
    }

    case 'console':
      return { clear: args.includes('--clear') };

    case 'network': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--filter' && args[i + 1]) params.filter = args[++i];
      }
      return params;
    }

    case 'eval':
      return { expression: args[0] };

    case 'visual-diff': {
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--name' && args[i + 1]) params.name = args[++i];
        else if (args[i] === '--threshold' && args[i + 1]) params.threshold = parseFloat(args[++i]);
        else if (args[i] === '--selector' && args[i + 1]) params.selector = args[++i];
        else if (args[i] === '--update-baseline') params.update_baseline = true;
      }
      return params;
    }

    case 'caption': {
      // Usage: caption <step-number> "Step description text"
      // OR:    caption "Step description text"  (auto-increments step)
      const params = {};
      if (args[0] && !isNaN(args[0])) {
        params.step = parseInt(args[0]);
        params.text = args.slice(1).join(' ');
      } else {
        params.text = args.join(' ');
      }
      return params;
    }

    case 'clear-caption':
      return {};

    case 'accessibility-tree':
    case 'timeline':
    case 'session-summary':
    case 'debug-bundle':
    case 'navigate':
      if (command === 'navigate') return { url: args[0] };
      return {};

    case 'back':
    case 'forward':
    case 'reload':
      return {};

    default:
      // Try to pass through as generic params
      const params = {};
      for (let i = 0; i < args.length; i++) {
        if (args[i].startsWith('--') && args[i + 1] && !args[i + 1].startsWith('--')) {
          params[args[i].slice(2).replace(/-/g, '_')] = args[++i];
        } else if (args[i].startsWith('--')) {
          params[args[i].slice(2).replace(/-/g, '_')] = true;
        } else if (i === 0) {
          params.value = args[i];
        }
      }
      return params;
  }
}

// --- Main ---
async function main() {
  const [command, ...args] = process.argv.slice(2);

  if (!command || command === 'help' || command === '--help') {
    console.log(`test-feature engine CLI

Commands:
  start --url <url> [--video <dir>]   Start browser engine with video recording
  stop                                Stop engine and save video
  navigate <url>                      Navigate to URL
  snapshot [--mode <mode>]            Snapshot page elements (get refs)
  click-ref <ref>                     Click element by ref
  fill-ref <ref> <text>               Type into element by ref
  click <selector>                    Click by CSS selector
  type <selector> <text>              Type into element
  press <key>                         Press keyboard key
  screenshot [path] [--full-page]     Take screenshot
  assert '<checks-json>'              Run assertions
  wait-for <condition> [value]        Wait for condition
  analyze-form                        Analyze form fields
  fill-form '<values-json>' [--submit] Smart form fill
  act <intent>                        Semantic intent action
  find --text|--role|--selector <val> Find elements
  console [--clear]                   Get console logs
  network [--filter errors]           Get network logs
  eval '<expression>'                 Evaluate JavaScript
  accessibility-tree                  Get accessibility tree
  visual-diff --name <name>           Visual regression test
  debug-bundle                        Capture debug snapshot
  session-summary                     Session diagnostics
  timeline                            Action timeline`);
    process.exit(0);
  }

  if (command === 'start') {
    const params = parseCommandArgs('start', args);

    // Clean up stale port file
    try { fs.unlinkSync(PORT_FILE); } catch {}

    // Spawn server as background process
    const serverArgs = [path.join(__dirname, 'server.mjs')];
    if (params.url) serverArgs.push('--url', params.url);
    if (params.video) serverArgs.push('--video', params.video);
    if (params.port) serverArgs.push('--port', params.port);

    const child = spawn('node', serverArgs, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: __dirname,
    });

    // Print server output briefly
    child.stdout.on('data', d => process.stdout.write(d));
    child.stderr.on('data', d => process.stderr.write(d));

    child.unref();

    // Wait for port file
    try {
      const port = await waitForPortFile();
      console.log(`Engine started on port ${port}`);
      // Detach from output
      child.stdout.destroy();
      child.stderr.destroy();
    } catch (err) {
      console.error(err.message);
      child.kill();
      process.exit(1);
    }
    return;
  }

  if (command === 'stop') {
    try {
      const result = await sendCommand('shutdown');
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error('Engine may already be stopped:', err.message);
    }
    try { fs.unlinkSync(PORT_FILE); } catch {}
    return;
  }

  // All other commands: send to server
  const method = command.replace(/-/g, '_');
  const params = parseCommandArgs(command, args);

  try {
    const result = await sendCommand(method, params);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}

main();
