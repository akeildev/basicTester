#!/usr/bin/env node
// video-post.mjs — Video speed-up and delivery
// Uses ffmpeg for speed adjustment, falls back to raw copy

import { execSync, exec } from 'child_process';
import fs from 'fs';
import path from 'path';

function parseArgs(args) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--input' && args[i + 1]) result.input = args[++i];
    else if (args[i] === '--output' && args[i + 1]) result.output = args[++i];
    else if (args[i] === '--speed' && args[i + 1]) result.speed = parseFloat(args[++i]);
  }
  return result;
}

function hasFFmpeg() {
  try {
    execSync('ffmpeg -version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function findVideoFile(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.webm') || f.endsWith('.mp4') || f.endsWith('.mov'));
  if (files.length === 0) return null;
  // Return most recent
  return files
    .map(f => ({ name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)[0].name;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let input = args.input;
  const speed = args.speed || 3;

  // Auto-find video if input is a directory
  if (input && fs.existsSync(input) && fs.statSync(input).isDirectory()) {
    const file = findVideoFile(input);
    if (file) input = path.join(input, file);
    else { console.error('No video files found in', input); process.exit(1); }
  }

  if (!input || !fs.existsSync(input)) {
    console.error('Input video not found:', input);
    process.exit(1);
  }

  const ext = path.extname(input);
  const output = args.output || input.replace(ext, `-${speed}x.mp4`);

  if (!hasFFmpeg()) {
    console.log('ffmpeg not found — copying raw video without speed-up');
    fs.copyFileSync(input, output.replace('.mp4', ext));
    console.log('Saved:', output.replace('.mp4', ext));
    return output.replace('.mp4', ext);
  }

  // Speed up with ffmpeg
  // setpts=1/SPEED*PTS adjusts video speed
  const pts = (1 / speed).toFixed(4);
  const cmd = `ffmpeg -y -i "${input}" -filter:v "setpts=${pts}*PTS" -an -c:v libx264 -preset fast -crf 23 "${output}" 2>&1`;

  console.log(`Speeding up video ${speed}x...`);
  try {
    execSync(cmd, { stdio: 'pipe' });
    const stat = fs.statSync(output);
    console.log(`Saved: ${output} (${(stat.size / 1024 / 1024).toFixed(1)}MB)`);
    return output;
  } catch (err) {
    console.error('ffmpeg failed, falling back to raw copy');
    fs.copyFileSync(input, output.replace('.mp4', ext));
    console.log('Saved:', output.replace('.mp4', ext));
    return output.replace('.mp4', ext);
  }
}

main();
