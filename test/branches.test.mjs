import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load } from '../manifest.mjs';
import { select, compare } from '../compare.mjs';

function workspace(t) {
  const dir = mkdtempSync('./.branch-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fixture(t) {
  const file = join(workspace(t), 'package.json');
  const raw = source => {
    writeFileSync(file, source);
    return load(file);
  };
  return { file, raw, pkg: value => raw(JSON.stringify({ exports: value })) };
}

test('object order wins over profile order, including default', t => {
  const { pkg } = fixture(t);
  const first = pkg({ node: './n', import: './i' });
  const second = pkg({ import: './i', node: './n' });
  const row = compare(first, second, '.', [['import', 'node']]).rows[0];
  assert.equal(row.change, 'outcome');
  assert.equal(row.before.target, './n');
  assert.equal(row.after.target, './i');
  const result = select(pkg({ default: './d', node: './n' }), '.', ['node']);
  assert.equal(result.target, './d');
  assert.deepEqual(result.trace.map(x => x.action),
    ['root-shorthand', 'always-matches', 'selected', 'skipped-after-selection']);
});

test('nested exhaustion resumes parent, null stops it', t => {
  const { pkg } = fixture(t);
  const data = pkg({ '.': { node: { require: null }, default: './d' } });
  const result = select(data, '.', ['node']);
  assert.equal(result.target, './d');
  assert.deepEqual(result.trace.map(x => x.action),
    ['exact-match', 'matched', 'inactive', 'conditions-exhausted', 'fallthrough', 'always-matches', 'selected']);
  assert.equal(select(data, '.', ['node', 'require']).status, 'blocked');
});

test('exact keys, no implicit conditions, root shorthand and trace-only', t => {
  const { pkg } = fixture(t);
  const data = pkg({ './a': { node: './a.js' }, './b': null });
  assert.equal(select(data, './a', []).status, 'no-match');
  assert.equal(select(data, './a.js', ['node']).status, 'no-match');
  assert.equal(select(data, './a', ['node']).target, './a.js');
  assert.equal(select(data, './b', []).status, 'blocked');
  assert.equal(select(pkg('./a.js'), './a', []).status, 'no-match');
  assert.equal(compare(pkg('./a.js'), pkg({ default: './a.js' }), '.', [[]]).rows[0].change, 'trace-only');
});

test('malformed, escaped duplicates anywhere and invalid encoding', t => {
  const { raw } = fixture(t);
  for (const source of ['{', '[]', '{"exports":true,}', Buffer.from([255])])
    assert.equal(raw(source).status, 'invalid');
  const duplicate = raw('{"exports":{"node":"./a","\\u006eode":null}}');
  assert.equal(duplicate.status, 'invalid');
  assert.equal(duplicate.location, '/exports/node');
  assert.equal(raw('{"x":[{"a/b":1,"a/b":2}]}').location, '/x/0/a~1b');
  assert.equal(raw('{"exports":"./ok","x":["a,b",{},true,null,1e-4]}').value, './ok');
  assert.equal(raw('position 777').reason, 'Malformed JSON');
  assert.equal(raw('{"exports":null,"\\u0065xports":"./ok"}').location, '/exports');
  assert.equal(raw('{"exports":{"./a~b":null,".\\/a~b":"./ok"}}').location, '/exports/.~1a~0b');
  assert.equal(raw('{"exports":{"__proto__":null,"__proto__":null}}').status, 'invalid');
  assert.equal(raw('{"exports":{".":{"node":null},"./a":{"node":null}}}').map, true);
});

test('reject unsupported structures and ambiguous paths even in skipped branches', t => {
  const { pkg, raw } = fixture(t);
  for (const value of [null, {}, [], true, { 1: './a' }, { '.': './a', node: null },
    { './*': './a' }, { node: { '.': './x' } }, { default: './ok', other: [] },
    './a*', './a//b', './a/', '../a', './.', './a/../b', './NODE_MODULES/a',
    './x%20', './x?y', './x#y', './a\\b', 'pkg', './' + 'x'.repeat(255)])
    assert.equal(pkg(value).status, 'unsupported', JSON.stringify(value));
  assert.equal(pkg({ './a': { import: [] } }).location, '/exports/.~1a/import');
  assert.equal(raw('{"imports":{},"main":"./a"}').status, 'unsupported');
});

test('byte, nesting and exports limits', t => {
  const { pkg, raw } = fixture(t);
  const source = '{"exports":"./a","note":"ü"}';
  const full = source + ' '.repeat(262144 - Buffer.byteLength(source));
  assert.equal(raw(full).value, './a');
  assert.match(raw(full + ' ').reason, /bytes/);
  const nested = n => '{"exports":' + '{"default":'.repeat(n) + '"./a"' + '}'.repeat(n + 1);
  assert.equal(select(raw(nested(31)), '.', []).target, './a');
  assert.match(raw(nested(32)).reason, /depth/);
  const limit = pkg(Object.fromEntries(Array.from({ length: 511 }, (_, i) => ['k' + i, null])));
  assert.equal(select(limit, '.', ['k510']).status, 'blocked');
  assert.match(pkg(Object.fromEntries(Array.from({ length: 512 }, (_, i) => ['k' + i, null]))).reason, /512/);
});

test('paths, conditions and diagnostics at subset boundaries', t => {
  const { pkg } = fixture(t);
  const path = './' + 'x'.repeat(254);
  const key = 'x'.repeat(64);
  assert.equal(select(pkg({ [path]: { [key]: path } }), path, [key]).target, path);
  for (const [value, location] of [
    [{ [path + 'x']: null }, '/exports/.' + '~1' + 'x'.repeat(255)],
    [{ [key + 'x']: null }, '/exports/' + key + 'x'],
    [{ './foo/*': './ok' }, '/exports/.~1foo~1*'],
    [{ './ok': './ok', './bad': ['./x'] }, '/exports/.~1bad'],
    [{ default: './x', node: { import: './x', './a': null } }, '/exports/node'],
    [{ default: './x', node: { '01': null } }, '/exports/node/01'],
    [{ node: { '4294967294': null } }, '/exports/node/4294967294'],
    [{ '.': './x', default: './y' }, '/exports'],
    ...['./x/..', './x/.', './a/Node_Modules/b', './x/%2F', './x\n', './x\u0000',
      './x *', './**', './x:y', './a#fragment', './a?x'].map(x => [{ default: x }, '/exports/default'])
  ]) {
    const issue = pkg(value);
    assert.equal(issue.status, 'unsupported');
    assert.equal(issue.location, location);
  }
});

function cli(...args) {
  const run = spawnSync(process.execPath, ['cli.mjs', ...args, '--json'], { encoding: 'utf8' });
  assert.equal(run.stderr, '');
  return { code: run.status, data: JSON.parse(run.stdout), text: run.stdout };
}

test('empty profile and the literal condition empty have distinct labels', t => {
  const { file, pkg } = fixture(t);
  pkg({ empty: './yes', default: './no' });
  const run = spawnSync(process.execPath, ['cli.mjs', file, file, '--subpath', '.',
    '--conditions', '-', '--conditions', 'empty'], { encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /\[\]  none\s+before\s+target \.\/no/);
  assert.match(run.stdout, /\[empty\]  none\s+before\s+target \.\/yes/);
});

test('JSON preserves profile order, normalizes sets and reports only valid comparisons', t => {
  const a = fixture(t);
  const b = fixture(t);
  const strict = ['--subpath', '.', '--conditions', '-', '--conditions', 'node,import,node', '--fail-on-change'];
  const run = () => cli(a.file, b.file, ...strict);
  a.pkg({ node: null });
  b.pkg({ node: './a' });
  const result = run();
  assert.equal(result.code, 1);
  assert.deepEqual(result.data.rows.map(r => [r.conditions, r.change, r.before.status, r.after.status]),
    [[[], 'none', 'no-match', 'no-match'], [['import', 'node'], 'outcome', 'blocked', 'target']]);
  a.pkg({ node: ['./bad'] });
  const unsupported = run();
  assert.equal(unsupported.code, 3);
  assert.equal(unsupported.data.rows[1].before.location, '/exports/node');
  assert.equal(unsupported.data.rows[1].after.target, './a');
  b.raw('{"exports":null,"exports":null}');
  const invalid = run();
  assert.equal(invalid.code, 2);
  assert.equal(invalid.text, run().text);
  for (const row of invalid.data.rows) {
    assert.equal(row.change, 'unavailable');
    assert.equal(row.before.status, 'unsupported');
    assert.equal(row.after.status, 'invalid');
    assert.equal(row.after.location, '/exports');
  }
});

test('CLI accepts inclusive limits and rejects longer names, paths and missing arguments', () => {
  const file = 'fixtures/before.json';
  const path = './' + 'a'.repeat(254);
  const name = 'a'.repeat(64);
  const list = [name, ...Array.from({ length: 31 }, (_, i) => 'k' + i)].join(',');
  const result = cli(file, file, '--subpath', path, ...Array(8).fill(['--conditions', list]).flat());
  assert.equal(result.code, 0);
  assert.equal(result.data.rows.length, 8);
  assert.equal(result.data.rows[7].conditions.length, 32);
  for (const args of [['--subpath', path + 'a', '--conditions', '-'],
    ['--subpath', '.', '--conditions', name + 'a'], ['--subpath', '.', '--conditions', 'node,'],
    ['--subpath', '.'], ['--conditions', '-']]) {
    const failure = cli(file, file, ...args);
    assert.equal(failure.code, 2);
    assert.equal(failure.data.schemaVersion, 1);
    assert.equal(failure.data.error.status, 'invalid');
  }
});

test('CLI deterministic JSON, exit precedence, profile limits and opt-in change', t => {
  const { raw, file } = fixture(t);
  const a = 'fixtures/before.json';
  const b = 'fixtures/after.json';
  const flags = ['--subpath', '.', '--conditions', 'node,import'];
  const result = cli(a, b, ...flags);
  assert.equal(result.code, 0);
  assert.equal(result.data.schemaVersion, 1);
  assert.equal(result.text, cli(a, b, ...flags).text);
  flags.push('--fail-on-change');
  assert.equal(cli(a, b, ...flags).code, 1);
  assert.equal(cli(a, a, ...flags).code, 0);
  assert.equal(cli(a, b, '--subpath', './signal', '--conditions', '-', '--fail-on-change').code, 1);
  raw('{"exports":[]}');
  assert.equal(cli(file, b, ...flags).code, 3);
  raw('{');
  assert.equal(cli(file, b, ...flags).code, 2);
  assert.equal(cli(a, b, '--subpath', './*', '--conditions', '-').code, 2);
  assert.equal(cli(a, b, ...flags, ...Array(8).fill(['--conditions', '-']).flat()).code, 2);
  assert.equal(cli(a, b, '--subpath', '.', '--conditions', Array(33).fill('a').join(',')).code, 2);
});

test('installed Node resolves synthetic empty files without loading targets', async t => {
  t.diagnostic([process.version, process.platform, process.arch].join(' '));
  const dir = workspace(t);
  const exports = {
    '.': { node: { import: './a.mjs', require: './b.cjs' }, default: './c.js' },
    './early': { default: './c.js', node: './a.mjs' },
    './resume': { node: { fictional_unset: './b.cjs' }, default: './a.mjs' },
    './order': { import: './c.js', node: './b.cjs' },
    './blocked': { node: null, default: './c.js' },
    './inactive': { fictional_unset: './a.mjs' },
    './reverse': { node: './b.cjs', import: './c.js' },
    './late-default': { node: './a.mjs', default: './c.js' },
    './deep': { node: { default: { fictional_unset: null }, require: './b.cjs' }, import: './a.mjs' },
    './nested-null': { node: { import: null, require: './b.cjs' }, default: './c.js' },
    './null-default': { default: null, node: './a.mjs' },
    './direct-null': null,
    './exact/a.js': './c.js'
  };
  // Only the test adapter is imported. Its location sets the lookup base.
  const adapter = join(dir, 'adapter.mjs');
  writeFileSync(adapter, [
    "import { createRequire } from 'node:module';",
    "import { pathToFileURL } from 'node:url';",
    "const req = createRequire(import.meta.url);",
    "export const esm = id => import.meta.resolve(id);",
    "export const cjs = id => pathToFileURL(req.resolve(id)).href;"
  ].join('\n'));
  const { esm, cjs } = await import(pathToFileURL(adapter).href);
  let checks = 0;
  for (const [suffix, value, keys] of [
    ['map', exports, [...Object.keys(exports), './missing', './exact/a']],
    ['string', './c.js', ['.', './c.js']],
    ['conditions', { require: './b.cjs', default: './a.mjs' }, ['.', './missing']],
    ['blocked', { '.': null, './other': './a.mjs' }, ['.', './other']]
  ]) {
    const name = 'fictional-branch-' + suffix;
    const folder = join(dir, 'node_modules', name);
    mkdirSync(folder, { recursive: true });
    const manifest = join(folder, 'package.json');
    writeFileSync(manifest, JSON.stringify({ name, exports: value }));
    for (const leaf of ['a.mjs', 'b.cjs', 'c.js']) writeFileSync(join(folder, leaf), '');
    const model = load(manifest);
    for (const key of keys) {
      for (const [condition, resolve] of [['import', esm], ['require', cjs]]) {
        const id = name + key.slice(1);
        const prediction = select(model, key, ['node', condition]);
        const label = condition + ' ' + id;
        if (prediction.status === 'target') {
          assert.equal(resolve(id), pathToFileURL(join(folder, prediction.target)).href, label);
        } else {
          assert.ok(['blocked', 'no-match'].includes(prediction.status), label);
          assert.throws(() => resolve(id), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, label);
        }
        checks++;
      }
    }
  }
  t.diagnostic(checks + ' synthetic resolution checks');
});
