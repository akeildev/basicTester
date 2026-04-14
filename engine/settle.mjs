// settle.mjs — DOM settling via MutationObserver
// Port of gsd-browser settle.rs

const MUTATION_COUNTER_SCRIPT = `
(function() {
  const key = "__piMutationCounter";
  const installedKey = "__piMutationCounterInstalled";
  const w = window;
  if (typeof w[key] !== "number") w[key] = 0;
  if (w[installedKey]) return;
  const observer = new MutationObserver(function() {
    const current = typeof w[key] === "number" ? w[key] : 0;
    w[key] = current + 1;
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  w[installedKey] = true;
})();
`;

export async function injectMutationCounter(page) {
  await page.evaluate(MUTATION_COUNTER_SCRIPT).catch(() => {});
}

export async function settleAfterAction(page, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 2000;
  const pollMs = opts.pollMs ?? 40;
  const quietWindowMs = opts.quietWindowMs ?? 100;
  const checkFocus = opts.checkFocusStability ?? false;

  const start = Date.now();
  let lastActivity = start;
  let lastCount = 0;
  let lastFocus = '';
  let noMutationsSeen = true;

  try {
    lastCount = await page.evaluate(() => window.__piMutationCounter || 0);
    if (checkFocus) {
      lastFocus = await page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.tagName + (el.id ? '#' + el.id : '') : '';
      });
    }
  } catch {
    return { settled: true, reason: 'eval_failed', ms: 0 };
  }

  while (Date.now() - start < timeoutMs) {
    await new Promise(r => setTimeout(r, pollMs));

    let currentCount, currentFocus;
    try {
      currentCount = await page.evaluate(() => window.__piMutationCounter || 0);
      if (checkFocus) {
        currentFocus = await page.evaluate(() => {
          const el = document.activeElement;
          return el ? el.tagName + (el.id ? '#' + el.id : '') : '';
        });
      }
    } catch {
      return { settled: true, reason: 'page_navigated', ms: Date.now() - start };
    }

    if (currentCount !== lastCount) {
      lastActivity = Date.now();
      lastCount = currentCount;
      noMutationsSeen = false;
    }

    if (checkFocus && currentFocus !== lastFocus) {
      lastActivity = Date.now();
      lastFocus = currentFocus;
    }

    const quiet = Date.now() - lastActivity;

    // Zero-mutation shortcut: if 60ms+ with NO mutations, use smaller quiet window
    const effectiveWindow = (noMutationsSeen && Date.now() - start >= 60) ? 30 : quietWindowMs;

    if (quiet >= effectiveWindow) {
      return {
        settled: true,
        reason: noMutationsSeen ? 'zero_mutation_shortcut' : 'dom_quiet',
        ms: Date.now() - start,
      };
    }
  }

  return { settled: true, reason: 'timeout_fallback', ms: timeoutMs };
}
