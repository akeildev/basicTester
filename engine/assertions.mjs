// assertions.mjs — 17 assertion kinds
// Port of gsd-browser assert_cmd.rs

function parseThreshold(str) {
  if (!str && str !== 0) return null;
  const s = String(str);
  const m = s.match(/^(>=|<=|==|>|<)?(\d+)$/);
  if (!m) return null;
  return { op: m[1] || '>=', value: parseInt(m[2]) };
}

function checkThreshold(count, threshold) {
  if (!threshold) return true;
  const { op, value } = threshold;
  switch (op) {
    case '>=': return count >= value;
    case '<=': return count <= value;
    case '==': return count === value;
    case '>': return count > value;
    case '<': return count < value;
    default: return count >= value;
  }
}

export async function runAssertions(page, checks, logs) {
  const results = [];

  for (const check of checks) {
    let passed = false;
    let detail = null;

    try {
      switch (check.kind) {
        case 'url_contains': {
          const url = page.url();
          passed = url.includes(check.text);
          detail = { actual_url: url };
          break;
        }

        case 'text_visible': {
          const bodyText = await page.textContent('body').catch(() => '');
          passed = bodyText.includes(check.text);
          break;
        }

        case 'text_hidden': {
          const bodyText = await page.textContent('body').catch(() => '');
          passed = !bodyText.includes(check.text);
          break;
        }

        case 'selector_visible': {
          passed = await page.isVisible(check.selector).catch(() => false);
          break;
        }

        case 'selector_hidden': {
          const vis = await page.isVisible(check.selector).catch(() => false);
          passed = !vis;
          break;
        }

        case 'value_equals': {
          const val = await page.inputValue(check.selector).catch(() => null);
          passed = val === check.value;
          detail = { actual_value: val };
          break;
        }

        case 'checked': {
          passed = await page.isChecked(check.selector).catch(() => false);
          break;
        }

        case 'element_count': {
          const count = await page.locator(check.selector).count();
          if (check.exact !== undefined) passed = count === check.exact;
          else if (check.min !== undefined && check.max !== undefined) passed = count >= check.min && count <= check.max;
          else if (check.min !== undefined) passed = count >= check.min;
          else if (check.max !== undefined) passed = count <= check.max;
          else if (check.threshold) passed = checkThreshold(count, parseThreshold(check.threshold));
          else passed = count > 0;
          detail = { actual_count: count };
          break;
        }

        case 'no_console_errors': {
          const errors = logs.console.filter(e => e.type === 'error');
          passed = errors.length === 0;
          if (!passed) detail = { errors: errors.slice(-5) };
          break;
        }

        case 'no_failed_requests': {
          const failed = logs.network.filter(e => e.failed || (e.status && e.status >= 400));
          passed = failed.length === 0;
          if (!passed) detail = { failed_requests: failed.slice(-5).map(f => ({ url: f.url, status: f.status })) };
          break;
        }

        case 'request_url_seen': {
          passed = logs.network.some(e => e.url.includes(check.url));
          break;
        }

        case 'response_status': {
          const match = logs.network.find(e => e.url.includes(check.url) && e.status);
          passed = match ? match.status === check.status : false;
          detail = match ? { actual_status: match.status } : { error: 'request not found' };
          break;
        }

        case 'console_message_matches': {
          const pattern = new RegExp(check.pattern, 'i');
          passed = logs.console.some(e => pattern.test(e.text));
          break;
        }

        case 'network_count': {
          const count = logs.network.length;
          if (check.threshold) passed = checkThreshold(count, parseThreshold(check.threshold));
          else if (check.min !== undefined) passed = count >= check.min;
          else if (check.max !== undefined) passed = count <= check.max;
          else if (check.exact !== undefined) passed = count === check.exact;
          detail = { actual_count: count };
          break;
        }

        case 'console_count': {
          const count = logs.console.length;
          if (check.threshold) passed = checkThreshold(count, parseThreshold(check.threshold));
          else if (check.min !== undefined) passed = count >= check.min;
          else if (check.max !== undefined) passed = count <= check.max;
          else if (check.exact !== undefined) passed = count === check.exact;
          detail = { actual_count: count };
          break;
        }

        case 'no_console_errors_since': {
          const sinceTs = check.since || 0;
          const errors = logs.console.filter(e => e.type === 'error' && e.timestamp > sinceTs);
          passed = errors.length === 0;
          if (!passed) detail = { errors: errors.slice(-5) };
          break;
        }

        case 'no_failed_requests_since': {
          const sinceTs = check.since || 0;
          const failed = logs.network.filter(e => (e.failed || (e.status && e.status >= 400)) && e.timestamp > sinceTs);
          passed = failed.length === 0;
          if (!passed) detail = { failed_requests: failed.slice(-5).map(f => ({ url: f.url, status: f.status })) };
          break;
        }

        default:
          detail = { error: `Unknown assertion kind: ${check.kind}` };
      }
    } catch (err) {
      detail = { error: err.message };
    }

    results.push({ ...check, passed, ...(detail ? { detail } : {}) });
  }

  return {
    passed: results.every(r => r.passed),
    total: results.length,
    passed_count: results.filter(r => r.passed).length,
    failed_count: results.filter(r => !r.passed).length,
    results,
  };
}
