// helpers.mjs — Page utilities injected into every page context
// Port of gsd-browser helpers.rs

export const HELPERS_SCRIPT = `
(function() {
  if (window.__pi && window.__pi._installed) return;
  const pi = window.__pi = window.__pi || {};
  pi._installed = true;

  // djb2 hash for content fingerprinting
  pi.simpleHash = function(str) {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash + str.charCodeAt(i)) & 0xFFFFFFFF;
    }
    return hash >>> 0;
  };

  // Check if element is visible (non-zero bounds, not hidden)
  pi.isVisible = function(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none') return false;
    if (style.visibility === 'hidden') return false;
    if (parseFloat(style.opacity) === 0) return false;
    return true;
  };

  // Check if element is enabled
  pi.isEnabled = function(el) {
    if (el.disabled !== undefined) return !el.disabled;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    return true;
  };

  // Infer ARIA role from HTML element
  pi.inferRole = function(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    const roleMap = {
      'a': el.hasAttribute('href') ? 'link' : 'generic',
      'button': 'button',
      'input': {
        'button': 'button', 'submit': 'button', 'reset': 'button', 'image': 'button',
        'checkbox': 'checkbox', 'radio': 'radio', 'range': 'slider',
        'search': 'searchbox', 'email': 'textbox', 'tel': 'textbox',
        'text': 'textbox', 'password': 'textbox', 'url': 'textbox', 'number': 'spinbutton',
      },
      'select': el.multiple ? 'listbox' : 'combobox',
      'textarea': 'textbox',
      'img': 'img',
      'nav': 'navigation',
      'main': 'main',
      'header': 'banner',
      'footer': 'contentinfo',
      'aside': 'complementary',
      'form': 'form',
      'table': 'table',
      'ul': 'list', 'ol': 'list',
      'li': 'listitem',
      'h1': 'heading', 'h2': 'heading', 'h3': 'heading',
      'h4': 'heading', 'h5': 'heading', 'h6': 'heading',
      'dialog': 'dialog',
      'details': 'group',
      'summary': 'button',
      'progress': 'progressbar',
      'meter': 'meter',
      'output': 'status',
    };
    const mapped = roleMap[tag];
    if (typeof mapped === 'object') return mapped[type] || 'textbox';
    return mapped || 'generic';
  };

  // Get accessible name (simplified ARIA name computation)
  pi.accessibleName = function(el) {
    // aria-labelledby
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const names = labelledBy.split(/\\s+/).map(id => {
        const ref = document.getElementById(id);
        return ref ? ref.textContent.trim() : '';
      }).filter(Boolean);
      if (names.length) return names.join(' ');
    }
    // aria-label
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    // label[for]
    if (el.id) {
      const label = document.querySelector('label[for="' + el.id + '"]');
      if (label) return label.textContent.trim();
    }
    // Wrapping label
    const parentLabel = el.closest('label');
    if (parentLabel) {
      const clone = parentLabel.cloneNode(true);
      const inputs = clone.querySelectorAll('input,select,textarea');
      inputs.forEach(i => i.remove());
      const text = clone.textContent.trim();
      if (text) return text;
    }
    // alt, title, placeholder
    if (el.alt) return el.alt;
    if (el.title) return el.title;
    if (el.placeholder) return el.placeholder;
    // Text content (for buttons, links)
    const tag = el.tagName.toLowerCase();
    if (['button', 'a', 'summary', 'legend', 'caption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) {
      return el.textContent.trim().substring(0, 100);
    }
    // value for submit/button inputs
    if (tag === 'input' && ['submit', 'button', 'reset'].includes(el.type)) {
      return el.value || el.type;
    }
    return '';
  };

  // Determine if element is interactive
  pi.isInteractive = function(el) {
    const tag = el.tagName.toLowerCase();
    if (['input', 'select', 'textarea', 'button', 'summary', 'details'].includes(tag)) return true;
    if (tag === 'a' && el.hasAttribute('href')) return true;
    if (el.hasAttribute('role')) {
      const interactiveRoles = ['button', 'link', 'checkbox', 'radio', 'menuitem', 'tab', 'switch', 'option', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton'];
      if (interactiveRoles.includes(el.getAttribute('role'))) return true;
    }
    if (el.hasAttribute('onclick') || el.hasAttribute('tabindex')) return true;
    if (el.contentEditable === 'true') return true;
    return false;
  };

  // Generate unique CSS selector for element
  pi.cssPath = function(el) {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    let current = el;
    while (current && current !== document.documentElement) {
      if (current.id) {
        parts.unshift('#' + CSS.escape(current.id));
        break;
      }
      const tag = current.tagName.toLowerCase();
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(c => c.tagName === current.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(current) + 1;
          parts.unshift(tag + ':nth-of-type(' + idx + ')');
        } else {
          parts.unshift(tag);
        }
      } else {
        parts.unshift(tag);
      }
      current = parent;
    }
    return parts.join(' > ');
  };

  // Get DOM path as array of child indices from root
  pi.domPath = function(el) {
    const path = [];
    let current = el;
    while (current && current.parentElement) {
      const idx = Array.from(current.parentElement.children).indexOf(current);
      path.unshift(idx);
      current = current.parentElement;
    }
    return path;
  };

  // Generate multiple selector strategies for resilient resolution
  pi.selectorHints = function(el) {
    const hints = [];
    if (el.id) hints.push('#' + CSS.escape(el.id));
    if (el.name) hints.push('[name="' + el.name + '"]');
    const cls = Array.from(el.classList).filter(c => c.length < 30).slice(0, 2);
    if (cls.length) hints.push(el.tagName.toLowerCase() + '.' + cls.join('.'));
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) hints.push('[aria-label="' + ariaLabel + '"]');
    const placeholder = el.getAttribute('placeholder');
    if (placeholder) hints.push('[placeholder="' + placeholder + '"]');
    // nth-of-type as fallback
    hints.push(pi.cssPath(el));
    return hints;
  };
})();
`;

export async function injectHelpers(page) {
  await page.addInitScript(HELPERS_SCRIPT);
  await page.evaluate(HELPERS_SCRIPT).catch(() => {});
}
