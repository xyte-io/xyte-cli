import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { runProcess } from '../src/utils/run-command';

describe('runProcess', () => {
  it('captures stdout', async () => {
    const result = await runProcess('echo', ['hello']);
    expect(result.stdout.trim()).toBe('hello');
    expect(result.code).toBe(0);
  });

  it('captures stderr', async () => {
    const result = await runProcess('sh', ['-c', 'echo err >&2']);
    expect(result.stderr.trim()).toBe('err');
  });

  it('returns non-zero exit code on failure', async () => {
    const result = await runProcess('sh', ['-c', 'exit 42']);
    expect(result.code).toBe(42);
  });

  it('passes input via stdin', async () => {
    const result = await runProcess('cat', [], { input: 'piped' });
    expect(result.stdout).toBe('piped');
  });

  // `xyte-cli upgrade` spawns npm.cmd with this argv; npm.cmd is a batch file that hands %* to node.
  it.runIf(process.platform === 'win32')('passes the upgrade install argv through a batch file unchanged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'run-command-'));
    try {
      writeFileSync(join(dir, 'print-argv.js'), 'console.log(JSON.stringify(process.argv.slice(2)));');
      const batchPath = join(dir, 'fake-npm.cmd');
      writeFileSync(batchPath, `@"${process.execPath}" "%~dp0print-argv.js" %*\r\n`);
      const args = ['install', '--global', '@xyteai/cli@1.2.3'];

      const result = await runProcess(batchPath, args, { stdinMode: 'ignore' });

      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout.trim())).toEqual(args);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
