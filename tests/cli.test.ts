import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { createCli } from '../src/cli/index';
import type { EnvironmentDoctorReport } from '../src/workflows/environment-doctor';
import { MemorySecretStore } from '../src/secure/secret-store';
import { MemoryProfileStore } from './support/memory-profile-store';
import { buildDeepDive } from '../src/workflows/fleet-insights';

function nodeEvalCommand(script: string): string {
  return `"${process.execPath}" -e ${JSON.stringify(script)}`;
}

function makeEnvironmentDoctorReport(): EnvironmentDoctorReport {
  return {
    schemaVersion: 'xyte.doctor.environment.v1',
    generatedAtUtc: '2026-06-09T00:00:00.000Z',
    status: 'ok',
    environment: {
      platform: 'linux',
      arch: 'x64',
      cwd: '/workspace',
      home: '/home/user',
      tempDir: '/tmp',
      configDir: '/home/user/.config/xyte-cli',
      node: { available: true, path: '/usr/bin/node', version: 'v22.13.0', required: '>=22' },
      npm: { available: true, path: '/usr/bin/npm' },
      npx: { available: true, path: '/usr/bin/npx' },
      xyteCli: { available: true, path: '/usr/local/bin/xyte-cli' }
    },
    checks: {
      nodeVersion: { status: 'ok', message: 'Node v22.13.0 satisfies >=22.' },
      cwdWritable: { status: 'ok', path: '/workspace', message: 'Writable.' },
      homeWritable: { status: 'ok', path: '/home/user', message: 'Writable.' },
      tempWritable: { status: 'ok', path: '/tmp', message: 'Writable.' },
      configDirWritable: { status: 'ok', path: '/home/user/.config/xyte-cli', message: 'Writable.' },
      workspaceRuntimeWritable: { status: 'ok', path: '/workspace/.xyte-cli/runtime', message: 'Writable.' },
      configDirOutsideWorkspace: { status: 'ok', message: 'Config directory is outside the workspace.' },
      secretStore: { status: 'ok', backend: 'keychain', message: 'Native secret storage is available.' },
      network: {
        status: 'skipped',
        url: 'https://registry.npmjs.org/@xyteai%2fcli/latest',
        message: 'Network check skipped.'
      }
    },
    recommendations: {
      mode: 'existing',
      nextCommand: 'xyte-cli doctor environment --format json',
      commandPrefix: 'xyte-cli',
      notes: ['Do not paste API keys into AI chat or store API keys inside the repo.']
    }
  };
}

describe('cli integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it('rejects invalid global output before command-local defaults shadow it', async () => {
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await expect(program.parseAsync(['node', 'xyte-cli', '--output', 'banana', 'logs', 'list'])).rejects.toThrow(
      'Invalid output mode'
    );
  });

  it('rejects invalid global error format before command execution', async () => {
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await expect(program.parseAsync(['node', 'xyte-cli', '--error-format', 'xml', 'logs', 'list'])).rejects.toThrow(
      'Invalid error format'
    );
  });

  it('runs the update notifier after successful interactive commands', async () => {
    const updateNotifier = vi.fn().mockResolvedValue({ notified: false, checked: false, reason: 'test' });
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() },
      isTTY: true,
      stdoutIsTTY: true,
      env: {
        XYTE_CLI_CONFIG_DIR: mkdtempSync(join(tmpdir(), 'xyte-cli-notifier-')),
        NODE_ENV: 'development'
      },
      updateNotifier
    });

    await program.parseAsync(['node', 'xyte-cli', 'doctor', 'install', '--format', 'text']);

    expect(updateNotifier).toHaveBeenCalledWith(
      expect.objectContaining({
        commandPath: 'xyte-cli doctor install',
        isInteractive: true,
        stdoutIsTTY: true
      })
    );
  });

  it('suppresses update checks for commands that always print JSON', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ version: '0.12.3' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    );
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr,
      isTTY: true,
      stdoutIsTTY: true,
      env: {
        XYTE_CLI_CONFIG_DIR: mkdtempSync(join(tmpdir(), 'xyte-cli-always-json-')),
        NODE_ENV: 'development'
      },
      upgradeDependencies: {
        fetchImpl,
        getCurrentVersion: () => '0.12.0'
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'config', 'tenant', 'list']);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(stderr.write.mock.calls.map((call) => String(call[0])).join('')).not.toContain(
      'A new version of xyte-cli is available'
    );
    expect(() => JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''))).not.toThrow();
  });

  it('suppresses update checks for command-local default JSON output', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ version: '0.12.3' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    );
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr,
      isTTY: true,
      stdoutIsTTY: true,
      env: {
        XYTE_CLI_CONFIG_DIR: mkdtempSync(join(tmpdir(), 'xyte-cli-json-notifier-')),
        NODE_ENV: 'development'
      },
      upgradeDependencies: {
        fetchImpl,
        getCurrentVersion: () => '0.12.0'
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'doctor', 'install']);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(stderr.write.mock.calls.map((call) => String(call[0])).join('')).not.toContain(
      'A new version of xyte-cli is available'
    );
    expect(() => JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''))).not.toThrow();
  });

  it('allows read-only calls without --allow-write', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');

    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');

    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ result: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.getOrganizationInfo',
      '--tenant',
      'acme'
    ]);

    expect(stdout.write).toHaveBeenCalled();
  });

  it('passes query filters through call requests', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');

    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');

    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.spaces.getSpaces',
      '--tenant',
      'acme',
      '--query-json',
      '{"name":"Chicago Office","space_type":"customer"}'
    ]);

    expect(fetchMock).toHaveBeenCalled();
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('name=Chicago+Office');
    expect(calledUrl).toContain('space_type=customer');
  });

  it('passes --query shorthand filters through call requests', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');

    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');

    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.spaces.getSpaces',
      '--tenant',
      'acme',
      '--query',
      'path_includes=Regional Offices&name=South Wing'
    ]);

    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('path_includes=Regional+Offices');
    expect(calledUrl).toContain('name=South+Wing');
  });

  it('URL-encodes a + time-zone offset in --query shorthand', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-partner', 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'partner.orders.getOrders',
      '--tenant',
      'acme',
      '--query',
      'created_from=2026-01-01T00:00:00+02:00'
    ]);

    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('created_from=2026-01-01T00%3A00%3A00%2B02%3A00');
  });

  it('records api call notes in envelope output and action logs', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-note-log-'));
    const logPath = join(tmpRoot, 'actions.ndjson');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      '--log-actions-path',
      logPath,
      'api',
      'call',
      'organization.devices.moveDevice',
      '--tenant',
      'acme',
      '--path-json',
      '{"device_id":"dev-1"}',
      '--body-json',
      '{"space_id":99592}',
      '--note',
      'Moving dev-1 into South Wing',
      '--output-mode',
      'envelope'
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.note).toBe('Moving dev-1 into South Wing');
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    const calledInit = fetchMock.mock.calls[0][1] as RequestInit | undefined;
    expect(calledUrl).toContain('/core/v1/organization/devices/dev-1/move');
    expect(calledInit?.method).toBe('POST');
    expect(calledInit?.body).toBe(JSON.stringify({ space_id: 99592 }));
    expect(stderr.write).toHaveBeenCalledWith('Note: Moving dev-1 into South Wing\n');
    const logEntries = readFileSync(logPath, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(
      logEntries.some((entry) => entry.event === 'api.call.note' && entry.data?.note === 'Moving dev-1 into South Wing')
    ).toBe(true);
  });

  it('rejects removed device endpoint metadata lookups', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'api', 'endpoints', 'describe', 'device.registration.getChildDevices'])
    ).rejects.toThrow('Unknown endpoint key');
  });

  it('allows write calls without the legacy write flag', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.commands.sendCommand',
      '--tenant',
      'acme',
      '--path-json',
      '{"device_id":"dev-1"}',
      '--body-json',
      '{"command":"set_input","extra_params":{"input":"33"}}'
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0][1] as RequestInit | undefined)?.body).toBe(
      JSON.stringify({ command: 'set_input', extra_params: { input: '33' } })
    );
  });

  it.each([
    {
      label: 'model metadata name used as the request key',
      bodyJson: '{"name":"set_input"}',
      expectedError: 'use "command" instead of "name"'
    },
    {
      label: 'response-only params',
      bodyJson: '{"command":"set_input","params":{"input":"33"}}',
      expectedError: 'use "extra_params" instead of "params"'
    },
    {
      label: 'non-object extra_params',
      bodyJson: '{"command":"set_input","extra_params":["33"]}',
      expectedError: '"extra_params" must be a JSON object'
    }
  ])('rejects $label in a raw sendCommand body before calling the API', async ({ bodyJson, expectedError }) => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const program = createCli({
      profileStore,
      secretStore,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'api',
        'call',
        'organization.commands.sendCommand',
        '--tenant',
        'acme',
        '--path-json',
        '{"device_id":"dev-1"}',
        '--body-json',
        bodyJson
      ])
    ).rejects.toThrow(expectedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows organization update device call without the legacy write flag', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.devices.updateDevice',
      '--tenant',
      'acme',
      '--path-json',
      '{"device_id":"dev-1"}',
      '--body-json',
      '{"nickname":"Lab Unit"}'
    ]);

    expect(fetchMock).toHaveBeenCalled();
  });

  it('allows organization update device call without legacy write flags', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');

    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');

    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.devices.updateDevice',
      '--tenant',
      'acme',
      '--path-json',
      '{"device_id":"dev-1"}',
      '--body-json',
      '{"nickname":"Lab Unit"}'
    ]);

    expect(fetchMock).toHaveBeenCalled();
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('/core/v1/organization/devices/dev-1');
  });

  it('allows partner close ticket call without the legacy write flag', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-partner', 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'partner.tickets.closeTicket',
      '--tenant',
      'acme',
      '--path-json',
      '{"ticket_id":"tic-1"}'
    ]);

    expect(fetchMock).toHaveBeenCalled();
  });

  it('builds utility prepare for claim-device and scaffolds files', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-utility-prepare-claim-'));
    const inputPath = join(tmpRoot, 'source.csv');
    const outputDir = join(tmpRoot, 'out');
    writeFileSync(inputPath, 'raw', 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'prepare',
      '--input',
      inputPath,
      '--action',
      'organization.devices.claimDevice',
      '--tenant',
      'acme',
      '--output-dir',
      outputDir
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.utility.prepare.v1');
    expect(parsed.actionKey).toBe('organization.devices.claimDevice');
    expect(parsed.mode).toBe('friendly');
    expect(parsed.suggestedCommands.next).toContain('Preflight gate');
    expect(parsed.suggestedCommands.apply).toContain('organization.devices.claimDevice');
    expect(parsed.suggestedCommands.apply).toContain('--body-json');
    expect(existsSync(join(outputDir, 'organization-devices-claimdevice.csv'))).toBe(true);
    expect(existsSync(join(outputDir, 'organization-devices-claimdevice.rejected.csv'))).toBe(true);
    expect(existsSync(join(outputDir, 'organization-devices-claimdevice.notes.md'))).toBe(true);
  });

  it('builds utility prepare for device.move and scaffolds files', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-utility-prepare-move-'));
    const inputPath = join(tmpRoot, 'source.json');
    const outputDir = join(tmpRoot, 'out');
    writeFileSync(inputPath, '[]', 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'prepare',
      '--input',
      inputPath,
      '--action',
      'device.move',
      '--tenant',
      'acme',
      '--output-dir',
      outputDir
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.actionKey).toBe('device.move');
    expect(parsed.executionSupport).toBe('device.move');
    expect(existsSync(join(outputDir, 'device-move.csv'))).toBe(true);
  });

  it('builds utility prepare for space.import-tree and scaffolds files', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-utility-prepare-space-'));
    const inputPath = join(tmpRoot, 'source.pdf');
    const outputDir = join(tmpRoot, 'out');
    writeFileSync(inputPath, 'raw', 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'prepare',
      '--input',
      inputPath,
      '--action',
      'space.import-tree',
      '--tenant',
      'acme',
      '--output-dir',
      outputDir
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.utility.prepare.v1');
    expect(parsed.actionKey).toBe('space.import-tree');
    expect(parsed.mode).toBe('friendly');
    expect(existsSync(join(outputDir, 'space-import-tree.csv'))).toBe(true);
    expect(existsSync(join(outputDir, 'space-import-tree.rejected.csv'))).toBe(true);
    expect(existsSync(join(outputDir, 'space-import-tree.notes.md'))).toBe(true);
  });

  it('builds utility prepare for connector setup and team access normalization', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-utility-prepare-normalize-'));
    const inputPath = join(tmpRoot, 'source.csv');
    const outputDir = join(tmpRoot, 'out');
    writeFileSync(inputPath, 'raw', 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'prepare',
      '--input',
      inputPath,
      '--action',
      'organization.connectors.prepareSetup',
      '--output-dir',
      outputDir
    ]);

    let parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.actionKey).toBe('organization.connectors.prepareSetup');
    expect(parsed.executionSupport).toBe('prepare-only');
    expect(existsSync(join(outputDir, 'organization-connectors-preparesetup.csv'))).toBe(true);
    expect(existsSync(join(outputDir, 'organization-connectors-preparesetup.rejected.csv'))).toBe(true);

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'prepare',
      '--input',
      inputPath,
      '--action',
      'organization.teamAccess.users',
      '--output-dir',
      outputDir
    ]);

    parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.actionKey).toBe('organization.teamAccess.users');
    expect(parsed.executionSupport).toBe('prepare-only');
    expect(existsSync(join(outputDir, 'organization-teamaccess-users.csv'))).toBe(true);
    expect(existsSync(join(outputDir, 'organization-teamaccess-users.rejected.csv'))).toBe(true);
  });

  it('lists utility actions', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync(['node', 'xyte-cli', 'util', 'list-actions', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'device.move')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.connectors.prepareSetup')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.teamAccess.groups')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.teamAccess.users')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.teamAccess.memberships')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.devices.claimDevice')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'edge.params.update')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.notes.createDeviceNote')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'organization.notes.deleteDeviceNote')).toBe(true);
    expect(parsed.some((item: any) => item.actionKey === 'space.import-tree')).toBe(true);
    expect(parsed[0].mode).toBe('friendly');

    const createDeviceNote = parsed.find((item: any) => item.actionKey === 'organization.notes.createDeviceNote');
    expect(createDeviceNote.mode).toBe('generic');
    expect(createDeviceNote.executionSupport).toBe('call-loop-only');
    expect(createDeviceNote.method).toBe('POST');
    expect(createDeviceNote.pathTemplate).toBe('/core/v1/organization/devices/:device_id/notes');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'list-actions',
      '--format',
      'json',
      '--mode',
      'friendly',
      '--execution-support',
      'edge.claim-batch'
    ]);
    const filtered = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(filtered.map((item: any) => item.actionKey)).toEqual(['organization.edge.startClaim']);

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'list-actions',
      '--format',
      'json',
      '--mode',
      'friendly',
      '--execution-support',
      'edge.params-update-batch'
    ]);
    const paramsFiltered = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(paramsFiltered.map((item: any) => item.actionKey)).toEqual(['edge.params.update']);

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', 'util', 'list-actions', '--format', 'text', '--mode', 'friendly']);
    const text = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(text).toContain('organization.edge.startClaim |');
    expect(text).toContain('execution=edge.claim-batch');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'list-actions',
      '--format',
      'json',
      '--mode',
      'friendly',
      '--execution-support',
      'prepare-only'
    ]);
    const prepareOnly = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(prepareOnly.map((item: any) => item.actionKey)).toEqual([
      'organization.connectors.prepareSetup',
      'organization.teamAccess.groups',
      'organization.teamAccess.memberships',
      'organization.teamAccess.users'
    ]);
  });

  it('fails utility prepare when action is missing', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-utility-prepare-missing-'));
    const inputPath = join(tmpRoot, 'source.csv');
    writeFileSync(inputPath, 'raw', 'utf8');

    await expect(program.parseAsync(['node', 'xyte-cli', 'util', 'prepare', '--input', inputPath])).rejects.toThrow();
  });

  it('runs space import-tree in dry-run mode', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-space-import-dry-'));
    const inputPath = join(tmpRoot, 'space-import.csv');
    writeFileSync(inputPath, 'path,space_type\nHQ/Floor 1/Room 1,office\n', 'utf8');

    await program.parseAsync(['node', 'xyte-cli', 'util', 'import-tree', '--tenant', 'acme', '--input', inputPath]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.utility.batch.v1');
    expect(parsed.command).toBe('space.import-tree');
    expect(parsed.mode).toBe('dry-run');
  });

  it('runs util match and writes csv plus summary sidecar', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-match-'));
    const sourcePath = join(tmpRoot, 'devices.json');
    const targetPath = join(tmpRoot, 'target-spaces.json');
    const outputPath = join(tmpRoot, 'device-moves.csv');
    writeFileSync(sourcePath, '[{"id":"dev-1","name":"South Wing Display"}]', 'utf8');
    writeFileSync(targetPath, '[{"id":"99592","name":"South Wing"}]', 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'match',
      '--source',
      sourcePath,
      '--target',
      targetPath,
      '--source-field',
      'name',
      '--target-field',
      'name',
      '--out',
      outputPath
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.schemaVersion).toBe('xyte.device.match.v1');
    expect(existsSync(outputPath)).toBe(true);
    expect(existsSync(`${outputPath}.summary.json`)).toBe(true);
  });

  it('runs util move-devices in dry-run mode against the move endpoint contract', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-move-devices-'));
    const inputPath = join(tmpRoot, 'device-moves.csv');
    const reportPath = join(tmpRoot, 'move-report.ndjson');
    writeFileSync(inputPath, 'device_id,target_space_id\ndev-1,99592\n', 'utf8');

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/organization/devices/dev-1')) {
        return new Response(JSON.stringify({ id: 'dev-1', name: 'Room 1', space_id: 55123 }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/organization/spaces?') && url.includes('id=99592')) {
        return new Response(JSON.stringify({ items: [{ id: 99592, name: 'Room 1' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'move-devices',
      '--tenant',
      'acme',
      '--input',
      inputPath,
      '--report',
      reportPath
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.command).toBe('device.move');
    expect(parsed.mode).toBe('dry-run');
    expect(existsSync(reportPath)).toBe(true);
    expect(parsed.totals.planned).toBe(1);
    expect(parsed.totals.succeeded).toBe(0);
    expect(parsed.totals.skipped).toBe(0);
  });

  it('runs util move-devices --apply against the move endpoint contract', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-move-devices-apply-'));
    const inputPath = join(tmpRoot, 'device-moves.csv');
    writeFileSync(inputPath, 'device_id,target_space_id\ndev-1,99592\n', 'utf8');

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/organization/devices/dev-1/move')) {
        expect(init?.method).toBe('POST');
        expect(init?.body).toBe(JSON.stringify({ space_id: 99592 }));
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/organization/devices/dev-1')) {
        return new Response(JSON.stringify({ id: 'dev-1', name: 'Room 1', space_id: 55123 }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/organization/spaces?') && url.includes('id=99592')) {
        return new Response(JSON.stringify({ items: [{ id: 99592, name: 'Room 1' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'util',
      'move-devices',
      '--tenant',
      'acme',
      '--input',
      inputPath,
      '--apply'
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.mode).toBe('apply');
    expect(parsed.totals.succeeded).toBe(1);
  });

  it('defaults ops report generate to markdown for migration summaries', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-cli-report-generate-'));
    const inputPath = join(tmpRoot, 'device-moves.summary.json');
    const outPath = join(tmpRoot, 'device-migration.md');

    writeFileSync(
      inputPath,
      JSON.stringify({
        schemaVersion: 'xyte.device.match.v1',
        generatedAtUtc: '2026-04-06T00:00:00.000Z',
        tenantId: 'acme',
        sourcePath: '/tmp/source.json',
        targetPath: '/tmp/target.json',
        sourceField: 'name',
        targetField: 'name',
        outputPath: '/tmp/device-moves.csv',
        summaryPath: '/tmp/device-moves.csv.summary.json',
        totals: {
          rows: 1,
          exact: 1,
          fuzzy: 0,
          unmatched: 0
        },
        matches: [
          {
            deviceId: 'dev-1',
            deviceName: 'South Wing',
            targetSpaceId: '99592',
            targetSpaceName: 'South Wing',
            confidence: 1,
            status: 'exact'
          }
        ]
      }),
      'utf8'
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'report',
      'generate',
      '--tenant',
      'acme',
      '--input',
      inputPath,
      '--out',
      outPath
    ]);

    expect(readFileSync(outPath, 'utf8')).toContain('# Device Migration Matching Report');
  });

  it('does not expose device bulk-rename command', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(program.parseAsync(['node', 'xyte-cli', 'device', 'bulk-rename'])).rejects.toThrow(
      /unknown command|process\.exit unexpectedly called with "1"|too many arguments/
    );
  });

  it('does not expose mcp serve command', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(program.parseAsync(['node', 'xyte-cli', 'mcp', 'serve'])).rejects.toThrow(
      /unknown command|process\.exit unexpectedly called with "1"|too many arguments/
    );
  });

  it('prints root launcher JSON when bare xyte-cli is not configured in non-interactive mode', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr: { write: vi.fn() } });

    await program.parseAsync(['node', 'xyte-cli']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.root.launcher.v1');
    expect(parsed.configured).toBe(false);
    expect(parsed.sections.map((section: any) => section.title)).toEqual([
      'Setup',
      'Everyday Ops',
      'Raw API',
      'Config & Credentials',
      'Console / Headless',
      'Examples'
    ]);
    expect(parsed.sections[0].commands[0]).toBe('xyte-cli setup run --tenant default');
  });

  it('prints launcher text on TTY when bare xyte-cli is not configured', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn(), isTTY: true };
    const runTui = vi.fn().mockResolvedValue(undefined);

    const program = createCli({
      profileStore,
      secretStore,
      runTui,
      stdout,
      stderr: { write: vi.fn() },
      stdoutIsTTY: true
    });

    await program.parseAsync(['node', 'xyte-cli']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('xyte-cli');
    expect(output).toContain('Readiness: needs_setup');
    expect(output).toContain('Setup');
    expect(output).toContain('xyte-cli ops console --screen setup');
    expect(runTui).not.toHaveBeenCalled();
  });

  it('prints launcher text on TTY when bare xyte-cli is already configured', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme', name: 'Acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:test'
    });
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'org-key');
    await profileStore.setActiveKeySlot('acme', 'xyte-org', slot.slotId);
    const runTui = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );
    const stdout = { write: vi.fn(), isTTY: true };

    const program = createCli({
      profileStore,
      secretStore,
      runTui,
      stdout,
      stderr: { write: vi.fn() },
      stdoutIsTTY: true
    });

    await program.parseAsync(['node', 'xyte-cli']);
    expect(runTui).not.toHaveBeenCalled();
    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('Readiness: ready');
    expect(output).toContain('Everyday Ops');
    expect(output).toContain('xyte-cli ops watch incidents --tenant acme --once --output json --strict-json');
    expect(output).toContain('xyte-cli ops console --screen dashboard');
  });

  it('allows destructive calls without legacy confirm flags', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.commands.cancelCommand',
      '--tenant',
      'acme',
      '--path-json',
      '{"device_id":"dev-1","command_id":"cmd-1"}'
    ]);

    expect(fetchMock).toHaveBeenCalled();
  });

  it('allows close incident call without legacy confirm flags', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.incidents.closeIncident',
      '--tenant',
      'acme',
      '--path-json',
      '{"incident_id":"inc-1"}'
    ]);

    expect(fetchMock).toHaveBeenCalled();
  });

  it('passes headless tui options through cli command', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const runTui = vi.fn().mockResolvedValue(undefined);

    const program = createCli({
      profileStore,
      secretStore,
      runTui,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'console',
      '--headless',
      '--screen',
      'spaces',
      '--output',
      'json',
      '--once',
      '--tenant',
      'acme',
      '--no-motion',
      '--debug',
      '--debug-log',
      '/tmp/xyte-debug-test.log'
    ]);

    expect(runTui).toHaveBeenCalledTimes(1);
    const args = runTui.mock.calls[0][0];
    expect(args.headless).toBe(true);
    expect(args.initialScreen).toBe('spaces');
    expect(args.format).toBe('json');
    expect(args.follow).toBe(false);
    expect(args.motionEnabled).toBe(false);
    expect(args.tenantId).toBe('acme');
    expect(args.debug).toBe(true);
    expect(args.debugLogPath).toBe('/tmp/xyte-debug-test.log');
  });

  it('rejects non-json format in headless mode', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const runTui = vi.fn().mockResolvedValue(undefined);
    const program = createCli({
      profileStore,
      secretStore,
      runTui,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'ops', 'console', '--headless', '--output', 'text'])
    ).rejects.toThrow('Headless mode is JSON-only');
    expect(runTui).not.toHaveBeenCalled();
  });

  it('does not force motion setting when --no-motion is omitted', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const runTui = vi.fn().mockResolvedValue(undefined);

    const program = createCli({
      profileStore,
      secretStore,
      runTui,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'console',
      '--headless',
      '--screen',
      'dashboard',
      '--output',
      'json',
      '--once'
    ]);

    expect(runTui).toHaveBeenCalledTimes(1);
    const args = runTui.mock.calls[0][0];
    expect(args.headless).toBe(true);
    expect(args.motionEnabled).toBe(true);
  });

  it('prints setup status in json format', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr });
    await program.parseAsync(['node', 'xyte-cli', 'setup', 'status', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.state).toBe('needs_setup');
  });

  it('prints setup status scalar fields directly', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr });
    await program.parseAsync(['node', 'xyte-cli', 'setup', 'status', '--tenant', 'acme', '--field', 'tenantId']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toBe('acme\n');
  });

  it('manages user and workspace settings through config commands', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const cwd = mkdtempSync(join(tmpdir(), 'xyte-cli-config-workspace-'));
    const configDir = mkdtempSync(join(tmpdir(), 'xyte-cli-config-user-'));
    const env = { ...process.env, XYTE_CLI_CONFIG_DIR: configDir };
    const program = createCli({ profileStore, secretStore, stdout, stderr, cwd, env });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'set',
      'output.mode',
      'text',
      '--scope',
      'user',
      '--output',
      'json'
    ]);

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'set',
      'console.screen',
      'spaces',
      '--scope',
      'workspace',
      '--output',
      'json'
    ]);

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', 'config', 'show', '--scope', 'resolved', '--output', 'json']);
    let output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    let parsed = JSON.parse(output);
    expect(parsed.values.output.mode).toBe('text');
    expect(parsed.values.console.screen).toBe('spaces');
    expect(parsed.sources['output.mode']).toBe('user');
    expect(parsed.sources['console.screen']).toBe('workspace');

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', 'config', 'path', '--output', 'json']);
    output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    parsed = JSON.parse(output);
    expect(parsed.configDir).toBe(configDir);
    expect(parsed.user).toBe(join(configDir, 'settings.json'));
    expect(parsed.workspace).toBe(join(cwd, '.xyte', 'config.json'));
    expect(parsed.profile).toBe(join(configDir, 'profile.json'));
    expect(parsed.legacySecretStore).toBe(join(configDir, 'secrets.v1.json'));
    if (process.platform === 'darwin') {
      expect(parsed.secretStoreBackend).toBe('keychain');
      expect(parsed.secretStore).toBe('xyte-cli');
    } else if (process.platform === 'win32') {
      expect(['dpapi', 'file']).toContain(parsed.secretStoreBackend);
      expect(parsed.secretStore).toBe(
        parsed.secretStoreBackend === 'dpapi'
          ? join(configDir, 'secrets.dpapi.v1.json')
          : join(configDir, 'secrets.v1.json')
      );
    } else {
      expect(['secret-service', 'file']).toContain(parsed.secretStoreBackend);
      expect(parsed.secretStore).toBe(
        parsed.secretStoreBackend === 'secret-service' ? 'xyte-cli' : join(configDir, 'secrets.v1.json')
      );
    }

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'unset',
      'console.screen',
      '--scope',
      'workspace',
      '--output',
      'json'
    ]);

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', 'config', 'show', '--scope', 'resolved', '--output', 'json']);
    output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    parsed = JSON.parse(output);
    expect(parsed.values.console.screen).toBe('dashboard');
    expect(parsed.sources['console.screen']).toBe('default');
  }, 20_000);

  it('lets env defaults win over config until explicit flags override them', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'user-tenant' });
    await profileStore.upsertTenant({ id: 'workspace-tenant' });
    await profileStore.upsertTenant({ id: 'env-tenant' });
    await profileStore.upsertTenant({ id: 'cli-tenant' });
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const cwd = mkdtempSync(join(tmpdir(), 'xyte-cli-config-precedence-workspace-'));
    const configDir = mkdtempSync(join(tmpdir(), 'xyte-cli-config-precedence-user-'));
    const env = {
      ...process.env,
      XYTE_CLI_CONFIG_DIR: configDir,
      XYTE_CLI_DEFAULT_TENANT: 'env-tenant'
    };
    const program = createCli({ profileStore, secretStore, stdout, stderr, cwd, env });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'set',
      'defaults.tenant',
      'user-tenant',
      '--scope',
      'user',
      '--output',
      'json'
    ]);
    stdout.write.mockClear();

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'set',
      'defaults.tenant',
      'workspace-tenant',
      '--scope',
      'workspace',
      '--output',
      'json'
    ]);
    stdout.write.mockClear();

    await program.parseAsync(['node', 'xyte-cli', 'status', '--mode', 'fast', '--output', 'json']);
    let output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    let parsed = JSON.parse(output);
    expect(parsed.readiness.tenantId).toBe('env-tenant');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'status',
      '--mode',
      'fast',
      '--tenant',
      'cli-tenant',
      '--output',
      'json'
    ]);
    output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    parsed = JSON.parse(output);
    expect(parsed.readiness.tenantId).toBe('cli-tenant');
  });

  it('stores setup secrets in the selected file backend without changing the setup flow', async () => {
    const profileStore = new MemoryProfileStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const cwd = mkdtempSync(join(tmpdir(), 'xyte-cli-setup-file-backend-workspace-'));
    const configDir = mkdtempSync(join(tmpdir(), 'xyte-cli-setup-file-backend-user-'));
    const env = {
      ...process.env,
      XYTE_CLI_CONFIG_DIR: configDir,
      XYTE_CLI_SECRET_STORE_BACKEND: 'file'
    };
    const program = createCli({ profileStore, stdout, stderr, cwd, env });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--key',
      'org-key',
      '--connectivity',
      'never',
      '--output',
      'json'
    ]);

    const secretPath = join(configDir, 'secrets.v1.json');
    expect(existsSync(secretPath)).toBe(true);
    const raw = JSON.parse(readFileSync(secretPath, 'utf8')) as { records: Record<string, string> };
    expect(raw.records['acme:xyte-org:primary']).toBe('org-key');
  });

  it('uses the selected file backend for config key add, update, list, and test', async () => {
    const profileStore = new MemoryProfileStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const cwd = mkdtempSync(join(tmpdir(), 'xyte-cli-config-file-backend-workspace-'));
    const configDir = mkdtempSync(join(tmpdir(), 'xyte-cli-config-file-backend-user-'));
    const env = {
      ...process.env,
      XYTE_CLI_CONFIG_DIR: configDir,
      XYTE_CLI_SECRET_STORE_BACKEND: 'file'
    };
    const program = createCli({ profileStore, stdout, stderr, cwd, env });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'add',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--name',
      'primary',
      '--key',
      'org-key'
    ]);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'update',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--slot',
      'primary',
      '--key',
      'org-key-updated'
    ]);

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'list',
      '--tenant',
      'acme',
      '--format',
      'json',
      '--output',
      'json'
    ]);
    let output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    let parsed = JSON.parse(output);
    expect(parsed.slots[0].hasSecret).toBe(true);
    const raw = JSON.parse(readFileSync(join(configDir, 'secrets.v1.json'), 'utf8')) as {
      records: Record<string, string>;
    };
    expect(raw.records['acme:xyte-org:primary']).toBe('org-key-updated');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'test',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--slot',
      'primary'
    ]);
    output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    parsed = JSON.parse(output);
    expect(parsed.probe.ok).toBe(true);
    expect(parsed.probe.strategy).toBe('organization.getOrganizationInfo');
  });

  it('requires confirmation for tenant removal and clears known key-slot secrets', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:test'
    });
    const secretStore = new MemorySecretStore();
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await expect(program.parseAsync(['node', 'xyte-cli', 'config', 'tenant', 'remove', 'acme'])).rejects.toThrow(
      'Tenant removal is destructive'
    );
    expect(await profileStore.getTenant('acme')).toBeDefined();
    expect(await secretStore.getSlotSecret('acme', 'xyte-org', slot.slotId)).toBe('org-key');

    await program.parseAsync(['node', 'xyte-cli', 'config', 'tenant', 'remove', 'acme', '--confirm']);
    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed).toMatchObject({
      tenantId: 'acme',
      removedTenant: true,
      removedKeySlots: 1,
      clearedSecrets: 1
    });
    expect(await profileStore.getTenant('acme')).toBeUndefined();
    expect(await secretStore.getSlotSecret('acme', 'xyte-org', slot.slotId)).toBeUndefined();
  });

  it('prints status contract in fast mode', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync(['node', 'xyte-cli', 'status', '--mode', 'fast', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.status.v1');
    expect(parsed.mode).toBe('fast');
    expect(parsed.checkConnectivity).toBe(false);
    expect(parsed.readiness.connectionState).toBe('not_checked');
  });

  it('prints status contract in full mode with connectivity check', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:test'
    });
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'org-key');
    await profileStore.setActiveKeySlot('acme', 'xyte-org', slot.slotId);
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync(['node', 'xyte-cli', 'status', '--mode', 'full', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.status.v1');
    expect(parsed.mode).toBe('full');
    expect(parsed.checkConnectivity).toBe(true);
    expect(parsed.readiness.connectionState).toBe('connected');
  });

  it('supports named auth key lifecycle basics', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({ profileStore, secretStore, stdout, stderr });
    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'add',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--name',
      'primary',
      '--key',
      'org-key'
    ]);

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'list',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--format',
      'json'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.slots.length).toBe(1);
    expect(parsed.slots[0].hasSecret).toBe(true);
  });

  it('probes provider for config key add when --provider is omitted', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'add',
      '--tenant',
      'acme',
      '--name',
      'primary',
      '--key',
      'partner-key'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.provider).toBe('xyte-partner');
    expect(parsed.slot.provider).toBe('xyte-partner');
    expect((await profileStore.getTenant('acme'))?.apiProvider).toBe('xyte-partner');
  });

  it('updates tenant provider when config key use selects another provider', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme', apiProvider: 'xyte-org' });
    const secretStore = new MemorySecretStore();
    await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'use',
      '--tenant',
      'acme',
      '--provider',
      'xyte-partner',
      '--slot',
      'partner-primary'
    ]);

    expect((await profileStore.getTenant('acme'))?.apiProvider).toBe('xyte-partner');
  });

  it('adds key slots from stdin without exposing the key on argv', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      readStdinValue: vi.fn().mockResolvedValue('org-key')
    });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'add',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--name',
      'primary',
      '--key-stdin'
    ]);

    const [slot] = await profileStore.listKeySlots('acme', 'xyte-org');
    const stored = await secretStore.getSlotSecret('acme', 'xyte-org', slot!.slotId);
    expect(stored).toBe('org-key');
  });

  it('adds key slots from a file', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const keyDir = mkdtempSync(join(tmpdir(), 'xyte-cli-key-add-file-'));
    const keyPath = join(keyDir, 'org.key');
    writeFileSync(keyPath, 'org-key\n');

    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'add',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--name',
      'primary',
      '--key-file',
      keyPath
    ]);

    const [slot] = await profileStore.listKeySlots('acme', 'xyte-org');
    const stored = await secretStore.getSlotSecret('acme', 'xyte-org', slot!.slotId);
    expect(stored).toBe('org-key');
  });

  it('updates key slots from stdin without exposing the key on argv', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    const secretStore = new MemorySecretStore();
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:old'
    });
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'old-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };

    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      readStdinValue: vi.fn().mockResolvedValue('new-key')
    });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'update',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--slot',
      slot.slotId,
      '--key-stdin'
    ]);

    const stored = await secretStore.getSlotSecret('acme', 'xyte-org', slot.slotId);
    expect(stored).toBe('new-key');
  });

  it('updates key slots from a file', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    const secretStore = new MemorySecretStore();
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:old'
    });
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'old-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const keyDir = mkdtempSync(join(tmpdir(), 'xyte-cli-key-update-file-'));
    const keyPath = join(keyDir, 'org.key');
    writeFileSync(keyPath, 'new-key\n');

    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'update',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--slot',
      slot.slotId,
      '--key-file',
      keyPath
    ]);

    const stored = await secretStore.getSlotSecret('acme', 'xyte-org', slot.slotId);
    expect(stored).toBe('new-key');
  });

  it('prefers stdin over XYTE_CLI_KEY during key update', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    const secretStore = new MemorySecretStore();
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:old'
    });
    const program = createCli({
      profileStore,
      secretStore,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() },
      env: {
        ...process.env,
        XYTE_CLI_KEY: 'env-key'
      },
      readStdinValue: vi.fn().mockResolvedValue('stdin-key')
    });

    await program.parseAsync([
      'node',
      'xyte-cli',
      'config',
      'key',
      'update',
      '--tenant',
      'acme',
      '--provider',
      'xyte-org',
      '--slot',
      slot.slotId,
      '--key-stdin'
    ]);

    const stored = await secretStore.getSlotSecret('acme', 'xyte-org', slot.slotId);
    expect(stored).toBe('stdin-key');
  });

  it('rejects unsupported auth provider', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'config',
        'key',
        'add',
        '--tenant',
        'acme',
        '--provider',
        'xyte-device',
        '--name',
        'legacy',
        '--key',
        'legacy-key'
      ])
    ).rejects.toThrow('Invalid provider: xyte-device');
  });

  it('reports install diagnostics', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync(['node', 'xyte-cli', 'doctor', 'install', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(['ok', 'missing', 'mismatch']).toContain(parsed.status);
    expect(String(parsed.expectedPath).replaceAll('\\', '/')).toContain('dist/bin/xyte-cli.js');
  });

  it('reports environment diagnostics as json via the injected builder', async () => {
    const stdout = { write: vi.fn() };
    const environmentDoctor = vi.fn(async () => makeEnvironmentDoctorReport());
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      environmentDoctor
    });

    await program.parseAsync(['node', 'xyte-cli', 'doctor', 'environment']);

    expect(environmentDoctor).toHaveBeenCalledWith(
      expect.objectContaining({ checkNetwork: false, currentCommandPath: 'xyte-cli' })
    );
    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.schemaVersion).toBe('xyte.doctor.environment.v1');
    expect(parsed.recommendations.mode).toBe('existing');
  });

  it('renders environment diagnostics as text with --format text', async () => {
    const stdout = { write: vi.fn() };
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      environmentDoctor: async () => makeEnvironmentDoctorReport()
    });

    await program.parseAsync(['node', 'xyte-cli', 'doctor', 'environment', '--format', 'text']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('Status: ok');
    expect(output).toContain('Mode: existing');
    expect(output).toContain('Next command: xyte-cli doctor environment --format json');
  });

  it('passes --check-network through to the environment doctor', async () => {
    const environmentDoctor = vi.fn(async () => makeEnvironmentDoctorReport());
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() },
      environmentDoctor
    });

    await program.parseAsync(['node', 'xyte-cli', 'doctor', 'environment', '--check-network']);

    expect(environmentDoctor).toHaveBeenCalledWith(expect.objectContaining({ checkNetwork: true }));
  });

  it('emits call envelope when output-mode is envelope', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ result: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.devices.getDevices',
      '--tenant',
      'acme',
      '--output-mode',
      'envelope'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.call.envelope.v1');
    expect(parsed.endpointKey).toBe('organization.devices.getDevices');
    expect(parsed.response.status).toBe(200);
  });

  it('serializes getDevices filters as scalar query params with comma lists', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], next_page: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.devices.getDevices',
      '--tenant',
      'acme',
      '--query-json',
      '{"name":"lobby","status":"online,error","effective_status":"warning","connection_method":"c2c","connector_id":"5b1f0c2e-7a4d-4c1e-9f3a-2d6b8e1c0a11","host_address":"10.0.0.5","page":1,"per_page":100}'
    ]);

    const [requestUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(String(requestUrl));
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(url.pathname).toBe('/core/v1/organization/devices');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      name: 'lobby',
      status: 'online,error',
      effective_status: 'warning',
      connection_method: 'c2c',
      connector_id: '5b1f0c2e-7a4d-4c1e-9f3a-2d6b8e1c0a11',
      host_address: '10.0.0.5',
      page: '1',
      per_page: '100'
    });
  });

  it('sends the getSpaces room_status filter as a query param', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.spaces.getSpaces',
      '--tenant',
      'acme',
      '--query-json',
      '{"room_status":"error","space_type":"room","maintenance_scheduled_active":true,"has_maintenance_schedules":false}'
    ]);

    const [requestUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(String(requestUrl));
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(url.pathname).toBe('/core/v1/organization/spaces');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      room_status: 'error',
      space_type: 'room',
      maintenance_scheduled_active: 'true',
      has_maintenance_schedules: 'false'
    });
  });

  it('calls getSpace on the single-space route with an encoded space_id', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 42 }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'api',
      'call',
      'organization.spaces.getSpace',
      '--tenant',
      'acme',
      '--path-json',
      '{"space_id":"a/b"}'
    ]);

    const [requestUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(String(requestUrl));
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(url.pathname).toBe('/core/v1/organization/spaces/a%2Fb');
    expect(url.search).toBe('');
  });

  it('rejects getSpace without space_id before any request', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'api', 'call', 'organization.spaces.getSpace', '--tenant', 'acme'])
    ).rejects.toThrow('Missing required path parameter: space_id');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid output-mode values for api call', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'api',
        'call',
        'organization.devices.getDevices',
        '--tenant',
        'acme',
        '--output-mode',
        'ENVELOPE'
      ])
    ).rejects.toThrow('Invalid --output-mode: ENVELOPE');
  });

  it('emits one snapshot frame for watch --once', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync(['node', 'xyte-cli', 'ops', 'watch', 'incidents', '--tenant', 'acme', '--once']);

    const lines = stdout.write.mock.calls.map((call) => String(call[0]).trim()).filter(Boolean);
    expect(lines).toHaveLength(1);
    const frame = JSON.parse(lines[0]);
    expect(frame.schemaVersion).toBe('xyte.watch.frame.v1');
    expect(frame.eventType).toBe('snapshot');
    expect(frame.summary.total).toBe(1);
    expect(Array.isArray(frame.items)).toBe(true);
    expect(frame.items[0].id).toBe('inc-1');
  });

  it('tees watch output to --out as ndjson', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outPath = join(mkdtempSync(join(tmpdir(), 'xyte-watch-out-')), 'artifacts', 'incidents.ndjson');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'watch',
      'incidents',
      '--tenant',
      'acme',
      '--once',
      '--out',
      outPath
    ]);

    const stdoutOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(readFileSync(outPath, 'utf8')).toBe(stdoutOutput);
    const frame = JSON.parse(stdoutOutput.trim());
    expect(frame.schemaVersion).toBe('xyte.watch.frame.v1');
  });

  it('renders watch frames as text on tty by default', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr, stdoutIsTTY: true });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'inc-1',
                status: 'active',
                priority: 'high',
                title: 'Device offline',
                device_name: 'Device One',
                space_tree_path_name: 'Overview/Lab'
              }
            ]
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        )
      )
    );

    await program.parseAsync(['node', 'xyte-cli', 'ops', 'watch', 'incidents', '--tenant', 'acme', '--once']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('[snapshot] poll 1 | 1 active incidents');
    expect(output).toContain('[HIGH] Device offline | Device One | Overview/Lab');
  });

  it('emits snapshot then heartbeat for unchanged watch polls', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr, watchDelayFn: () => Promise.resolve() });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'watch',
      'incidents',
      '--tenant',
      'acme',
      '--interval-ms',
      '1000',
      '--max-polls',
      '2'
    ]);

    const frames = stdout.write.mock.calls.map((call) => JSON.parse(String(call[0])));
    expect(frames).toHaveLength(2);
    expect(frames[0].eventType).toBe('snapshot');
    expect(frames[1].eventType).toBe('heartbeat');
    expect(frames[1].summary.changed).toBe(false);
  });

  it('emits snapshot then delta for changed watch polls', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr, watchDelayFn: () => Promise.resolve() });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              { id: 'inc-1', status: 'resolved' },
              { id: 'inc-2', status: 'active' }
            ]
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    vi.useFakeTimers();
    try {
      const runPromise = program.parseAsync([
        'node',
        'xyte-cli',
        'ops',
        'watch',
        'incidents',
        '--tenant',
        'acme',
        '--interval-ms',
        '1000',
        '--max-polls',
        '2'
      ]);
      await vi.advanceTimersByTimeAsync(2000);
      await runPromise;
    } finally {
      vi.useRealTimers();
    }

    const frames = stdout.write.mock.calls.map((call) => JSON.parse(String(call[0])));
    expect(frames).toHaveLength(2);
    expect(frames[0].eventType).toBe('snapshot');
    expect(frames[1].eventType).toBe('delta');
    expect(frames[1].summary.added).toBe(1);
    expect(frames[1].summary.updated).toBe(1);
    expect(frames[1].delta.added[0].id).toBe('inc-2');
    expect(frames[1].delta.updated[0].id).toBe('inc-1');
  });

  it('emits error frame and preserves baseline on transient watch poll failures', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      watchDelayFn: () => Promise.resolve(),
      env: { XYTE_CLI_HTTP_RETRY_BACKOFF_MS: '1' }
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'upstream unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'upstream unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'upstream unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'inc-1', status: 'active' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'watch',
      'incidents',
      '--tenant',
      'acme',
      '--interval-ms',
      '1000',
      '--max-polls',
      '3'
    ]);

    const frames = stdout.write.mock.calls.map((call) => JSON.parse(String(call[0])));
    expect(frames).toHaveLength(3);
    expect(frames[0].eventType).toBe('snapshot');
    expect(frames[1].eventType).toBe('error');
    expect(frames[2].eventType).toBe('heartbeat');
    expect(frames[2].summary.total).toBe(1);
    expect(frames[2].summary.changed).toBe(false);
  });

  it('rejects invalid watch profile', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'ops', 'watch', 'incidents', '--profile', 'devices', '--once'])
    ).rejects.toThrow('Invalid watch profile');
  });

  it('rejects watch interval below 1000ms', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'ops', 'watch', 'incidents', '--interval-ms', '100', '--once'])
    ).rejects.toThrow('Minimum is 1000ms');
  });

  it('rejects watch max-polls above hard cap', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'ops', 'watch', 'incidents', '--max-polls', '3601', '--once'])
    ).rejects.toThrow('Maximum is 3600');
  });

  it('runs inspect fleet with deterministic json output', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/devices')) {
          return new Response(JSON.stringify({ items: [{ id: 'd1', status: 'offline' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/spaces')) {
          return new Response(JSON.stringify({ items: [{ id: 's1', name: 'Room A', space_type: 'room' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/incidents')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'i1', status: 'active', created_at: new Date().toISOString() }] }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' }
            }
          );
        }
        if (url.includes('/tickets')) {
          return new Response(
            JSON.stringify({ items: [{ id: 't1', status: 'open', created_at: new Date().toISOString() }] }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' }
            }
          );
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      })
    );

    await program.parseAsync(['node', 'xyte-cli', 'ops', 'inspect', 'fleet', '--tenant', 'acme', '--render', 'json']);
    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.inspect.fleet.v1');
    expect(parsed.tenantId).toBe('acme');
  });

  it('tees inspect fleet output to --out', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outPath = join(mkdtempSync(join(tmpdir(), 'xyte-fleet-out-')), 'artifacts', 'fleet.json');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/devices')) {
          return new Response(JSON.stringify({ items: [{ id: 'd1', status: 'offline' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/spaces')) {
          return new Response(JSON.stringify({ items: [{ id: 's1', name: 'Room A', space_type: 'room' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/incidents')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'i1', status: 'active', created_at: new Date().toISOString() }] }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' }
            }
          );
        }
        if (url.includes('/tickets')) {
          return new Response(
            JSON.stringify({ items: [{ id: 't1', status: 'open', created_at: new Date().toISOString() }] }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' }
            }
          );
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      })
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'inspect',
      'fleet',
      '--tenant',
      'acme',
      '--render',
      'json',
      '--out',
      outPath
    ]);

    const stdoutOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(readFileSync(outPath, 'utf8')).toBe(stdoutOutput);
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.schemaVersion).toBe('xyte.inspect.fleet.v1');
  });

  it('runs inspect fleet in partner-only auto scope without organization calls', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd1', status: 'offline' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'pt1', status: 'open', created_at: new Date().toISOString() }] }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'inspect',
      'fleet',
      '--tenant',
      'acme',
      '--provider-scope',
      'auto',
      '--render',
      'json'
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.schemaVersion).toBe('xyte.inspect.fleet.v1');
    expect(parsed.totals.devices).toBe(1);
    expect(parsed.totals.spaces).toBe(0);
    expect(parsed.totals.incidents).toBe(0);
    expect(parsed.totals.tickets).toBe(1);
    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls.every((url) => url.includes('/partner/'))).toBe(true);
    expect(calledUrls.some((url) => url.includes('/organization/'))).toBe(false);
    expect(calledUrls.some((url) => url.includes('/partner/devices/histories'))).toBe(false);
  });

  it('runs inspect deep-dive in partner-only auto scope without organization calls', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-partner', 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/partner/devices/') && url.includes('/commands')) {
        return new Response(JSON.stringify({ commands: [{ id: 'c1', status: 'sent' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/') && url.includes('/telemetries')) {
        return new Response(JSON.stringify({ telemetries: [{ id: 'tm1', timestamp: new Date().toISOString() }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/') && url.includes('/history')) {
        return new Response(JSON.stringify({ history: [{ id: 'h1', status: 'online' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/')) {
        return new Response(
          JSON.stringify({
            device: { id: 'pd1', model: 'Model-X', firmware_version: '1.0.0', last_seen_at: new Date().toISOString() }
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd1', status: 'offline', name: 'Partner Device' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(
          JSON.stringify({
            items: [{ id: 'pt1', status: 'open', title: 'Partner ticket', created_at: new Date().toISOString() }]
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'inspect',
      'deep-dive',
      '--tenant',
      'acme',
      '--provider-scope',
      'auto',
      '--window',
      '24',
      '--render',
      'json'
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.schemaVersion).toBe('xyte.inspect.deep-dive.v1');
    expect(parsed.tenantId).toBe('acme');
    expect(parsed.ticketPosture.openTickets).toBe(1);
    expect(parsed.churnWindow.incidents).toBe(0);
    expect(parsed.summary.some((line: string) => line.startsWith('Partner model distribution:'))).toBe(true);
    expect(parsed.summary.some((line: string) => line.startsWith('Partner telemetry coverage:'))).toBe(true);
    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls.every((url) => url.includes('/partner/'))).toBe(true);
    expect(calledUrls.some((url) => url.includes('/organization/'))).toBe(false);
    expect(calledUrls.some((url) => url.includes('/partner/devices/histories'))).toBe(false);
  });

  it('tees deep-dive markdown output to --out', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-partner', 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outPath = join(mkdtempSync(join(tmpdir(), 'xyte-deep-dive-out-')), 'reports', 'deep-dive.md');

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/partner/devices/') && url.includes('/commands')) {
        return new Response(JSON.stringify({ commands: [{ id: 'c1', status: 'sent' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/') && url.includes('/telemetries')) {
        return new Response(JSON.stringify({ telemetries: [{ id: 'tm1', timestamp: new Date().toISOString() }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/') && url.includes('/history')) {
        return new Response(JSON.stringify({ history: [{ id: 'h1', status: 'online' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/')) {
        return new Response(
          JSON.stringify({
            device: { id: 'pd1', model: 'Model-X', firmware_version: '1.0.0', last_seen_at: new Date().toISOString() }
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd1', status: 'offline', name: 'Partner Device' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(
          JSON.stringify({
            items: [{ id: 'pt1', status: 'open', title: 'Partner ticket', created_at: new Date().toISOString() }]
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'inspect',
      'deep-dive',
      '--tenant',
      'acme',
      '--provider-scope',
      'auto',
      '--window',
      '24',
      '--render',
      'markdown',
      '--out',
      outPath
    ]);

    const stdoutOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(readFileSync(outPath, 'utf8')).toBe(stdoutOutput);
    expect(stdoutOutput).toContain('# Xyte Fleet Deep Dive');
  });

  it('keeps partner deep-dive and PDF report generation unblocked when optional enrichment endpoints fail', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-partner', 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-partner-report-'));
    const inputPath = join(tmpRoot, 'deep-dive.json');
    const outPath = join(tmpRoot, 'partner-report.pdf');

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/partner/devices/') && url.includes('/commands')) {
        return new Response(JSON.stringify({ message: 'upstream error' }), {
          status: 503,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/') && url.includes('/telemetries')) {
        return new Response(JSON.stringify({ message: 'upstream error' }), {
          status: 503,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/') && url.includes('/history')) {
        return new Response(JSON.stringify({ history: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices/')) {
        return new Response(JSON.stringify({ device: { id: 'pd1', model: 'Model-X', firmware_version: '1.0.0' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd1', status: 'offline', name: 'Partner Device' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(
          JSON.stringify({
            items: [{ id: 'pt1', status: 'open', title: 'Partner ticket', created_at: new Date().toISOString() }]
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'inspect',
      'deep-dive',
      '--tenant',
      'acme',
      '--provider-scope',
      'auto',
      '--window',
      '24',
      '--render',
      'json'
    ]);

    const inspectOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const deepDive = JSON.parse(inspectOutput);
    expect(deepDive.schemaVersion).toBe('xyte.inspect.deep-dive.v1');
    writeFileSync(inputPath, JSON.stringify(deepDive, null, 2), 'utf8');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'report',
      'generate',
      '--tenant',
      'acme',
      '--input',
      inputPath,
      '--out',
      outPath,
      '--render',
      'pdf'
    ]);

    const report = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(report.schemaVersion).toBe('xyte.report.v1');
    expect(report.format).toBe('pdf');
    const pdf = readFileSync(outPath);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('fails inspect auto scope when both providers are configured', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const orgSlot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', orgSlot.slotId);
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-org', orgSlot.slotId, 'org-key');
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'ops', 'inspect', 'fleet', '--tenant', 'acme', '--render', 'json'])
    ).rejects.toThrow('both organization and partner credentials are configured');
  });

  it('fails inspect deep-dive auto scope when both providers are configured', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const orgSlot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', orgSlot.slotId);
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-org', orgSlot.slotId, 'org-key');
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'ops',
        'inspect',
        'deep-dive',
        '--tenant',
        'acme',
        '--window',
        '24',
        '--render',
        'json'
      ])
    ).rejects.toThrow('both organization and partner credentials are configured');
  });

  it('reports organization inspect scope as unavailable when only partner credentials exist', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'ops',
        'inspect',
        'fleet',
        '--tenant',
        'acme',
        '--provider-scope',
        'organization',
        '--render',
        'json'
      ])
    ).rejects.toThrow(
      'Inspect provider scope "organization" is unavailable for tenant acme. Configure an xyte-org key or run with --provider-scope partner (inspect) or --inspect-provider-scope partner (flow run).'
    );
  });

  it('reports partner inspect scope as unavailable when only organization credentials exist', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const orgSlot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', orgSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-org', orgSlot.slotId, 'org-key');
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'ops',
        'inspect',
        'fleet',
        '--tenant',
        'acme',
        '--provider-scope',
        'partner',
        '--render',
        'json'
      ])
    ).rejects.toThrow(
      'Inspect provider scope "partner" is unavailable for tenant acme. Configure an xyte-partner key or run with --provider-scope organization (inspect) or --inspect-provider-scope organization (flow run).'
    );
  });

  it('runs inspect with explicit provider scope when both providers are configured', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const orgSlot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', orgSlot.slotId);
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-org', orgSlot.slotId, 'org-key');
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd1', status: 'online' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'inspect',
      'fleet',
      '--tenant',
      'acme',
      '--provider-scope',
      'partner',
      '--render',
      'json'
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.schemaVersion).toBe('xyte.inspect.fleet.v1');
    expect(parsed.totals.devices).toBe(1);
    expect(parsed.totals.spaces).toBe(0);
    expect(parsed.totals.incidents).toBe(0);
  });

  it('rejects invalid inspect provider scope values', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'ops',
        'inspect',
        'fleet',
        '--tenant',
        'acme',
        '--provider-scope',
        'bogus',
        '--render',
        'json'
      ])
    ).rejects.toThrow('Invalid inspect provider scope');
  });

  it('generates markdown report from deep-dive input', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-report-test-'));
    const inputPath = join(tmpRoot, 'deep-dive.json');
    const outPath = join(tmpRoot, 'report.md');

    const deepDive = buildDeepDive({
      generatedAtUtc: new Date().toISOString(),
      tenantId: 'acme',
      devices: [{ id: 'd1', name: 'Device 1', status: 'offline', space: { full_path: 'Overview/A' } }],
      spaces: [{ id: 's1', name: 'Room A', space_type: 'room' }],
      incidents: [
        {
          id: 'i1',
          device_name: 'Device 1',
          status: 'active',
          space_tree_path_name: 'Overview/A',
          created_at: new Date().toISOString()
        }
      ],
      tickets: [{ id: 't1', title: 'Need help', status: 'open', created_at: new Date().toISOString(), device_id: 'd1' }]
    });
    writeFileSync(inputPath, JSON.stringify(deepDive, null, 2), 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'report',
      'generate',
      '--tenant',
      'acme',
      '--input',
      inputPath,
      '--out',
      outPath,
      '--render',
      'markdown'
    ]);

    const reportText = readFileSync(outPath, 'utf8');
    expect(reportText).toContain('# Xyte Fleet Deep Dive');
    expect(reportText).toContain('## Summary');
  });

  it('defaults report generation to branded pdf output', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tmpRoot = mkdtempSync(join(tmpdir(), 'xyte-report-pdf-test-'));
    const inputPath = join(tmpRoot, 'deep-dive.json');
    const outPath = join(tmpRoot, 'report.pdf');

    const deepDive = buildDeepDive({
      generatedAtUtc: new Date().toISOString(),
      tenantId: 'acme',
      devices: [{ id: 'd1', name: 'Device 1', status: 'offline', space: { full_path: 'Overview/A' } }],
      spaces: [{ id: 's1', name: 'Room A', space_type: 'room' }],
      incidents: [
        {
          id: 'i1',
          device_name: 'Device 1',
          status: 'active',
          space_tree_path_name: 'Overview/A',
          created_at: new Date().toISOString()
        }
      ],
      tickets: [{ id: 't1', title: 'Need help', status: 'open', created_at: new Date().toISOString(), device_id: 'd1' }]
    });
    writeFileSync(inputPath, JSON.stringify(deepDive, null, 2), 'utf8');

    await program.parseAsync([
      'node',
      'xyte-cli',
      'ops',
      'report',
      'generate',
      '--tenant',
      'acme',
      '--input',
      inputPath,
      '--out',
      outPath
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.format).toBe('pdf');
    expect(parsed.includeSensitive).toBe(false);

    const reportBytes = readFileSync(outPath);
    expect(reportBytes.subarray(0, 4).toString()).toBe('%PDF');
    expect(reportBytes.byteLength).toBeGreaterThan(500);
  });

  it('runs simplified setup in non-interactive mode with only tenant+key', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ id: 'org-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key',
      'org-key'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.provider).toBe('xyte-org');
    expect(parsed.slot.name.toLowerCase()).toBe('primary');
    expect(parsed.readiness.state).toBe('ready');
  });

  it('reads setup keys from stdin in non-interactive mode', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      readStdinValue: vi.fn().mockResolvedValue('org-key')
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ id: 'org-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key-stdin'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.readiness.state).toBe('ready');
  });

  it('uses key files during non-interactive setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const keyDir = mkdtempSync(join(tmpdir(), 'xyte-cli-setup-key-file-'));
    const keyPath = join(keyDir, 'org.key');
    writeFileSync(keyPath, 'org-key\n');
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key-file',
      keyPath
    ]);

    const slots = await profileStore.listKeySlots('playground', 'xyte-org');
    const stored = await secretStore.getSlotSecret('playground', 'xyte-org', slots[0]!.slotId);
    expect(stored).toBe('org-key');
  });

  it('prefers stdin over XYTE_CLI_KEY during setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      env: {
        ...process.env,
        XYTE_CLI_KEY: 'env-key'
      },
      readStdinValue: vi.fn().mockResolvedValue('stdin-key')
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key-stdin'
    ]);

    const slots = await profileStore.listKeySlots('playground', 'xyte-org');
    const stored = await secretStore.getSlotSecret('playground', 'xyte-org', slots[0]!.slotId);
    expect(stored).toBe('stdin-key');
  });

  it('rejects conflicting secret sources during setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({
      profileStore,
      secretStore,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() },
      readStdinValue: vi.fn().mockResolvedValue('org-key')
    });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'setup',
        'run',
        '--non-interactive',
        '--tenant',
        'playground',
        '--key',
        'inline-key',
        '--key-stdin'
      ])
    ).rejects.toThrow('Conflicting API key sources');
  });

  it('resolves the API key via --key-command during setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key-command',
      nodeEvalCommand("process.stdout.write('cmd-key')")
    ]);

    const slots = await profileStore.listKeySlots('playground', 'xyte-org');
    const stored = await secretStore.getSlotSecret('playground', 'xyte-org', slots[0]!.slotId);
    expect(stored).toBe('cmd-key');
  });

  it('surfaces a CliUserError when --key-command exits non-zero', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({
      profileStore,
      secretStore,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'setup',
        'run',
        '--non-interactive',
        '--tenant',
        'playground',
        '--key-command',
        nodeEvalCommand('process.exit(3)')
      ])
    ).rejects.toThrow('API key command exited with a non-zero status');
  });

  it('rejects --key and --key-command used together', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({
      profileStore,
      secretStore,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() }
    });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'setup',
        'run',
        '--non-interactive',
        '--tenant',
        'playground',
        '--key',
        'inline',
        '--key-command',
        'echo x'
      ])
    ).rejects.toThrow('Conflicting API key sources');
  });

  it('rejects conflicting file and stdin key sources during setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const keyDir = mkdtempSync(join(tmpdir(), 'xyte-cli-key-file-conflict-'));
    const keyPath = join(keyDir, 'org.key');
    writeFileSync(keyPath, 'org-key\n');
    const program = createCli({
      profileStore,
      secretStore,
      stdout: { write: vi.fn() },
      stderr: { write: vi.fn() },
      readStdinValue: vi.fn().mockResolvedValue('org-key')
    });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'setup',
        'run',
        '--non-interactive',
        '--tenant',
        'playground',
        '--key-file',
        keyPath,
        '--key-stdin'
      ])
    ).rejects.toThrow('Conflicting API key sources');
  });

  it('marks prompted setup keys as secret input', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const promptValue = vi.fn().mockResolvedValueOnce('org-key').mockResolvedValueOnce('playground');
    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      isTTY: true,
      promptValue
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync(['node', 'xyte-cli', 'setup', 'run']);

    expect(promptValue).toHaveBeenCalledWith(
      expect.objectContaining({
        question: 'XYTE API key',
        secret: true
      })
    );
  });

  it('auto-populates tenant display name from organization key when name is not provided', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ name: 'Acme Organization' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'acme',
      '--key',
      'org-key'
    ]);

    const tenant = await profileStore.getTenant('acme');
    expect(tenant?.name).toBe('Acme Organization');
  });

  it('keeps explicit tenant name even when organization key resolves a different name', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ name: 'Acme Organization' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'acme',
      '--name',
      'Custom Name',
      '--key',
      'org-key'
    ]);

    const tenant = await profileStore.getTenant('acme');
    expect(tenant?.name).toBe('Custom Name');
  });

  it('auto-populates tenant display name in provider-selected organization setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ organization: { display_name: 'Acme Org (Advanced)' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'acme-advanced',
      '--provider',
      'xyte-org',
      '--key',
      'org-key'
    ]);

    const tenant = await profileStore.getTenant('acme-advanced');
    expect(tenant?.name).toBe('Acme Org (Advanced)');
  });

  it('honors setup --provider xyte-partner in non-interactive mode without requiring --advanced', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key',
      'partner-key',
      '--provider',
      'xyte-partner'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.provider).toBe('xyte-partner');
    expect(parsed.slot.provider).toBe('xyte-partner');
    expect((await profileStore.getTenant('playground'))?.apiProvider).toBe('xyte-partner');

    const active = await profileStore.getActiveKeySlot('playground', 'xyte-partner');
    expect(active?.provider).toBe('xyte-partner');
  });

  it('probes partner setup when provider is omitted', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'unauthorized' }), {
            status: 401,
            headers: { 'content-type': 'application/json' }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground-probed',
      '--key',
      'partner-key'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.provider).toBe('xyte-partner');
    expect(parsed.slot.provider).toBe('xyte-partner');
    expect((await profileStore.getTenant('playground-probed'))?.apiProvider).toBe('xyte-partner');
  });

  it('runs setup with connectivity mode never and marks connectivity step as skipped', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--provider',
      'xyte-org',
      '--key',
      'org-key',
      '--connectivity',
      'never'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.connectivityMode).toBe('never');
    const step = parsed.steps.find((item: any) => item.key === 'connectivity_checked');
    expect(step.status).toBe('skipped');
    expect(parsed.readiness.connectionState).toBe('not_checked');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips tenant-name lookup in advanced setup when connectivity mode is never', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const fetchMock = vi.fn();

    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'acme-advanced',
      '--provider',
      'xyte-org',
      '--key',
      'org-key',
      '--connectivity',
      'never'
    ]);

    const tenant = await profileStore.getTenant('acme-advanced');
    expect(tenant?.name).toBe('acme-advanced');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('runs setup with connectivity mode always and marks connectivity step as ok', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ id: 'org-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
      )
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'setup',
      'run',
      '--non-interactive',
      '--tenant',
      'playground',
      '--key',
      'org-key',
      '--connectivity',
      'always'
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.connectivityMode).toBe('always');
    const step = parsed.steps.find((item: any) => item.key === 'connectivity_checked');
    expect(step.status).toBe('ok');
    expect(parsed.readiness.connectionState).toBe('connected');
  });

  it('does not register removed install wrapper commands', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    const installCommand = program.commands.find((command) => command.name() === 'install');
    expect(installCommand).toBeUndefined();
  });

  it('installs skill to target workspace with --no-setup', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-skill-install-'));

    await program.parseAsync(['node', 'xyte-cli', 'init', '--target', target, '--no-setup']);

    expect(existsSync(join(target, '.claude', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(target, '.github', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(target, '.agents', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('Workspace target');
    expect(output).toContain('Skill install summary');
  });

  it('runs init with setup when XYTE_CLI_KEY is present', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-setup-'));
    const previousEnv = process.env.XYTE_CLI_KEY;
    process.env.XYTE_CLI_KEY = 'org-key';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ id: 'org-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
        )
      )
    );

    try {
      await program.parseAsync(['node', 'xyte-cli', 'init', '--target', target]);
    } finally {
      if (previousEnv === undefined) {
        delete process.env.XYTE_CLI_KEY;
      } else {
        process.env.XYTE_CLI_KEY = previousEnv;
      }
    }

    expect(existsSync(join(target, '.claude', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(target, '.github', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(target, '.agents', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('Setup complete');
  });

  it('keeps init successful when setup credentials are missing', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-soft-init-'));

    await program.parseAsync(['node', 'xyte-cli', 'init', '--target', target]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('Skill install summary');
    expect(output).toContain('Setup skipped: no API key was provided.');
    expect(output).toContain('Run xyte-cli setup run --tenant <tenant-id>');
    expect(output).not.toContain('--key-stdin --tenant');
  });

  it('fails init when --require-setup is used without credentials', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-strict-init-'));

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'init', '--target', target, '--require-setup'])
    ).rejects.toThrow('Missing API key for init setup');
  });

  it('installs only codex skill in user scope when requested', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-user-target-'));
    const fakeHome = mkdtempSync(join(tmpdir(), 'xyte-cli-install-user-home-'));
    const previousHome = process.env.HOME;
    const previousUserProfile = process.env.USERPROFILE;
    process.env.HOME = fakeHome;
    process.env.USERPROFILE = fakeHome;

    try {
      await program.parseAsync([
        'node',
        'xyte-cli',
        'init',
        '--target',
        target,
        '--scope',
        'user',
        '--agents',
        'codex',
        '--no-setup'
      ]);
    } finally {
      if (previousHome === undefined) {
        delete process.env.HOME;
      } else {
        process.env.HOME = previousHome;
      }
      if (previousUserProfile === undefined) {
        delete process.env.USERPROFILE;
      } else {
        process.env.USERPROFILE = previousUserProfile;
      }
    }

    expect(existsSync(join(fakeHome, '.agents', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(fakeHome, '.claude', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(false);
    expect(existsSync(join(target, '.claude', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(false);
  });

  it('prompts for scope and agents in interactive mode when flags are omitted', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const promptValue = vi.fn().mockResolvedValueOnce('project').mockResolvedValueOnce('claude,codex');
    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      isTTY: true,
      promptValue
    });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-interactive-'));

    await program.parseAsync(['node', 'xyte-cli', 'init', '--target', target, '--no-setup']);

    expect(promptValue).toHaveBeenCalledTimes(2);
    expect(existsSync(join(target, '.claude', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(target, '.agents', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(target, '.github', 'skills', 'xyte-cli', 'SKILL.md'))).toBe(false);
  });

  it('returns a clear error for invalid --agents value', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync(['node', 'xyte-cli', 'init', '--scope', 'project', '--agents', 'claude,unknown', '--no-setup'])
    ).rejects.toThrow('Invalid agents');
  });

  it('skips existing skill without --force and overwrites with --force', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-force-'));

    await program.parseAsync([
      'node',
      'xyte-cli',
      'init',
      '--target',
      target,
      '--scope',
      'project',
      '--agents',
      'claude',
      '--no-setup'
    ]);

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'init',
      '--target',
      target,
      '--scope',
      'project',
      '--agents',
      'claude',
      '--no-setup'
    ]);
    const skippedOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(skippedOutput).toContain('skipped');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'init',
      '--target',
      target,
      '--scope',
      'project',
      '--agents',
      'claude',
      '--force',
      '--no-setup'
    ]);
    const overwrittenOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(overwrittenOutput).toContain('overwritten');
  });

  it('fails install when any target destination fails', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const target = mkdtempSync(join(tmpdir(), 'xyte-cli-install-partial-fail-'));
    writeFileSync(join(target, '.github'), 'not-a-directory', 'utf8');

    await expect(program.parseAsync(['node', 'xyte-cli', 'init', '--target', target, '--no-setup'])).rejects.toThrow(
      'Skill installation failed'
    );

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('project/copilot: failed');
  });

  it('does not register removed auth wrapper commands', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    const authCommand = program.commands.find((command) => command.name() === 'auth');
    const tenantCommand = program.commands.find((command) => command.name() === 'tenant');
    const profileCommand = program.commands.find((command) => command.name() === 'profile');
    expect(authCommand).toBeUndefined();
    expect(tenantCommand).toBeUndefined();
    expect(profileCommand).toBeUndefined();
  });

  it('checks for upgrade without mutating', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const commandRunner = vi.fn();
    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      upgradeDependencies: {
        fetchImpl: vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ version: '0.5.0' }), {
              status: 200,
              headers: { 'content-type': 'application/json' }
            })
        ),
        commandRunner,
        getCurrentVersion: () => '0.4.0'
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'upgrade', '--check', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.upgrade.check.v2');
    expect(parsed.currentVersion).toBe('0.4.0');
    expect(parsed.latestVersion).toBe('0.5.0');
    expect(commandRunner).not.toHaveBeenCalled();
  });

  it('force-installs all skill bundles with skills refresh', async () => {
    const ws = mkdtempSync(join(tmpdir(), 'xyte-skills-ws-'));
    const home = mkdtempSync(join(tmpdir(), 'xyte-skills-home-'));
    const canonical = join(__dirname, '..', 'skills', 'xyte-cli');
    const installedBundles = [
      join(ws, '.claude', 'skills', 'xyte-cli'),
      join(ws, '.github', 'skills', 'xyte-cli'),
      join(ws, '.agents', 'skills', 'xyte-cli'),
      join(home, '.claude', 'skills', 'xyte-cli'),
      join(home, '.copilot', 'skills', 'xyte-cli'),
      join(home, '.agents', 'skills', 'xyte-cli')
    ];
    const snapshot = (root: string): Array<{ path: string; bytes: Buffer }> => {
      const files: Array<{ path: string; bytes: Buffer }> = [];
      const visit = (directory: string, relativeDirectory = '') => {
        const entries = readdirSync(directory, { withFileTypes: true }).sort((left, right) =>
          left.name.localeCompare(right.name)
        );
        for (const entry of entries) {
          const relativePath = join(relativeDirectory, entry.name);
          const absolutePath = join(directory, entry.name);
          if (entry.isDirectory()) {
            visit(absolutePath, relativePath);
          } else {
            files.push({ path: relativePath, bytes: readFileSync(absolutePath) });
          }
        }
      };
      visit(root);
      return files;
    };
    const canonicalSnapshot = snapshot(canonical);
    const stdout = { write: vi.fn() };
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      cwd: ws,
      homeDir: home
    });

    await program.parseAsync(['node', 'xyte-cli', 'skills', 'refresh']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('project/claude: installed');
    expect(output).toContain('user/codex: installed');
    for (const installed of installedBundles) {
      expect(snapshot(installed)).toEqual(canonicalSnapshot);
    }

    const corruptedSkill = join(installedBundles[0], 'SKILL.md');
    writeFileSync(
      corruptedSkill,
      '# Stale command guidance\n\n```bash\nxyte-cli api call organization.commands.sendCommand --body-json \'{"name":"reboot"}\'\n```\n',
      'utf8'
    );
    expect(readFileSync(corruptedSkill, 'utf8')).toContain('"name":"reboot"');

    const stdout2 = { write: vi.fn() };
    const program2 = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout: stdout2,
      stderr: { write: vi.fn() },
      cwd: ws,
      homeDir: home
    });
    await program2.parseAsync(['node', 'xyte-cli', 'skills', 'refresh']);
    const output2 = stdout2.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output2).toContain('project/claude: overwritten');
    expect(output2).toContain('user/codex: overwritten');
    for (const installed of installedBundles) {
      expect(snapshot(installed)).toEqual(canonicalSnapshot);
    }
  }, 20_000);

  it('suggests skills refresh after a successful upgrade in text mode', async () => {
    const stdout = { write: vi.fn() };
    const commandRunner = vi.fn(async (command: string) => {
      if (/^xyte-cli(?:\.cmd)?$/.test(command)) {
        return { code: 0, stdout: 'xyte-cli 0.5.0\n', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const installSkillsImpl = vi.fn().mockResolvedValue({
      workspaceRoot: '/tmp/workspace',
      homeRoot: '/tmp/home',
      sourceDir: '/tmp/skills/xyte-cli',
      outcomes: [
        {
          scope: 'user',
          agent: 'claude',
          rootDir: '/tmp/home/.claude/skills',
          targetDir: '/tmp/home/.claude/skills/xyte-cli',
          status: 'overwritten'
        }
      ],
      createdRoots: []
    });
    const program = createCli({
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      upgradeDependencies: {
        fetchImpl: vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ version: '0.5.0' }), {
              status: 200,
              headers: { 'content-type': 'application/json' }
            })
        ),
        commandRunner,
        installSkillsImpl,
        getCurrentVersion: () => '0.4.0'
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'upgrade', '--yes', '--format', 'text']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(output).toContain('xyte-cli skills refresh');
  });

  it('reports a winget hand-off in text mode on the windows-msi channel', async () => {
    const stdout = { write: vi.fn() };
    const detachedLauncher = vi.fn().mockResolvedValue(undefined);
    const program = createCli({
      stdoutIsTTY: true,
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      upgradeDependencies: {
        fetchImpl: vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ version: '0.5.0' }), {
              status: 200,
              headers: { 'content-type': 'application/json' }
            })
        ),
        commandRunner: vi.fn(),
        detachedLauncher,
        installSkillsImpl: vi.fn(),
        getCurrentVersion: () => '0.4.0',
        getInstallChannel: () => ({ kind: 'windows-msi' })
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'upgrade', '--yes', '--format', 'text']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(detachedLauncher).toHaveBeenCalledTimes(1);
    expect(output).toContain('Upgrade started in a new winget console window');
    expect(output).toContain('can lag the npm release');
    expect(output).toContain('xyte-cli skills refresh');
    expect(output).not.toContain('Verified version');
  });

  it.each([
    { args: [] as string[], launched: true },
    { args: ['--format', 'json'], launched: false },
    { args: ['--output', 'json'], launched: false }
  ])('launches winget at a terminal unless JSON is explicitly requested ($args)', async ({ args, launched }) => {
    const stdout = { write: vi.fn() };
    const detachedLauncher = vi.fn().mockResolvedValue(undefined);
    const program = createCli({
      stdoutIsTTY: true,
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      upgradeDependencies: {
        fetchImpl: vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ version: '0.5.0' }), {
              status: 200,
              headers: { 'content-type': 'application/json' }
            })
        ),
        commandRunner: vi.fn(),
        detachedLauncher,
        installSkillsImpl: vi.fn(),
        getCurrentVersion: () => '0.4.0',
        getInstallChannel: () => ({ kind: 'windows-msi' })
      }
    });

    const globalArgs = args[0] === '--output' ? args : [];
    const commandArgs = args[0] === '--format' ? args : [];
    await program.parseAsync(['node', 'xyte-cli', ...globalArgs, 'upgrade', '--yes', ...commandArgs]);

    const payload = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(detachedLauncher).toHaveBeenCalledTimes(launched ? 1 : 0);
    expect(payload.handoff).toEqual({ tool: 'winget', status: launched ? 'started' : 'manual' });
  });

  it('prints the winget command instead of launching it without a terminal on the windows-msi channel', async () => {
    const stdout = { write: vi.fn() };
    const detachedLauncher = vi.fn().mockResolvedValue(undefined);
    const program = createCli({
      stdoutIsTTY: false,
      profileStore: new MemoryProfileStore(),
      secretStore: new MemorySecretStore(),
      stdout,
      stderr: { write: vi.fn() },
      upgradeDependencies: {
        fetchImpl: vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ version: '0.5.0' }), {
              status: 200,
              headers: { 'content-type': 'application/json' }
            })
        ),
        commandRunner: vi.fn(),
        detachedLauncher,
        installSkillsImpl: vi.fn(),
        getCurrentVersion: () => '0.4.0',
        getInstallChannel: () => ({ kind: 'windows-msi' })
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'upgrade', '--yes', '--format', 'text']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(detachedLauncher).not.toHaveBeenCalled();
    expect(output).toContain('To upgrade, run: winget upgrade --id Xyte.XyteCLI');
    expect(output).toContain('can lag the npm release');
    expect(output).toContain('xyte-cli skills refresh');
    expect(output).not.toContain('Verified version');
  });

  it('warns and succeeds when upgrade skill refresh partially fails', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const commandRunner = vi.fn(async (command: string) => {
      if (/^xyte-cli(?:\.cmd)?$/.test(command)) {
        return {
          code: 0,
          stdout: 'xyte-cli 0.5.0\n',
          stderr: ''
        };
      }
      return {
        code: 0,
        stdout: '',
        stderr: ''
      };
    });
    const installSkillsImpl = vi.fn().mockResolvedValue({
      workspaceRoot: '/tmp/workspace',
      homeRoot: '/tmp/home',
      sourceDir: '/tmp/skills/xyte-cli',
      outcomes: [
        {
          scope: 'user',
          agent: 'claude',
          rootDir: '/tmp/home/.claude/skills',
          targetDir: '/tmp/home/.claude/skills/xyte-cli',
          status: 'installed'
        },
        {
          scope: 'user',
          agent: 'copilot',
          rootDir: '/tmp/home/.copilot/skills',
          targetDir: '/tmp/home/.copilot/skills/xyte-cli',
          status: 'failed',
          error: 'permission denied'
        }
      ],
      createdRoots: []
    });

    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      upgradeDependencies: {
        fetchImpl: vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ version: '0.5.0' }), {
              status: 200,
              headers: { 'content-type': 'application/json' }
            })
        ),
        commandRunner,
        installSkillsImpl,
        getCurrentVersion: () => '0.4.0'
      }
    });

    await program.parseAsync(['node', 'xyte-cli', 'upgrade', '--yes', '--format', 'json']);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.upgrade.result.v2');
    expect(parsed.updated).toBe(true);
    expect(parsed.skills.scope).toBe('user');
    expect(parsed.skills.failedCount).toBe(1);
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it('uses controlled upgrade spec from environment when provided', async () => {
    const previousSpec = process.env.XYTE_CLI_UPGRADE_SPEC;
    const previousTarget = process.env.XYTE_CLI_UPGRADE_TARGET_VERSION;
    process.env.XYTE_CLI_UPGRADE_SPEC = '/artifacts/xyteai-cli-b.tgz';
    process.env.XYTE_CLI_UPGRADE_TARGET_VERSION = '0.5.0';

    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const fetchImpl = vi.fn();
    const commandRunner = vi.fn(async (command: string, args: string[]) => {
      if (command === 'npm') {
        expect(args).toEqual(['install', '--global', '/artifacts/xyteai-cli-b.tgz']);
        return {
          code: 0,
          stdout: '',
          stderr: ''
        };
      }
      return {
        code: 0,
        stdout: 'xyte-cli 0.5.0\n',
        stderr: ''
      };
    });
    const installSkillsImpl = vi.fn().mockResolvedValue({
      workspaceRoot: '/tmp/workspace',
      homeRoot: '/tmp/home',
      sourceDir: '/tmp/skills/xyte-cli',
      outcomes: [],
      createdRoots: []
    });

    const program = createCli({
      profileStore,
      secretStore,
      stdout,
      stderr,
      upgradeDependencies: {
        fetchImpl: fetchImpl as any,
        commandRunner,
        installSkillsImpl,
        getCurrentVersion: () => '0.4.0'
      }
    });

    try {
      await program.parseAsync(['node', 'xyte-cli', 'upgrade', '--yes', '--format', 'json']);
    } finally {
      if (previousSpec === undefined) {
        delete process.env.XYTE_CLI_UPGRADE_SPEC;
      } else {
        process.env.XYTE_CLI_UPGRADE_SPEC = previousSpec;
      }
      if (previousTarget === undefined) {
        delete process.env.XYTE_CLI_UPGRADE_TARGET_VERSION;
      } else {
        process.env.XYTE_CLI_UPGRADE_TARGET_VERSION = previousTarget;
      }
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('runs flow setup-readiness in default plan mode and writes a structured bundle', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:test'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', slot.slotId);

    const secretStore = new MemorySecretStore();
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-cli-'));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/organization/info')) {
          return new Response(JSON.stringify({ id: 'org-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/devices')) {
          return new Response(JSON.stringify({ items: [{ id: 'dev-1', status: 'online' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/spaces')) {
          return new Response(JSON.stringify({ items: [{ id: 'sp-1', name: 'HQ', space_type: 'site' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/incidents')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/tickets')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/partner/tickets')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      })
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.setup-readiness-10m',
      '--tenant',
      'acme',
      '--out-dir',
      outDir
    ]);

    const output = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const parsed = JSON.parse(output);
    expect(parsed.schemaVersion).toBe('xyte.flow.run.v1');
    expect(parsed.mode).toBe('plan');
    expect(parsed.outcome).toBe('completed');
    expect(parsed.steps.map((item: any) => item.stepId)).toEqual([
      'setup_status',
      'config_doctor',
      'status_fast',
      'inspect_fleet_setup'
    ]);
    expect(parsed.steps.every((item: any) => item.status === 'completed')).toBe(true);
    expect(parsed.cursor.nextStepIndex).toBe(parsed.steps.length);
    expect(parsed.resumeCommand).toBeUndefined();
    expect(existsSync(parsed.manifestPath)).toBe(true);
    expect(existsSync(parsed.inputsPath)).toBe(true);
    expect(existsSync(parsed.decisionsPath)).toBe(true);
    expect(existsSync(parsed.errorsPath)).toBe(true);
    expect(existsSync(parsed.watchFramesPath)).toBe(true);
  });

  it('rejects invalid flow --inspect-provider-scope values', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const program = createCli({ profileStore, secretStore, stdout: { write: vi.fn() }, stderr: { write: vi.fn() } });

    await expect(
      program.parseAsync([
        'node',
        'xyte-cli',
        'flow',
        'run',
        'flow.setup-readiness-10m',
        '--tenant',
        'acme',
        '--inspect-provider-scope',
        'bogus'
      ])
    ).rejects.toThrow('Invalid inspect provider scope');
  });

  it('runs flow.daily-deep-dive-report in partner-only mode with explicit inspect provider scope', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-daily-partner-'));

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd-1', status: 'online', name: 'Partner Device' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'pt-1', status: 'open', created_at: new Date().toISOString() }] }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        );
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.daily-deep-dive-report',
      '--tenant',
      'acme',
      '--inspect-provider-scope',
      'partner',
      '--out-dir',
      outDir
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.outcome).toBe('pending_gate');
    expect(parsed.resumeCommand).toContain('--inspect-provider-scope partner');
    expect(parsed.steps.find((item: any) => item.stepId === 'inspect_deep_dive_daily')?.status).toBe('completed');
    expect(parsed.steps.find((item: any) => item.stepId === 'report_daily')?.status).toBe('completed');
    expect(parsed.steps.find((item: any) => item.stepId === 'inspect_fleet_daily')?.status).toBe('completed');
    expect(parsed.classifications.needs_data).toBe(0);
    expect(parsed.classifications.bug).toBe(0);
    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls.every((url) => url.includes('/partner/'))).toBe(true);
  });

  it('runs flow.device-migration in plan mode and stops at the mapping gate', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-device-migration-'));

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/organization/devices?') && url.includes('space_id=900')) {
        return new Response(JSON.stringify({ items: [{ id: 'dev-1', name: 'South Wing Display', space_id: 900 }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/organization/spaces?') && url.includes('path_includes=Regional+Offices')) {
        return new Response(JSON.stringify({ items: [{ id: 99592, name: 'South Wing' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.device-migration',
      '--tenant',
      'acme',
      '--out-dir',
      outDir,
      '--var',
      'source_space_id=900',
      '--var',
      'target_path_includes=Regional Offices'
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.resolvedFlowId).toBe('flow.device-migration');
    expect(parsed.outcome).toBe('pending_gate');
    expect(parsed.nextResumeStepId).toBe('gate_approve_mapping');
    expect(parsed.resumeCommand).toContain('--apply');
    expect(parsed.nextAction).toMatchObject({
      kind: 'approve_gate',
      stepId: 'gate_approve_mapping',
      title: 'Approve Mapping',
      requiresWrite: false
    });
    expect(parsed.nextAction.command).toBe(parsed.resumeCommand);
    expect(parsed.nextAction.artifactPaths.length).toBeGreaterThan(0);
    expect(parsed.steps.find((item: any) => item.stepId === 'match_devices')?.status).toBe('completed');
    expect(parsed.steps.find((item: any) => item.stepId === 'pre_migration_report')?.status).toBe('completed');
  });

  it('lists flows with required context and safe first commands', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });

    await program.parseAsync(['node', 'xyte-cli', 'flow', 'list', '--format', 'json']);
    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    const migration = parsed.builtIn.find((item: any) => item.id === 'flow.device-migration');
    expect(migration.requiredContext).toEqual(['source_space_id', 'target_path_includes']);
    expect(migration.safeFirstCommand).toBe('xyte-cli flow run flow.device-migration --tenant <tenant-id> --plan');

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', 'flow', 'list', '--format', 'text']);
    const text = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(text).toContain('flow.device-migration');
    expect(text).toContain('required context: source_space_id, target_path_includes');
    expect(text).toContain('start: xyte-cli flow run flow.device-migration --tenant <tenant-id> --plan');

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', '--output', 'text', 'flow', 'list']);
    const globalText = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    expect(globalText).toContain('flow.device-migration');
    expect(globalText).toContain('required context: source_space_id, target_path_includes');

    stdout.write.mockClear();
    await program.parseAsync(['node', 'xyte-cli', '--output', 'text', 'flow', 'list', '--format', 'json']);
    const explicitLocalJson = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(explicitLocalJson.builtIn.some((item: any) => item.id === 'flow.device-migration')).toBe(true);
  });

  it('skips custom flows with stale basedOn values in flow list', async () => {
    const profileStore = new MemoryProfileStore();
    const secretStore = new MemorySecretStore();
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const tempConfig = mkdtempSync(join(tmpdir(), 'xyte-flow-list-stale-'));
    const previousConfig = process.env.XYTE_CLI_CONFIG_DIR;
    process.env.XYTE_CLI_CONFIG_DIR = tempConfig;
    mkdirSync(join(tempConfig, 'flows'), { recursive: true });
    writeFileSync(
      join(tempConfig, 'flows', 'flow.stale.json'),
      `${JSON.stringify({
        schemaVersion: 'xyte.flow.definition.v1',
        id: 'flow.stale',
        title: 'Stale Flow',
        basedOn: 'flow.removed',
        defaults: {},
        createdAtUtc: '2026-04-26T00:00:00.000Z',
        updatedAtUtc: '2026-04-26T00:00:00.000Z'
      })}\n`,
      'utf8'
    );

    try {
      const program = createCli({ profileStore, secretStore, stdout, stderr });
      await program.parseAsync(['node', 'xyte-cli', 'flow', 'list', '--format', 'json']);
      const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
      expect(parsed.custom).toEqual([]);
      const warning = stderr.write.mock.calls.map((call) => String(call[0])).join('');
      expect(warning).toContain('Warning: skipping invalid flow definition');
      expect(warning).toContain('unknown basedOn flow.removed');
    } finally {
      if (previousConfig === undefined) {
        delete process.env.XYTE_CLI_CONFIG_DIR;
      } else {
        process.env.XYTE_CLI_CONFIG_DIR = previousConfig;
      }
    }
  });

  it('returns needs_input when flow inspect scope is auto and both providers are configured', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const orgSlot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', orgSlot.slotId);
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-org', orgSlot.slotId, 'org-key');
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-daily-ambiguous-'));

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/organization/info')) {
        return new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.daily-deep-dive-report',
      '--tenant',
      'acme',
      '--out-dir',
      outDir
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.outcome).toBe('needs_input');
    expect(parsed.classifications.needs_data).toBe(1);
    expect(parsed.classifications.bug).toBe(0);
    const inspectStep = parsed.steps.find((item: any) => item.stepId === 'inspect_deep_dive_daily');
    expect(inspectStep?.status).toBe('failed');
    expect(String(inspectStep?.error?.detail ?? '')).toContain(
      'both organization and partner credentials are configured'
    );
  });

  it('unblocks flow.daily-deep-dive-report with explicit partner inspect scope when both providers are configured', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    const orgSlot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'org-primary',
      fingerprint: 'sha256:org'
    });
    const partnerSlot = await profileStore.addKeySlot('acme', 'xyte-partner', {
      name: 'partner-primary',
      fingerprint: 'sha256:partner'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', orgSlot.slotId);
    await profileStore.setActiveKeySlot('acme', 'xyte-partner', partnerSlot.slotId);
    await secretStore.setSlotSecret('acme', 'xyte-org', orgSlot.slotId, 'org-key');
    await secretStore.setSlotSecret('acme', 'xyte-partner', partnerSlot.slotId, 'partner-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-daily-both-partner-'));

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/organization/info')) {
        return new Response(JSON.stringify({ id: 'org-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/devices')) {
        return new Response(JSON.stringify({ items: [{ id: 'pd-1', status: 'online', name: 'Partner Device' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      if (url.includes('/partner/tickets')) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.daily-deep-dive-report',
      '--tenant',
      'acme',
      '--inspect-provider-scope',
      'partner',
      '--out-dir',
      outDir
    ]);

    const parsed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(parsed.outcome).toBe('pending_gate');
    expect(parsed.classifications.needs_data).toBe(0);
    expect(parsed.classifications.bug).toBe(0);
    expect(parsed.steps.find((item: any) => item.stepId === 'inspect_deep_dive_daily')?.status).toBe('completed');
    expect(parsed.steps.find((item: any) => item.stepId === 'report_daily')?.status).toBe('completed');
    expect(parsed.steps.find((item: any) => item.stepId === 'inspect_fleet_daily')?.status).toBe('completed');
  });

  it('stops write-capable flow at gate in --plan and advances one gate in --apply --resume', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-gates-'));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes('/organization/incidents')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'inc-1', uuid: 'inc-1', device_id: 'dev-1', status: 'active' }] }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' }
            }
          );
        }
        if (
          url.includes('/organization/devices/dev-1') &&
          !url.includes('/commands') &&
          (init?.method ?? 'GET') === 'GET'
        ) {
          return new Response(JSON.stringify({ id: 'dev-1', model: { id: 'model-1', name: 'Model 1' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/models/model-1') && (init?.method ?? 'GET') === 'GET') {
          return new Response(JSON.stringify({ id: 'model-1', commands: [{ name: 'restart' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/devices/dev-1/commands') && (init?.method ?? 'GET') === 'POST') {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      })
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.guided-remediation',
      '--tenant',
      'acme',
      '--plan',
      '--out-dir',
      outDir,
      '--var',
      'device_id=dev-1',
      '--var',
      'command=restart'
    ]);

    const firstOutput = stdout.write.mock.calls.map((call) => String(call[0])).join('');
    const first = JSON.parse(firstOutput);
    expect(first.outcome).toBe('pending_gate');
    expect(first.nextResumeStepId).toBe('gate_send_command');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.guided-remediation',
      '--tenant',
      'acme',
      '--apply',
      '--resume',
      first.runId,
      '--out-dir',
      outDir,
      '--var',
      'device_id=dev-1',
      '--var',
      'command=restart'
    ]);
    const second = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(second.outcome).toBe('pending_gate');
    expect(second.nextResumeStepId).toBe('gate_update_device');
    const secondStepStatus = new Map<string, string>(second.steps.map((item: any) => [item.stepId, item.status]));
    expect(secondStepStatus.get('gate_send_command')).toBe('gate_approved');
    expect(secondStepStatus.get('commands_send')).toBe('completed');

    stdout.write.mockClear();
    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.guided-remediation',
      '--tenant',
      'acme',
      '--apply',
      '--resume',
      first.runId,
      '--out-dir',
      outDir,
      '--var',
      'device_id=dev-1',
      '--var',
      'command=restart'
    ]);
    const third = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    expect(third.outcome).toBe('pending_gate');
    expect(third.nextResumeStepId).toBe('gate_ticket_message');
    const thirdStepStatus = new Map<string, string>(third.steps.map((item: any) => [item.stepId, item.status]));
    expect(thirdStepStatus.get('watch_before')).toBe('completed');
    expect(thirdStepStatus.get('command_device_get')).toBe('completed');
    expect(thirdStepStatus.get('command_model_describe')).toBe('completed');
    expect(thirdStepStatus.get('gate_send_command')).toBe('gate_approved');
    expect(thirdStepStatus.get('commands_send')).toBe('completed');
    expect(thirdStepStatus.get('gate_update_device')).toBe('gate_approved');
    expect(thirdStepStatus.get('device_update')).toBe('completed');
    expect(thirdStepStatus.get('device_get_verify')).toBe('completed');
    expect(thirdStepStatus.get('gate_ticket_message')).toBe('gate_pending');
  });

  it('merges flow context from --context-json and --var with var precedence', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const secretStore = new MemorySecretStore();
    await secretStore.setSecret('acme', 'xyte-org', 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-context-'));
    const contextPath = join(outDir, 'context.json');
    writeFileSync(contextPath, JSON.stringify({ device_id: 'dev-from-file', command: 'restart' }), 'utf8');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/organization/incidents')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/devices/dev-from-var') && !url.includes('/commands')) {
          return new Response(JSON.stringify({ id: 'dev-from-var', model: { id: 'model-1' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/models/model-1')) {
          return new Response(JSON.stringify({ id: 'model-1', commands: [{ name: 'restart' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      })
    );

    await program.parseAsync([
      'node',
      'xyte-cli',
      'flow',
      'run',
      'flow.guided-remediation',
      '--tenant',
      'acme',
      '--plan',
      '--out-dir',
      outDir,
      '--context-json',
      contextPath,
      '--var',
      'device_id=dev-from-var'
    ]);

    const output = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
    const inputs = JSON.parse(readFileSync(output.inputsPath, 'utf8'));
    expect(inputs.context.device_id).toBe('dev-from-var');
    expect(inputs.context.command).toBe('restart');
  });

  it('supports custom flow create/edit/share/import and runs custom alias flow', async () => {
    const profileStore = new MemoryProfileStore();
    await profileStore.upsertTenant({ id: 'acme' });
    await profileStore.setActiveTenant('acme');
    const slot = await profileStore.addKeySlot('acme', 'xyte-org', {
      name: 'primary',
      fingerprint: 'sha256:test'
    });
    await profileStore.setActiveKeySlot('acme', 'xyte-org', slot.slotId);
    const secretStore = new MemorySecretStore();
    await secretStore.setSlotSecret('acme', 'xyte-org', slot.slotId, 'org-key');
    const stdout = { write: vi.fn() };
    const stderr = { write: vi.fn() };
    const program = createCli({ profileStore, secretStore, stdout, stderr });
    const tempConfig = mkdtempSync(join(tmpdir(), 'xyte-flow-config-'));
    const previousConfig = process.env.XYTE_CLI_CONFIG_DIR;
    process.env.XYTE_CLI_CONFIG_DIR = tempConfig;
    const outDir = mkdtempSync(join(tmpdir(), 'xyte-flow-run-custom-'));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/organization/info')) {
          return new Response(JSON.stringify({ id: 'org-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/devices')) {
          return new Response(JSON.stringify({ items: [{ id: 'dev-1', status: 'online' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/spaces')) {
          return new Response(JSON.stringify({ items: [{ id: 'sp-1', name: 'HQ', space_type: 'site' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/incidents')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/organization/tickets')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.includes('/partner/tickets')) {
          return new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      })
    );

    try {
      await program.parseAsync([
        'node',
        'xyte-cli',
        'flow',
        'create',
        'flow.custom-daily',
        '--based-on',
        'flow.daily-deep-dive-report',
        '--title',
        'Custom Daily',
        '--var',
        'window_hours=12'
      ]);
      const created = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
      expect(created.id).toBe('flow.custom-daily');
      expect(created.basedOn).toBe('flow.daily-deep-dive-report');

      stdout.write.mockClear();
      await program.parseAsync(['node', 'xyte-cli', 'flow', 'list']);
      const listed = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
      expect(listed.custom.some((item: any) => item.id === 'flow.custom-daily')).toBe(true);

      stdout.write.mockClear();
      await program.parseAsync([
        'node',
        'xyte-cli',
        'flow',
        'edit',
        'flow.custom-daily',
        '--description',
        'Daily report for AI agent context',
        '--var',
        'region=us'
      ]);
      const edited = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
      expect(edited.defaults.region).toBe('us');

      const sharePath = join(outDir, 'flow.custom-daily.json');
      stdout.write.mockClear();
      await program.parseAsync(['node', 'xyte-cli', 'flow', 'share', 'flow.custom-daily', '--out', sharePath]);
      expect(existsSync(sharePath)).toBe(true);

      stdout.write.mockClear();
      await program.parseAsync(['node', 'xyte-cli', 'flow', 'import', '--file', sharePath, '--force']);
      const imported = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
      expect(imported.id).toBe('flow.custom-daily');

      stdout.write.mockClear();
      await program.parseAsync([
        'node',
        'xyte-cli',
        'flow',
        'run',
        'flow.custom-daily',
        '--tenant',
        'acme',
        '--out-dir',
        outDir
      ]);
      const runOutput = JSON.parse(stdout.write.mock.calls.map((call) => String(call[0])).join(''));
      expect(runOutput.resolvedFlowId).toBe('flow.daily-deep-dive-report');
      expect(runOutput.outcome).toBe('pending_gate');
      const runStepStatus = new Map<string, string>(runOutput.steps.map((item: any) => [item.stepId, item.status]));
      expect(runStepStatus.get('setup_status_daily')).toBe('completed');
      expect(runStepStatus.get('inspect_deep_dive_daily')).toBe('completed');
      expect(runStepStatus.get('report_daily')).toBe('completed');
      expect(runStepStatus.get('inspect_fleet_daily')).toBe('completed');
      expect(runStepStatus.get('decision_distribute_or_escalate')).toBe('gate_pending');

      const deepDiveStep = runOutput.steps.find((item: any) => item.stepId === 'inspect_deep_dive_daily');
      expect(typeof deepDiveStep?.artifactPath).toBe('string');
      const deepDiveArtifact = JSON.parse(readFileSync(deepDiveStep.artifactPath, 'utf8'));
      expect(deepDiveArtifact.windowHours).toBe(12);
    } finally {
      if (previousConfig === undefined) {
        delete process.env.XYTE_CLI_CONFIG_DIR;
      } else {
        process.env.XYTE_CLI_CONFIG_DIR = previousConfig;
      }
    }
  });
});
