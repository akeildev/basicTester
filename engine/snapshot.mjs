// snapshot.mjs — Versioned element refs system
// Port of gsd-browser refs.rs — 4-tier deterministic resolution

export class RefStore {
  constructor() {
    this.version = 0;
    this.refs = new Map(); // ref string -> metadata
  }

  async snapshot(page, opts = {}) {
    this.version++;
    const mode = opts.mode || 'interactive';
    const selector = opts.selector || null;
    const limit = opts.limit || 40;

    const elements = await page.evaluate(({ mode, selector, limit }) => {
      const pi = window.__pi;
      if (!pi) return [];

      const scope = selector ? document.querySelector(selector) : document.body;
      if (!scope) return [];

      const allEls = scope.querySelectorAll('*');
      const refs = [];

      for (const el of allEls) {
        if (refs.length >= limit) break;

        // Filter by mode
        const isInteractive = pi.isInteractive(el);
        const isVis = pi.isVisible(el);
        const tag = el.tagName.toLowerCase();

        switch (mode) {
          case 'interactive':
            if (!isInteractive || !isVis) continue;
            break;
          case 'form':
            if (!['input', 'select', 'textarea', 'button'].includes(tag)) continue;
            if (!isVis) continue;
            break;
          case 'dialog': {
            const dialog = el.closest('dialog, [role="dialog"], [role="alertdialog"], .modal');
            if (!dialog) continue;
            if (!isInteractive || !isVis) continue;
            break;
          }
          case 'navigation':
            if (tag !== 'a' && pi.inferRole(el) !== 'link' && pi.inferRole(el) !== 'navigation') continue;
            if (!isVis) continue;
            break;
          case 'errors': {
            const cls = el.className || '';
            const role = el.getAttribute('role') || '';
            const isError = cls.match(/error|alert|warning|invalid|danger/i) ||
                            role === 'alert' || role === 'status' ||
                            el.getAttribute('aria-invalid') === 'true';
            if (!isError || !isVis) continue;
            break;
          }
          case 'headings':
            if (!['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) continue;
            break;
          case 'visible_only':
            if (!isVis) continue;
            break;
          default:
            if (!isInteractive || !isVis) continue;
        }

        const name = pi.accessibleName(el);
        const textContent = el.textContent || '';
        const contentHash = pi.simpleHash(tag + textContent.substring(0, 100));
        const structSig = tag + ':' + el.children.length + ':' + el.attributes.length;

        refs.push({
          tag,
          type: el.type || null,
          role: pi.inferRole(el),
          name: name.substring(0, 100),
          domPath: pi.domPath(el),
          selectorHints: pi.selectorHints(el),
          contentHash,
          structSig,
          visible: isVis,
          value: el.value !== undefined ? el.value : null,
          checked: el.checked !== undefined ? el.checked : null,
          placeholder: el.placeholder || null,
        });
      }
      return refs;
    }, { mode, selector, limit });

    // Store refs with versioned keys
    this.refs.clear();
    const output = [];
    for (let i = 0; i < elements.length; i++) {
      const key = `@v${this.version}:e${i + 1}`;
      this.refs.set(key, elements[i]);

      // Build display line
      const el = elements[i];
      let desc = `${key}  [${el.tag}`;
      if (el.type) desc += ` type="${el.type}"`;
      desc += `]`;
      if (el.name) desc += ` "${el.name}"`;
      if (el.value) desc += ` value="${el.value}"`;
      if (el.placeholder) desc += ` placeholder="${el.placeholder}"`;
      output.push(desc);
    }

    return {
      version: this.version,
      count: elements.length,
      mode,
      refs: output,
    };
  }

  async resolveRef(page, refStr) {
    const meta = this.refs.get(refStr);
    if (!meta) {
      throw new Error(`Ref ${refStr} not found. Current version: v${this.version}. Re-snapshot to get fresh refs.`);
    }

    // 4-tier resolution
    const selector = await page.evaluate(({ meta }) => {
      const pi = window.__pi;

      // Tier 1: DOM path (walk by child indices)
      try {
        let current = document.documentElement;
        for (const idx of meta.domPath) {
          if (!current.children[idx]) break;
          current = current.children[idx];
        }
        if (current && current.tagName.toLowerCase() === meta.tag) {
          const sel = pi.cssPath(current);
          if (document.querySelectorAll(sel).length === 1) return { selector: sel, tier: 1 };
        }
      } catch {}

      // Tier 2: Selector hints (try each, check uniqueness)
      for (const hint of meta.selectorHints) {
        try {
          const matches = document.querySelectorAll(hint);
          if (matches.length === 1) return { selector: hint, tier: 2 };
        } catch {}
      }

      // Tier 3: Role + accessible name
      try {
        const candidates = document.querySelectorAll(meta.tag);
        for (const el of candidates) {
          if (pi.inferRole(el) === meta.role && pi.accessibleName(el) === meta.name) {
            const sel = pi.cssPath(el);
            return { selector: sel, tier: 3 };
          }
        }
      } catch {}

      // Tier 4: Content hash / structural signature
      try {
        const candidates = document.querySelectorAll(meta.tag);
        for (const el of candidates) {
          const hash = pi.simpleHash(meta.tag + (el.textContent || '').substring(0, 100));
          const sig = meta.tag + ':' + el.children.length + ':' + el.attributes.length;
          if (hash === meta.contentHash || sig === meta.structSig) {
            const sel = pi.cssPath(el);
            return { selector: sel, tier: 4 };
          }
        }
      } catch {}

      return null;
    }, { meta });

    if (!selector) {
      throw new Error(`Could not resolve ref ${refStr}. Element may have been removed from DOM. Re-snapshot.`);
    }

    return selector.selector;
  }
}
