// Assertions for browser scenarios and unit tests. Fixtures contain plain data.
function describe(value) {
  return (JSON.stringify(value) ?? String(value)).slice(0, 600);
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a) && a.length !== b.length) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

export const assert = {
  ok(condition, message) {
    if (!condition) throw Error(message || 'Expected a truthy value');
  },
  equal(actual, expected, message = '') {
    if (!Object.is(actual, expected)) throw Error(message + ' expected ' + describe(expected) + ', got ' + describe(actual));
  },
  deepEqual(actual, expected, message = '') {
    if (!same(actual, expected)) throw Error(message + ' expected ' + describe(expected) + ', got ' + describe(actual));
  },
  match(value, pattern, message = '') {
    if (typeof value !== 'string' || !pattern.test(value)) throw Error(message + ' missing ' + pattern + ' in ' + describe(value));
  },
  doesNotMatch(value, pattern, message = '') {
    if (typeof value !== 'string' || pattern.test(value)) throw Error(message + ' unexpected ' + pattern + ' in ' + describe(value));
  },
  throws(fn, pattern) {
    try { fn(); } catch (error) { return assert.match(String(error), pattern); }
    throw Error('Expected exception matching ' + pattern);
  },
};
