#!/usr/bin/env node
import { load, validPath, condition } from './manifest.mjs';
import { compare } from './compare.mjs';

const help = `Exports Branch Diff — compare conditional exports as data

Usage:
  node cli.mjs BEFORE AFTER --subpath PATH --conditions LIST [options]

  --subpath PATH     Exact "." or "./name" (one per run)
  --conditions LIST  Comma-separated names, repeat for multiple profiles
                     Use "-" for an empty set. default always matches.
  --json             Emit schema version 1
  --fail-on-change   Exit 1 for outcome or trace-only differences
  -h, --help         Show this help

Exit 0 on successful comparison by default, 2 on invalid input or usage,
3 on unsupported exports. No implicit Node conditions or file resolution.

Example:
  node cli.mjs fixtures/before.json fixtures/after.json --subpath . --conditions node,import --conditions node,require`;

function options(args) {
  const [before, after, ...rest] = args;
  const fail = message => { throw new Error(message); };
  if (!before || !after || before.startsWith('-') || after.startsWith('-'))
    fail('Provide two file paths first');
  const profiles = [];
  const seen = new Set();
  let subpath;
  while (rest.length) {
    const flag = rest.shift();
    if (seen.has(flag) && flag !== '--conditions') fail('Repeated option: ' + flag);
    seen.add(flag);
    if (flag === '--subpath') {
      subpath = rest.shift();
      if (!subpath || (subpath !== '.' && !validPath(subpath))) fail('Expected an exact subpath');
    } else if (flag === '--conditions') {
      const list = rest.shift();
      const names = list === '-' ? [] : list?.split(',');
      if (!names || names.length > 32 || !names.every(condition)) fail('Invalid condition list (max 32 names)');
      if (profiles.length >= 8) fail('At most 8 profiles');
      profiles.push([...new Set(names)].sort());
    } else if (!['--json', '--fail-on-change'].includes(flag)) fail('Unknown option: ' + flag);
  }
  if (!subpath || !profiles.length) fail('Both --subpath and --conditions are required');
  return { before, after, subpath, profiles, strict: seen.has('--fail-on-change') };
}

function format(report) {
  const lines = ['Exports Branch Diff  ' + report.subpath];
  for (const { conditions, change, before, after } of report.rows) {
    lines.push('', '[' + conditions.join(', ') + ']  ' + change);
    for (const [label, side] of Object.entries({ before, after })) {
      lines.push('  ' + label.padEnd(7) + side.status + (side.target ? ' ' + side.target : ''));
      if (!side.trace) lines.push('    ' + JSON.stringify(side.location) + '  ' + side.reason);
      else for (const event of side.trace)
        lines.push('    ' + event.action.padEnd(25) + event.location);
    }
  }
  return lines.join('\n');
}

function main(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help);
    return 0;
  }
  const json = args.includes('--json');
  let config;
  try {
    config = options(args);
  } catch (error) {
    if (json) console.log(JSON.stringify({ schemaVersion: 1, error: { status: 'invalid', reason: error.message } }));
    else console.error(JSON.stringify(error.message) + ' (see --help)');
    return 2;
  }
  const { before, after, subpath, profiles, strict } = config;
  const a = load(before);
  const b = load(after);
  const report = compare(a, b, subpath, profiles);
  console.log(json ? JSON.stringify(report, null, 2) : format(report));
  if ([a, b].some(side => side.status === 'invalid')) return 2;
  if (a.status || b.status) return 3;
  return strict && report.rows.some(row => row.change !== 'none') ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
