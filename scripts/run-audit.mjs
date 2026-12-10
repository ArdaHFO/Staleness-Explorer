import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import os from 'node:os';

const ROOT = resolve(process.cwd());
const LOGS = join(ROOT, 'audit', 'generated', 'logs');
const VERIFICATION = join(ROOT, 'audit', 'generated', 'verification');
mkdirSync(LOGS, { recursive: true });
mkdirSync(VERIFICATION, { recursive: true });

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const startedAt = new Date();
const steps = [];

function run(name, command, args, logName, options = {}) {
  console.log(`\n=== ${name} ===`);
  const started = Date.now();
  const useCmd = process.platform === 'win32';
  const spawnCommand = useCmd ? (process.env.ComSpec || 'cmd.exe') : command;
  const spawnArgs = useCmd ? ['/d', '/s', '/c', [command, ...args].join(' ')] : args;
  const result = spawnSync(spawnCommand, spawnArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...(options.env ?? {}) },
  });
  const log = [
    `$ ${command} ${args.join(' ')}`,
    `started: ${new Date(started).toISOString()}`,
    `exitCode: ${result.status}`,
    '',
    '--- stdout ---',
    result.stdout ?? '',
    '--- stderr ---',
    result.stderr ?? '',
  ].join('\n');
  writeFileSync(join(LOGS, logName), log);
  const step = {
    name,
    command: [command, ...args].join(' '),
    exitCode: result.status,
    durationMs: Date.now() - started,
    log: `audit/generated/logs/${logName}`,
    stdoutTail: (result.stdout ?? '').split('\n').slice(-20).join('\n'),
    stderrTail: (result.stderr ?? '').split('\n').slice(-20).join('\n'),
    error: result.error ? String(result.error) : null,
  };
  steps.push(step);
  console.log(`${name}: exit ${result.status} in ${step.durationMs} ms`);
  return result.status === 0;
}

run('Unit and mathematical tests', npm, ['test'], 'unit-tests.log');
run('Production build', npm, ['run', 'build'], 'build.log');
run('Independent acceptance and 220-case coverage audit', npm, ['run', 'audit:math'], 'math-audit.log');
run('Fix Review v2 reproduction', npx, ['vite-node', 'scripts/reproduce-fix-review-v2.ts'], 'fix-review-v2-after.log');
run('Fix Review v3 reproduction', npx, ['vite-node', 'scripts/reproduce-fix-review-v3.ts'], 'fix-review-v3-after.log');
run('Playwright production UI/offline tests', npx, ['playwright', 'test'], 'playwright.log');
run('Real screenshots, SVG, raw data and status evidence', npm, ['run', 'audit:evidence'], 'evidence.log');

const summaryBeforeZip = {
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  platform: process.platform,
  osRelease: os.release(),
  node: process.version,
  cwd: ROOT,
  steps,
  failedSteps: steps.filter((step) => step.exitCode !== 0).length,
  skippedSteps: steps.filter((step) => step.exitCode === null).length,
};
writeFileSync(join(VERIFICATION, 'audit-run-summary.json'), JSON.stringify(summaryBeforeZip, null, 2));

const zipOk = run('Single review ZIP', npm, ['run', 'audit:zip'], 'zip.log');
const finalSummary = {
  ...summaryBeforeZip,
  finishedAt: new Date().toISOString(),
  zip: {
    exitCode: steps[steps.length - 1].exitCode,
    log: 'audit/generated/logs/zip.log',
  },
  failedSteps: steps.filter((step) => step.exitCode !== 0).length,
  skippedSteps: steps.filter((step) => step.exitCode === null).length,
};
writeFileSync(join(VERIFICATION, 'audit-run-summary.json'), JSON.stringify(finalSummary, null, 2));

if (!zipOk || finalSummary.failedSteps > 0) {
  console.error('Audit completed with failures. See audit/generated/logs and verification/audit-run-summary.json');
  process.exitCode = 1;
} else {
  console.log('\nAudit complete. Review archive: Staleness_Explorer_Fix_Review_v3.zip');
}
