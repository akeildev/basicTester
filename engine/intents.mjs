// intents.mjs — 15 semantic intents for intent-based interaction
// Port of gsd-browser intent.rs

const INTENTS = {
  submit_form: {
    action: 'click',
    textPatterns: [/submit|send|save|confirm|done|create|sign up|register|continue|next/i],
    roles: ['button'],
    types: ['submit'],
    contextual: (el) => el.closest('form') ? 2 : 0,
  },
  close_dialog: {
    action: 'click',
    textPatterns: [/^close$|^×$|^✕$|^✖$|^x$/i, /dismiss|cancel/i],
    roles: ['button'],
    contextual: (el) => (el.closest('dialog, [role="dialog"], .modal') ? 3 : 0),
  },
  primary_cta: {
    action: 'click',
    textPatterns: [/get started|try|start|begin|sign up|subscribe|buy|purchase|add to cart|download/i],
    roles: ['button', 'link'],
    styleHints: (el) => {
      const style = getComputedStyle(el);
      const bg = style.backgroundColor;
      return (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') ? 2 : 0;
    },
  },
  search_field: {
    action: 'focus',
    textPatterns: [/search/i],
    roles: ['searchbox', 'textbox'],
    types: ['search', 'text'],
    attrHints: ['name=search', 'name=q', 'name=query', 'aria-label=search'],
  },
  next_step: {
    action: 'click',
    textPatterns: [/next|continue|proceed|forward|step/i],
    roles: ['button', 'link'],
  },
  dismiss: {
    action: 'click',
    textPatterns: [/dismiss|close|got it|ok|no thanks|later|skip|not now/i],
    roles: ['button'],
  },
  auth_action: {
    action: 'click',
    textPatterns: [/log\s?in|sign\s?in|sign\s?up|register|create account/i],
    roles: ['button', 'link'],
  },
  back_navigation: {
    action: 'click',
    textPatterns: [/back|previous|return|go back/i],
    roles: ['button', 'link'],
  },
  fill_email: {
    action: 'focus',
    types: ['email'],
    attrHints: ['name=email', 'name=e-mail', 'autocomplete=email'],
  },
  fill_password: {
    action: 'focus',
    types: ['password'],
    attrHints: ['name=password', 'name=pass', 'autocomplete=current-password'],
  },
  fill_username: {
    action: 'focus',
    types: ['text'],
    attrHints: ['name=username', 'name=user', 'name=login', 'autocomplete=username'],
  },
  accept_cookies: {
    action: 'click',
    textPatterns: [/accept|agree|allow|consent|got it|ok|i agree|accept all|allow all/i],
    contextual: (el) => {
      const parent = el.closest('[class*="cookie"], [class*="consent"], [class*="banner"], [id*="cookie"], [id*="consent"]');
      return parent ? 5 : 0;
    },
  },
  main_content: {
    action: 'click',
    roles: ['main'],
    tags: ['main', 'article'],
  },
  pagination_next: {
    action: 'click',
    textPatterns: [/next|›|»|→|>/i],
    roles: ['button', 'link'],
    contextual: (el) => {
      const parent = el.closest('[class*="paginat"], [role="navigation"], nav');
      return parent ? 3 : 0;
    },
  },
  pagination_prev: {
    action: 'click',
    textPatterns: [/prev|previous|‹|«|←|</i],
    roles: ['button', 'link'],
    contextual: (el) => {
      const parent = el.closest('[class*="paginat"], [role="navigation"], nav');
      return parent ? 3 : 0;
    },
  },
};

export async function findBest(page, intent, scope) {
  const config = INTENTS[intent];
  if (!config) throw new Error(`Unknown intent: ${intent}. Valid: ${Object.keys(INTENTS).join(', ')}`);

  // Serialize only the data parts (not functions) for page.evaluate
  const serialConfig = {
    textPatterns: (config.textPatterns || []).map(r => r.source + '|||' + r.flags),
    roles: config.roles || [],
    types: config.types || [],
    tags: config.tags || [],
    attrHints: config.attrHints || [],
    action: config.action,
  };

  const candidates = await page.evaluate(({ config, scope, intentName }) => {
    const pi = window.__pi;
    if (!pi) return [];

    const container = scope ? document.querySelector(scope) : document;
    if (!container) return [];

    const els = container.querySelectorAll('*');
    const results = [];

    for (const el of els) {
      if (!pi.isVisible(el)) continue;

      let score = 0;
      const reasons = [];
      const tag = el.tagName.toLowerCase();
      const type = (el.type || '').toLowerCase();
      const text = (el.textContent || '').trim().substring(0, 100);
      const role = pi.inferRole(el);

      // Text pattern matching
      for (const patStr of config.textPatterns) {
        const [source, flags] = patStr.split('|||');
        const re = new RegExp(source, flags);
        if (re.test(text) || re.test(el.getAttribute('aria-label') || '') || re.test(el.value || '')) {
          score += 3;
          reasons.push('text_match');
          break;
        }
      }

      // Role matching
      if (config.roles.includes(role)) {
        score += 2;
        reasons.push('role_match');
      }

      // Type matching
      if (config.types.includes(type)) {
        score += 3;
        reasons.push('type_match');
      }

      // Tag matching
      if (config.tags && config.tags.includes(tag)) {
        score += 2;
        reasons.push('tag_match');
      }

      // Attribute hints
      for (const hint of config.attrHints) {
        const [attr, val] = hint.split('=');
        if (el.getAttribute(attr) && el.getAttribute(attr).toLowerCase().includes(val.toLowerCase())) {
          score += 3;
          reasons.push('attr_match:' + hint);
          break;
        }
      }

      // Interactive bonus
      if (pi.isInteractive(el)) score += 1;

      if (score > 0) {
        results.push({
          selector: pi.cssPath(el),
          score,
          text: text.substring(0, 50),
          tag,
          role,
          reasons,
        });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, 5);
  }, { config: serialConfig, scope, intentName: intent });

  return { intent, action: config.action, candidates };
}

export async function act(page, intent) {
  const result = await findBest(page, intent);
  if (!result.candidates.length) {
    throw new Error(`No element found for intent: ${intent}`);
  }

  const best = result.candidates[0];
  const config = INTENTS[intent];

  if (config.action === 'focus') {
    await page.focus(best.selector);
  } else {
    await page.click(best.selector);
  }

  return {
    acted: true,
    intent,
    action: config.action,
    selector: best.selector,
    score: best.score,
    text: best.text,
  };
}
