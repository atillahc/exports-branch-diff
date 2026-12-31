import { openSync, closeSync, readSync, fstatSync, lstatSync } from 'node:fs';

const MAX_BYTES = 256 * 1024;
export const pointer = (base, key) => base + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');

export function problem(status, location, reason) {
  throw Object.assign(new Error(reason), { detail: { status, location, reason } });
}

function readLocal(file) {
  // Reject network-style names before touching the filesystem.
  if (/^[\\/]{2}|^[a-z]+:\/\//i.test(file))
    problem('invalid', '', 'Expected a local file path');
  if (!lstatSync(file).isFile()) problem('invalid', '', 'Expected a regular file');
  const fd = openSync(file, 'r');
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) problem('invalid', '', 'Expected a regular file');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < bytes.length) {
      const n = readSync(fd, bytes, size, bytes.length - size, null);
      if (!n) break;
      size += n;
    }
    if (size > MAX_BYTES) problem('invalid', '', 'File exceeds 262144 bytes');
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
    } catch {
      problem('invalid', '', 'Invalid UTF-8');
    }
  } finally {
    closeSync(fd);
  }
}

// JSON.parse checks syntax but collapses duplicate names. Walk the original
// tokens before using its result, comparing decoded keys within each object.
export function parseManifest(source) {
  let data;
  try {
    data = JSON.parse(source);
  } catch (error) {
    // Node may quote malformed input that itself contains "position 123".
    const offset = /at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(error.message)?.[1];
    problem('invalid', '', 'Malformed JSON' + (offset ? ' at offset ' + offset : ''));
  }
  const tokens = source.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]|[^\s,:\[\]{}"]+/g);
  const next = () => tokens.next().value[0];
  function visit(token, path, depth) {
    if (token !== '{' && token !== '[') return;
    if (depth > 32) problem('invalid', path, 'JSON depth exceeds 32');
    if (token === '[') {
      let index = 0;
      for (let t = next(); t !== ']'; t = next())
        visit(t, pointer(path, String(index++)), depth + 1);
    } else {
      const seen = new Set();
      for (let t = next(); t !== '}'; t = next()) {
        const key = JSON.parse(t);
        const child = pointer(path, key);
        if (seen.has(key)) problem('invalid', child, 'Duplicate JSON key');
        seen.add(key);
        visit(next(), child, depth + 1);
      }
    }
  }
  visit(next(), '', 1);
  if (!data || typeof data !== 'object' || Array.isArray(data))
    problem('invalid', '', 'Expected a manifest object');
  return data;
}

export function validPath(value) {
  return value.length <= 256 && value.startsWith('./') &&
    value.slice(2).split('/').every(part =>
      /^[A-Za-z0-9_.-]+$/.test(part) && !/^(?:\.|\.\.|node_modules)$/i.test(part));
}

export const condition = key => /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(key);

function validate(value, path, root = false, budget = { remaining: 512 }) {
  const reject = reason => problem('unsupported', path, reason);
  if (--budget.remaining < 0) reject('Exports exceeds 512 values');
  if (value === null) {
    if (root) reject('Top-level exports null is outside the subset');
    return;
  }
  if (typeof value === 'string') {
    if (!validPath(value)) reject('Expected a simple ./ target without patterns');
    return;
  }
  if (Array.isArray(value)) reject('Array targets are unsupported');
  if (typeof value !== 'object') reject('Expected a string, null or condition object');
  const keys = Object.keys(value);
  if (!keys.length) reject('Empty object');
  const map = keys.some(k => k.startsWith('.'));
  if (map && keys.some(k => !k.startsWith('.'))) reject('Mixed subpaths and conditions');
  if (map && !root) reject('Nested subpath map');
  for (const key of keys) {
    const child = pointer(path, key);
    if (map && key !== '.' && !validPath(key))
      problem('unsupported', child, 'Expected an exact subpath without patterns');
    if (!map && !condition(key))
      problem('unsupported', child, 'Invalid or numeric condition name');
    validate(value[key], child, false, budget);
  }
  return map;
}

export function load(file) {
  try {
    const data = parseManifest(readLocal(file));
    if (!Object.hasOwn(data, 'exports')) problem('unsupported', '/exports', 'Missing exports');
    const map = validate(data.exports, '/exports', true);
    return { value: data.exports, map };
  } catch (error) {
    if (error.detail) return error.detail;
    if (error.code) return { status: 'invalid', location: '', reason: 'Cannot read file (' + error.code + ')' };
    throw error;
  }
}
