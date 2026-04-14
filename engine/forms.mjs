// forms.mjs — Form analysis and smart fill
// Port of gsd-browser forms.rs — 7-level label resolution

export async function analyzeForm(page, formSelector) {
  return page.evaluate((sel) => {
    const pi = window.__pi;
    if (!pi) return { error: 'helpers not injected' };

    // Find best form
    let form;
    if (sel) {
      form = document.querySelector(sel);
    } else {
      const forms = document.querySelectorAll('form');
      if (forms.length === 1) {
        form = forms[0];
      } else if (forms.length > 1) {
        // Pick form with most visible inputs
        let best = null, bestCount = 0;
        for (const f of forms) {
          const inputs = f.querySelectorAll('input, select, textarea');
          const visCount = Array.from(inputs).filter(i => pi.isVisible(i)).length;
          if (visCount > bestCount) { best = f; bestCount = visCount; }
        }
        form = best || forms[0];
      } else {
        form = document.body;
      }
    }

    if (!form) return { error: 'Form not found' };

    // 7-level label resolution
    function resolveLabel(el) {
      // 1. aria-labelledby
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const names = labelledBy.split(/\s+/).map(id => {
          const ref = document.getElementById(id);
          return ref ? ref.textContent.trim() : '';
        }).filter(Boolean);
        if (names.length) return names.join(' ');
      }
      // 2. aria-label
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel) return ariaLabel.trim();
      // 3. label[for=id]
      if (el.id) {
        const label = document.querySelector('label[for="' + el.id + '"]');
        if (label) return label.textContent.trim();
      }
      // 4. Wrapping label
      const parentLabel = el.closest('label');
      if (parentLabel) {
        const clone = parentLabel.cloneNode(true);
        clone.querySelectorAll('input,select,textarea').forEach(i => i.remove());
        const text = clone.textContent.trim();
        if (text) return text;
      }
      // 5. placeholder
      if (el.placeholder) return el.placeholder;
      // 6. title
      if (el.title) return el.title;
      // 7. Humanized name: "first_name" → "First Name"
      if (el.name) {
        return el.name.replace(/[_-]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
          .replace(/\b\w/g, c => c.toUpperCase());
      }
      return '';
    }

    function buildSelector(el) {
      return pi.cssPath(el);
    }

    const inputs = form.querySelectorAll('input, select, textarea');
    const fields = [];

    for (const input of inputs) {
      const tag = input.tagName.toLowerCase();
      const type = (input.type || '').toLowerCase();

      // Skip hidden fields
      if (type === 'hidden') continue;

      const field = {
        tag,
        type: type || null,
        name: input.name || null,
        id: input.id || null,
        label: resolveLabel(input),
        selector: buildSelector(input),
        required: input.required,
        value: input.value || null,
        disabled: input.disabled,
        visible: pi.isVisible(input),
      };

      // Checkbox/radio
      if (type === 'checkbox' || type === 'radio') {
        field.checked = input.checked;
      }

      // Select options
      if (tag === 'select') {
        field.options = Array.from(input.options).map(o => ({
          label: o.label || o.textContent.trim(),
          value: o.value,
          selected: o.selected,
        }));
      }

      // Validation
      field.valid = input.checkValidity ? input.checkValidity() : true;
      field.validationMessage = input.validationMessage || null;

      // Group (fieldset legend)
      const fieldset = input.closest('fieldset');
      if (fieldset) {
        const legend = fieldset.querySelector('legend');
        field.group = legend ? legend.textContent.trim() : null;
      }

      fields.push(field);
    }

    return {
      formSelector: buildSelector(form),
      fieldCount: fields.length,
      fields,
    };
  }, formSelector);
}

export async function fillForm(page, values, opts = {}) {
  const analysis = await analyzeForm(page, opts.selector || null);
  if (analysis.error) throw new Error(analysis.error);

  const results = [];

  for (const [label, value] of Object.entries(values)) {
    // Find matching field by label, name, placeholder, or id
    const field = analysis.fields.find(f =>
      f.label === label ||
      f.name === label ||
      (f.placeholder && f.placeholder === label) ||
      (f.id && f.id === label)
    );

    if (!field) {
      results.push({ label, status: 'not_found' });
      continue;
    }

    try {
      if (field.tag === 'select') {
        await page.selectOption(field.selector, value);
      } else if (field.type === 'checkbox') {
        await page.setChecked(field.selector, !!value);
      } else if (field.type === 'radio') {
        await page.check(field.selector);
      } else {
        await page.fill(field.selector, String(value));
      }
      results.push({ label, selector: field.selector, status: 'filled' });
    } catch (err) {
      results.push({ label, selector: field.selector, status: 'error', error: err.message });
    }
  }

  // Submit if requested
  if (opts.submit) {
    try {
      const submitSel = `${analysis.formSelector} button[type="submit"], ${analysis.formSelector} input[type="submit"], ${analysis.formSelector} button:not([type])`;
      const submitBtn = await page.$(submitSel);
      if (submitBtn) {
        await submitBtn.click();
        results.push({ action: 'submit', status: 'clicked' });
      } else {
        // Try pressing Enter on last filled field
        const lastFilled = results.filter(r => r.selector).pop();
        if (lastFilled) {
          await page.press(lastFilled.selector, 'Enter');
          results.push({ action: 'submit', status: 'enter_pressed' });
        }
      }
    } catch (err) {
      results.push({ action: 'submit', status: 'error', error: err.message });
    }
  }

  return { filled: results.filter(r => r.status === 'filled').length, results };
}
