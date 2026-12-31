import { pointer } from './manifest.mjs';

export function select(manifest, subpath, conditions) {
  if (manifest.status) return manifest;
  const { value, map } = manifest;
  const trace = [];
  const step = (location, action) => trace.push({ location, action });
  function walk(branch, path) {
    if (branch === null) {
      step(path, 'blocked');
      return { status: 'blocked' };
    }
    if (typeof branch === 'string') {
      step(path, 'selected');
      return { status: 'target', target: branch };
    }
    let result;
    for (const [name, child] of Object.entries(branch)) {
      const location = pointer(path, name);
      if (result) step(location, 'skipped-after-selection');
      else if (name !== 'default' && !conditions.includes(name)) step(location, 'inactive');
      else {
        step(location, name === 'default' ? 'always-matches' : 'matched');
        result = walk(child, location);
        if (!result) step(location, 'fallthrough');
      }
    }
    if (!result) step(path, 'conditions-exhausted');
    return result;
  }

  const exact = pointer('/exports', subpath);
  if (map ? !Object.hasOwn(value, subpath) : subpath !== '.') {
    step(exact, 'missing-exact-key');
    return { status: 'no-match', trace };
  }
  const path = map ? exact : '/exports';
  step(path, map ? 'exact-match' : 'root-shorthand');
  return { ...(walk(map ? value[subpath] : value, path) ?? { status: 'no-match' }), trace };
}

export function compare(before, after, subpath, profiles) {
  const rows = profiles.map(conditions => {
    const a = select(before, subpath, conditions);
    const b = select(after, subpath, conditions);
    let change = 'unavailable';
    if (a.trace && b.trace) {
      if (a.status !== b.status || a.target !== b.target) change = 'outcome';
      else change = JSON.stringify(a.trace) === JSON.stringify(b.trace) ? 'none' : 'trace-only';
    }
    return { conditions, change, before: a, after: b };
  });
  return { schemaVersion: 1, subpath, rows };
}
