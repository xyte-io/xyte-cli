import { describe, expect, it } from 'vitest';

import endpoints from '../src/api-catalog/public-endpoints.json';
import { listUtilityActionProfiles } from '../src/workflows/utility-action-catalog';

describe('public endpoint catalog', () => {
  it('maps every key uniquely', () => {
    const keys = endpoints.map((endpoint) => endpoint.key);
    const unique = new Set(keys);
    expect(unique.size).toBe(keys.length);
    expect(keys.length).toBeGreaterThan(0);
  });

  it('documents oldest-first order for getCommands', () => {
    for (const key of ['organization.commands.getCommands', 'partner.devices.getCommands']) {
      expect(endpoints.find((item) => item.key === key)?.notes?.join(' '), key).toContain(
        'oldest first (created_at, then id)'
      );
    }
    const partnerCommands = endpoints.find((item) => item.key === 'partner.devices.getCommands');
    expect(partnerCommands?.queryParams).toEqual(['page', 'status']);
    expect(partnerCommands?.notes?.join(' ')).toContain('fixed page size of 500');
  });

  it('contains route drift overrides', () => {
    const commandList = endpoints.find((endpoint) => endpoint.key === 'organization.commands.getCommands');
    expect(commandList?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/commands');
    expect(commandList?.bodyType).toBe('none');
    expect(commandList?.hasBody).toBe(false);

    const orgInfo = endpoints.find((endpoint) => endpoint.key === 'organization.getOrganizationInfo');
    expect(orgInfo?.method).toBe('GET');
    expect(orgInfo?.hasBody).toBe(false);

    const cancelCommand = endpoints.find((endpoint) => endpoint.key === 'organization.commands.cancelCommand');
    expect(cancelCommand?.hasBody).toBe(false);

    const orgTicket = endpoints.find((endpoint) => endpoint.key === 'organization.tickets.getTicket');
    expect(orgTicket?.method).toBe('GET');
    expect(orgTicket?.bodyType).toBe('none');
    expect(orgTicket?.hasBody).toBe(false);

    const partnerTicket = endpoints.find((endpoint) => endpoint.key === 'partner.tickets.getTicket');
    expect(partnerTicket?.pathTemplate).toBe('/core/v1/partner/tickets/:ticket_id');
    expect(partnerTicket?.pathParams).toEqual(['ticket_id']);

    const getSpace = endpoints.find((endpoint) => endpoint.key === 'organization.spaces.getSpace');
    expect(getSpace?.pathTemplate).toBe('/core/v1/organization/spaces/:space_id');
    expect(getSpace?.pathParams).toEqual(['space_id']);
  });

  it('documents the sendCommand request field separately from response params', () => {
    const sendCommand = endpoints.find((endpoint) => endpoint.key === 'organization.commands.sendCommand');

    expect(sendCommand?.bodyExample).toContain('"command"');
    expect(sendCommand?.bodyExample).not.toContain('"name"');
    expect(sendCommand?.bodyExample).toContain('"extra_params"');
    expect(sendCommand?.bodyExample).not.toContain('"params"');
    expect(sendCommand?.notes?.join(' ')).toContain('params is returned in command responses');
  });

  it('contains no device namespace or device auth scope endpoints', () => {
    const deviceNamespace = endpoints.filter((endpoint) => (endpoint as { namespace: string }).namespace === 'device');
    const deviceScope = endpoints.filter((endpoint) => (endpoint as { authScope: string }).authScope === 'device');
    expect(deviceNamespace).toHaveLength(0);
    expect(deviceScope).toHaveLength(0);
  });

  it('includes organization close incident endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.incidents.closeIncident');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('DELETE');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/incidents/:incident_id');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('none');
    expect(endpoint?.hasBody).toBe(false);
    expect(endpoint?.pathParams).toEqual(['incident_id']);
  });

  it('includes organization update device endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.devices.updateDevice');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('PATCH');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/devices/:device_id');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('json');
    expect(endpoint?.hasBody).toBe(true);
    expect(endpoint?.pathParams).toEqual(['device_id']);
    expect(endpoint?.notes?.join(' ')).toContain('custom_parameters is a complete replacement write');
  });

  it('includes organization move device endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.devices.moveDevice');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('POST');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/move');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('json');
    expect(endpoint?.hasBody).toBe(true);
    expect(endpoint?.pathParams).toEqual(['device_id']);
    expect(endpoint?.queryParams).toEqual([]);
    expect(endpoint?.bodyExample).toContain('"space_id": 99592');
    expect(endpoint?.sourceFile).toBe('https://docs.xyte.io/reference/move-device');
  });

  it('includes organization merge and split device endpoint metadata', () => {
    const merge = endpoints.find((item) => item.key === 'organization.devices.mergeDevice');
    expect(merge).toBeDefined();
    expect(merge?.method).toBe('POST');
    expect(merge?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/merge');
    expect(merge?.authScope).toBe('organization');
    expect(merge?.bodyType).toBe('json');
    expect(merge?.hasBody).toBe(true);
    expect(merge?.pathParams).toEqual(['device_id']);
    expect(merge?.queryParams).toEqual([]);
    expect(merge?.bodyExample).toContain('with_device_ids');
    expect(merge?.sourceFile).toBe('https://docs.xyte.io/reference/merge-device');

    const split = endpoints.find((item) => item.key === 'organization.devices.splitDevice');
    expect(split).toBeDefined();
    expect(split?.method).toBe('POST');
    expect(split?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/split');
    expect(split?.authScope).toBe('organization');
    expect(split?.bodyType).toBe('json');
    expect(split?.hasBody).toBe(true);
    expect(split?.pathParams).toEqual(['device_id']);
    expect(split?.queryParams).toEqual([]);
    expect(split?.bodyExample).toContain('shadow_device_id');
    expect(split?.sourceFile).toBe('https://docs.xyte.io/reference/split-device');
  });

  it('includes newly supported organization device incident controls', () => {
    const suspend = endpoints.find((item) => item.key === 'organization.devices.suspendIncidents');
    expect(suspend).toBeDefined();
    expect(suspend?.method).toBe('POST');
    expect(suspend?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/suspend_incidents');
    expect(suspend?.pathParams).toEqual(['device_id']);
    expect(suspend?.bodyType).toBe('none');
    expect(suspend?.hasBody).toBe(false);
    expect(suspend?.sourceFile).toBe('https://docs.xyte.io/reference/suspend-incidents');

    const resume = endpoints.find((item) => item.key === 'organization.devices.resumeIncidents');
    expect(resume).toBeDefined();
    expect(resume?.method).toBe('POST');
    expect(resume?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/resume_incidents');
    expect(resume?.pathParams).toEqual(['device_id']);
    expect(resume?.bodyType).toBe('none');
    expect(resume?.hasBody).toBe(false);
    expect(resume?.sourceFile).toBe('https://docs.xyte.io/reference/resume-incidents');
  });

  it('includes organization maintenance schedule endpoints', () => {
    const expected = [
      ['getMaintenanceSchedules', 'GET', '/core/v1/organization/maintenance_schedules', [], ['page', 'per_page', 'space_id', 'enabled', 'active'], 'none', 'get-maintenance-schedules'],
      ['getSpaceMaintenanceSchedules', 'GET', '/core/v1/organization/spaces/:space_id/maintenance_schedules', ['space_id'], [], 'none', 'get-space-maintenance-schedules'],
      ['createMaintenanceSchedule', 'POST', '/core/v1/organization/spaces/:space_id/maintenance_schedules', ['space_id'], [], 'json', 'create-maintenance-schedule'],
      ['updateMaintenanceSchedule', 'PATCH', '/core/v1/organization/maintenance_schedules/:id', ['id'], [], 'json', 'update-maintenance-schedule'],
      ['deleteMaintenanceSchedule', 'DELETE', '/core/v1/organization/maintenance_schedules/:id', ['id'], [], 'none', 'delete-maintenance-schedule']
    ] as const;

    for (const [action, method, pathTemplate, pathParams, queryParams, bodyType, slug] of expected) {
      const endpoint = endpoints.find((item) => item.key === `organization.maintenanceSchedules.${action}`);
      expect(endpoint).toBeDefined();
      expect(endpoint?.namespace).toBe('organization');
      expect(endpoint?.group).toBe('maintenanceSchedules');
      expect(endpoint?.action).toBe(action);
      expect(endpoint?.method).toBe(method);
      expect(endpoint?.base).toBe('hub');
      expect(endpoint?.pathTemplate).toBe(pathTemplate);
      expect(endpoint?.pathParams).toEqual(pathParams);
      expect(endpoint?.queryParams).toEqual(queryParams);
      expect(endpoint?.authScope).toBe('organization');
      expect(endpoint?.bodyType).toBe(bodyType);
      expect(endpoint?.hasBody).toBe(bodyType === 'json');
      expect(endpoint?.sourceFile).toBe(`https://docs.xyte.io/reference/${slug}`);
    }

    const create = endpoints.find((item) => item.key === 'organization.maintenanceSchedules.createMaintenanceSchedule');
    expect(JSON.parse(create?.bodyExample ?? '{}')).toEqual({
      name: 'Nightly',
      days: ['mon', 'tue', 'wed', 'thu', 'fri'],
      start: '02:00',
      end: '06:00',
      enabled: true
    });
    const update = endpoints.find((item) => item.key === 'organization.maintenanceSchedules.updateMaintenanceSchedule');
    expect(JSON.parse(update?.bodyExample ?? '{}')).toEqual({ end: '07:00', enabled: false });
  });

  it('includes the organization device details history read', () => {
    const history = endpoints.find((item) => item.key === 'organization.devices.getDeviceDetailsHistory');
    expect(history).toBeDefined();
    expect(history?.namespace).toBe('organization');
    expect(history?.method).toBe('GET');
    expect(history?.base).toBe('hub');
    expect(history?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/details');
    expect(history?.pathParams).toEqual(['device_id']);
    expect(history?.queryParams).toEqual([]);
    expect(history?.authScope).toBe('organization');
    expect(history?.bodyType).toBe('none');
    expect(history?.hasBody).toBe(false);
    expect(history?.notes?.join(' ')).toContain('slot: latest');
    expect(history?.sourceFile).toBe('https://docs.xyte.io/reference/get-device-details-history');
  });

  it('does not include stale PR aliases for endpoints already represented on main', () => {
    expect(endpoints.some((item) => item.key === 'organization.incidents.deleteIncident')).toBe(false);
    expect(endpoints.some((item) => item.key === 'organization.edges.startClaim')).toBe(false);
    expect(endpoints.some((item) => item.key === 'organization.edges.getClaimStatus')).toBe(false);
    expect(endpoints.some((item) => item.key === 'organization.edges.startPing')).toBe(false);
    expect(endpoints.some((item) => item.key === 'organization.edges.getPingStatus')).toBe(false);
  });

  it('includes documented filter params for key read endpoints', () => {
    const getDevices = endpoints.find((item) => item.key === 'organization.devices.getDevices');
    expect(getDevices?.queryParams).toEqual([
      'page',
      'per_page',
      'space_id',
      'name',
      'status',
      'effective_status',
      'model_id',
      'connection_method',
      'connector_id',
      'host_address'
    ]);
    expect(getDevices?.notes?.join(' ')).toContain('next_page');
    expect(getDevices?.notes?.join(' ')).toContain('Unsupported query parameter');
    for (const key of ['organization.devices.getDevices', 'organization.devices.getDevice', 'organization.devices.claimDevice']) {
      expect(endpoints.find((item) => item.key === key)?.notes?.join(' ')).toContain('connector: { type: native|c2c|edge');
      expect(endpoints.find((item) => item.key === key)?.notes?.join(' ')).toContain(
        'merged_effective_status_updated_at (nullable string)'
      );
      expect(endpoints.find((item) => item.key === key)?.notes?.join(' ')).toContain('model.release_stage: alpha|beta|public');
    }

    for (const key of [
      'organization.spaces.getSpaces',
      'organization.spaces.getSpace',
      'organization.spaces.createSpace',
      'organization.spaces.findOrCreateSpace',
      'organization.spaces.updateSpace'
    ]) {
      const notes = endpoints.find((item) => item.key === key)?.notes?.join(' ');
      expect(notes).toContain('room_status_updated_at');
      expect(notes).toContain('is_vip');
    }

    const getHistories = endpoints.find((item) => item.key === 'organization.devices.getHistories');
    expect(getHistories?.queryParams).toEqual([
      'status',
      'from',
      'to',
      'device_id',
      'space_id',
      'name',
      'page',
      'per_page'
    ]);
    expect(getHistories?.notes?.join(' ')).toContain('31 days');
    expect(getHistories?.notes?.join(' ')).toContain('has_next_page');

    const getIncidents = endpoints.find((item) => item.key === 'organization.incidents.getIncidents');
    expect(getIncidents?.queryParams).toEqual([
      'from',
      'to',
      'status',
      'priority',
      'title',
      'description',
      'issue',
      'device_model',
      'partner_name',
      'sub_model',
      'space_id',
      'page',
      'per_page',
      'include_suppressed'
    ]);
    expect(getIncidents?.notes?.join(' ')).toContain('maintenance: { scheduled: { suppressed, suppressed_until, announced_at } }');

    const getSpaces = endpoints.find((item) => item.key === 'organization.spaces.getSpaces');
    expect(getSpaces?.queryParams).toEqual([
      'page',
      'per_page',
      'id',
      'name',
      'parent_id',
      'space_type',
      'created_before',
      'created_after',
      'path_includes',
      'room_status',
      'maintenance_scheduled_active',
      'has_maintenance_schedules'
    ]);
    expect(getSpaces?.notes?.join(' ')).toContain('maintenance: { manual: { active, inherited }, scheduled:');
    expect(getSpaces?.notes?.join(' ')).toContain('Any other value returns 400');
    expect(getSpaces?.notes?.join(' ')).toContain('Non-boolean values return 422');

    const getSpace = endpoints.find((item) => item.key === 'organization.spaces.getSpace');
    expect(getSpace?.title).toBe('Get Space');
    expect(getSpace?.pathTemplate).toBe('/core/v1/organization/spaces/:space_id');
    expect(getSpace?.pathParams).toEqual(['space_id']);
    expect(getSpace?.queryParams).toEqual([]);

    const getEdges = endpoints.find((item) => item.key === 'organization.edges.getEdges');
    expect(getEdges?.queryParams).toEqual(['page', 'per_page']);

    const getGroups = endpoints.find((item) => item.key === 'organization.groups.getGroups');
    expect(getGroups?.queryParams).toEqual(['page', 'per_page']);

    const getUsers = endpoints.find((item) => item.key === 'organization.users.getUsers');
    expect(getUsers?.queryParams).toEqual(['page', 'per_page']);
  });

  it('includes organization model discovery endpoint metadata', () => {
    const getModels = endpoints.find((item) => item.key === 'organization.models.getModels');
    expect(getModels).toBeDefined();
    expect(getModels?.method).toBe('GET');
    expect(getModels?.pathTemplate).toBe('/core/v1/organization/models');
    expect(getModels?.pathParams).toEqual([]);
    expect(getModels?.queryParams).toEqual(['page', 'per_page', 'search', 'edge_only']);
    expect(getModels?.authScope).toBe('organization');
    expect(getModels?.bodyType).toBe('none');
    expect(getModels?.hasBody).toBe(false);
    expect(getModels?.sourceFile).toBe('https://docs.xyte.io/reference/get-models');
    expect(getModels?.notes.join('\n')).toContain('next_page');

    const getModel = endpoints.find((item) => item.key === 'organization.models.getModel');
    expect(getModel).toBeDefined();
    expect(getModel?.method).toBe('GET');
    expect(getModel?.pathTemplate).toBe('/core/v1/organization/models/:id');
    expect(getModel?.pathParams).toEqual(['id']);
    expect(getModel?.queryParams).toEqual([]);
    expect(getModel?.sourceFile).toBe('https://docs.xyte.io/reference/get-model');
    expect(getModel?.notes?.join(' ')).toContain('parameters[].name');
    expect(getModel?.notes?.join(' ')).toContain('release_stage: alpha|beta|public on the model and on each commands[] entry');
    expect(getModels?.notes?.join(' ')).toContain('release_stage is the stage, not the published flag');
  });

  it('includes organization note endpoint metadata', () => {
    const createDeviceNote = endpoints.find((item) => item.key === 'organization.notes.createDeviceNote');
    expect(createDeviceNote).toBeDefined();
    expect(createDeviceNote?.method).toBe('POST');
    expect(createDeviceNote?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/notes');
    expect(createDeviceNote?.pathParams).toEqual(['device_id']);
    expect(createDeviceNote?.queryParams).toEqual([]);
    expect(createDeviceNote?.authScope).toBe('organization');
    expect(createDeviceNote?.bodyType).toBe('json');
    expect(createDeviceNote?.hasBody).toBe(true);
    expect(createDeviceNote?.bodyExample).toContain('content');
    expect(createDeviceNote?.sourceFile).toBe('https://docs.xyte.io/reference/create-device-note');

    const createSpaceNote = endpoints.find((item) => item.key === 'organization.notes.createSpaceNote');
    expect(createSpaceNote).toBeDefined();
    expect(createSpaceNote?.method).toBe('POST');
    expect(createSpaceNote?.pathTemplate).toBe('/core/v1/organization/spaces/:space_id/notes');
    expect(createSpaceNote?.pathParams).toEqual(['space_id']);
    expect(createSpaceNote?.bodyType).toBe('json');
    expect(createSpaceNote?.hasBody).toBe(true);
    expect(createSpaceNote?.sourceFile).toBe('https://docs.xyte.io/reference/create-space-note');

    const deleteDeviceNote = endpoints.find((item) => item.key === 'organization.notes.deleteDeviceNote');
    expect(deleteDeviceNote).toBeDefined();
    expect(deleteDeviceNote?.method).toBe('DELETE');
    expect(deleteDeviceNote?.pathTemplate).toBe('/core/v1/organization/devices/:device_id/notes/:id');
    expect(deleteDeviceNote?.pathParams).toEqual(['device_id', 'id']);
    expect(deleteDeviceNote?.bodyType).toBe('none');
    expect(deleteDeviceNote?.hasBody).toBe(false);

    const deleteSpaceNote = endpoints.find((item) => item.key === 'organization.notes.deleteSpaceNote');
    expect(deleteSpaceNote).toBeDefined();
    expect(deleteSpaceNote?.method).toBe('DELETE');
    expect(deleteSpaceNote?.pathTemplate).toBe('/core/v1/organization/spaces/:space_id/notes/:id');
    expect(deleteSpaceNote?.pathParams).toEqual(['space_id', 'id']);
    expect(deleteSpaceNote?.bodyType).toBe('none');
    expect(deleteSpaceNote?.hasBody).toBe(false);

    const paginatedReads = [
      ['organization.notes.getAllDeviceNotes', '/core/v1/organization/devices/notes', []],
      ['organization.notes.getAllSpaceNotes', '/core/v1/organization/spaces/notes', []],
      ['organization.notes.getDeviceNotes', '/core/v1/organization/devices/:device_id/notes', ['device_id']],
      ['organization.notes.getSpaceNotes', '/core/v1/organization/spaces/:space_id/notes', ['space_id']]
    ] as const;

    for (const [key, pathTemplate, pathParams] of paginatedReads) {
      const endpoint = endpoints.find((item) => item.key === key);
      expect(endpoint).toBeDefined();
      expect(endpoint?.method).toBe('GET');
      expect(endpoint?.pathTemplate).toBe(pathTemplate);
      expect(endpoint?.pathParams).toEqual(pathParams);
      expect(endpoint?.queryParams).toEqual(['page', 'per_page']);
      expect(endpoint?.authScope).toBe('organization');
      expect(endpoint?.bodyType).toBe('none');
      expect(endpoint?.hasBody).toBe(false);
      expect(endpoint?.sourceFile).toBe(
        `https://docs.xyte.io/reference/${key
          .split('.')
          .pop()
          ?.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`
      );
    }
  });

  it('includes organization edge startClaim endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.edge.startClaim');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('POST');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/edges/devices/start_claim');
    expect((endpoint as { namespace: string }).namespace).toBe('organization');
    expect((endpoint as { group: string }).group).toBe('edge');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('json');
    expect(endpoint?.hasBody).toBe(true);
    expect(endpoint?.pathParams).toEqual([]);
    expect(endpoint?.queryParams).toEqual([]);
    expect(endpoint?.bodyExample).toContain('proxy_id');
    expect(endpoint?.bodyExample).toContain('device_ip');
    expect(endpoint?.bodyExample).toContain('device_model_id');
    expect(endpoint?.bodyExample).toContain('space_id');
    expect(endpoint?.bodyExample).toContain('mac');
    expect(endpoint?.bodyExample).toContain('sn');
    expect(endpoint?.sourceFile).toBe('https://docs.xyte.io/reference/edgeclaim-device');
  });

  it('includes organization edge getClaimStatus endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.edge.getClaimStatus');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('GET');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/edges/devices/get_claim_status');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('none');
    expect(endpoint?.hasBody).toBe(false);
    expect(endpoint?.pathParams).toEqual([]);
    expect(endpoint?.queryParams).toEqual(['proxy_id', 'device_ip']);
    expect(endpoint?.sourceFile).toBe('https://docs.xyte.io/reference/edgeget-claim-status');
  });

  it('includes organization edge startPing endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.edge.startPing');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('POST');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/edges/devices/start_ping');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('json');
    expect(endpoint?.hasBody).toBe(true);
    expect(endpoint?.pathParams).toEqual([]);
    expect(endpoint?.queryParams).toEqual([]);
    expect(endpoint?.bodyExample).toContain('proxy_id');
    expect(endpoint?.bodyExample).toContain('device_ip');
    expect(endpoint?.sourceFile).toBe('https://docs.xyte.io/reference/edgestart-ping');
  });

  it('includes organization edge getPingStatus endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.edge.getPingStatus');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('GET');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/edges/devices/get_ping_status');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('none');
    expect(endpoint?.hasBody).toBe(false);
    expect(endpoint?.pathParams).toEqual([]);
    expect(endpoint?.queryParams).toEqual(['proxy_id', 'device_ip']);
    expect(endpoint?.sourceFile).toBe('https://docs.xyte.io/reference/edgeget-ping-status');
  });

  it('includes organization edge updateHostname endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.edge.updateHostname');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('POST');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/edges/devices/:device_id/update_hostname');
    expect((endpoint as { namespace: string }).namespace).toBe('organization');
    expect((endpoint as { group: string }).group).toBe('edge');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('json');
    expect(endpoint?.hasBody).toBe(true);
    expect(endpoint?.pathParams).toEqual(['device_id']);
    expect(endpoint?.queryParams).toEqual([]);
    expect(endpoint?.bodyExample).toContain('device_ip');
    expect(endpoint?.bodyExample).toContain('skip_connectivity_check');
    expect(endpoint?.sourceFile).toBe('https://docs.xyte.io/reference/edgeupdate-hostname');
  });

  it('includes organization edge collection endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'organization.edges.getEdges');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('GET');
    expect(endpoint?.pathTemplate).toBe('/core/v1/organization/edges');
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('none');
    expect(endpoint?.hasBody).toBe(false);
    expect(endpoint?.pathParams).toEqual([]);
    expect(endpoint?.queryParams).toEqual(['page', 'per_page']);
  });

  it.each([
    ['organization.edge.startCredentialsCheck', 'POST', '/core/v1/organization/edges/devices/start_credentials_check', [], [], 'json', 'Edges/Devices/Start Credentials Check'],
    ['organization.edge.getCredentialsCheckStatus', 'GET', '/core/v1/organization/edges/devices/get_credentials_check_status', [], ['proxy_id', 'device_ip'], 'none', 'Edges/Devices/Get Credentials Check Status'],
    ['organization.edges.createEdge', 'POST', '/core/v1/organization/edges', [], [], 'json', 'Edges/Create Edge'],
    ['organization.edges.updateEdge', 'PATCH', '/core/v1/organization/edges/:edge_id', ['edge_id'], [], 'json', 'Edges/Update Edge'],
    ['organization.edges.deleteEdge', 'DELETE', '/core/v1/organization/edges/:edge_id', ['edge_id'], ['delete_devices'], 'none', 'Edges/Delete Edge'],
    ['organization.edges.replaceEdge', 'POST', '/core/v1/organization/edges/:edge_id/replace', ['edge_id'], [], 'json', 'Edges/Replace Edge'],
    ['organization.edges.checkEdgeStatus', 'POST', '/core/v1/organization/edges/:edge_id/check_status', ['edge_id'], [], 'none', 'Edges/Check Edge Status'],
    ['organization.edges.moveEdgeDevices', 'POST', '/core/v1/organization/edges/:edge_id/move_devices', ['edge_id'], [], 'json', 'Edges/Move Edge Devices'],
    ['organization.edges.getEdgeDevicesExport', 'GET', '/core/v1/organization/edges/:edge_id/export_devices', ['edge_id'], [], 'none', 'Edges/Get Edge Devices Export'],
    ['organization.edges.importEdgeDevices', 'POST', '/core/v1/organization/edges/:edge_id/import_devices', ['edge_id'], [], 'json', 'Edges/Import Edge Devices'],
    ['organization.asyncTasks.getAsyncTask', 'GET', '/core/v1/organization/async_tasks/:task_id', ['task_id'], [], 'none', 'Async Tasks/Get Async Task']
  ])('includes Edge management endpoint %s', (key, method, pathTemplate, pathParams, queryParams, bodyType, source) => {
    const endpoint = endpoints.find((item) => item.key === key);
    expect(endpoint).toMatchObject({
      namespace: 'organization',
      method,
      base: 'hub',
      pathTemplate,
      pathParams,
      queryParams,
      authScope: 'organization',
      bodyType,
      hasBody: bodyType === 'json',
      sourceFile: `hub Bruno: docs/api/Xyte Public/Xyte Platform API - Documentation/Organization API/${source}.bru`
    });
    expect(endpoint?.notes).toContain('Needs a hub release that serves this endpoint (DEV-8985).');
  });

  it('warns that deleting an Edge can delete its devices', () => {
    const notes = (endpoints.find((item) => item.key === 'organization.edges.deleteEdge')?.notes ?? []).join(' ');
    expect(notes).toContain('only after explicit user approval');
    expect(notes).toContain('422 with the device count');
  });

  it.each([
    ['organization.exports.getExports', '/core/v1/organization/exports', []],
    ['organization.exports.getExport', '/core/v1/organization/exports/:date', ['date']]
  ])('includes organization data export endpoint %s', (key, pathTemplate, pathParams) => {
    const endpoint = endpoints.find((item) => item.key === key);
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('GET');
    expect(endpoint?.pathTemplate).toBe(pathTemplate);
    expect(endpoint?.authScope).toBe('organization');
    expect(endpoint?.bodyType).toBe('none');
    expect(endpoint?.hasBody).toBe(false);
    expect(endpoint?.pathParams).toEqual(pathParams);
    expect(endpoint?.queryParams).toEqual([]);
  });

  it('documents organization data export caveats in notes', () => {
    const list = endpoints.find((item) => item.key === 'organization.exports.getExports');
    const show = endpoints.find((item) => item.key === 'organization.exports.getExport');
    const listNotes = (list?.notes ?? []).join(' ');
    const showNotes = (show?.notes ?? []).join(' ');
    expect(listNotes).toContain('7 most recent');
    expect(listNotes).toContain('server#9941');
    for (const text of ['422', 'pre-signed', 'devices.ndjson.gz', 'state_history.ndjson.gz', 'server#9941']) {
      expect(showNotes).toContain(text);
    }
    expect(list?.sourceFile.startsWith('hub Bruno: docs/api/Xyte Public/')).toBe(true);
    expect(show?.sourceFile.startsWith('hub Bruno: docs/api/Xyte Public/')).toBe(true);
  });

  it('includes organization users and groups endpoint metadata', () => {
    const getUsers = endpoints.find((item) => item.key === 'organization.users.getUsers');
    expect(getUsers).toBeDefined();
    expect(getUsers?.method).toBe('GET');
    expect(getUsers?.pathTemplate).toBe('/core/v1/organization/users');
    expect(getUsers?.bodyType).toBe('none');
    expect(getUsers?.hasBody).toBe(false);

    const createUser = endpoints.find((item) => item.key === 'organization.users.createUser');
    expect(createUser?.method).toBe('POST');
    expect(createUser?.pathTemplate).toBe('/core/v1/organization/users');
    expect(createUser?.bodyType).toBe('json');
    expect(createUser?.hasBody).toBe(true);

    const resendWelcome = endpoints.find((item) => item.key === 'organization.users.resendWelcome');
    expect(resendWelcome?.method).toBe('POST');
    expect(resendWelcome?.pathTemplate).toBe('/core/v1/organization/users/:id/resend_welcome');
    expect(resendWelcome?.bodyType).toBe('none');
    expect(resendWelcome?.hasBody).toBe(false);

    const getGroups = endpoints.find((item) => item.key === 'organization.groups.getGroups');
    expect(getGroups).toBeDefined();
    expect(getGroups?.method).toBe('GET');
    expect(getGroups?.pathTemplate).toBe('/core/v1/organization/groups');
    expect(getGroups?.bodyType).toBe('none');
    expect(getGroups?.hasBody).toBe(false);

    const addUsers = endpoints.find((item) => item.key === 'organization.groups.addUsers');
    expect(addUsers?.method).toBe('POST');
    expect(addUsers?.pathTemplate).toBe('/core/v1/organization/groups/:id/add_users');
    expect(addUsers?.bodyType).toBe('json');
    expect(addUsers?.hasBody).toBe(true);
  });

  it('notes that brand partner keys are read-only on every partner write', () => {
    const writesWithoutNote = endpoints
      .filter((item) => item.authScope === 'partner' && item.method !== 'GET')
      .filter((item) => !item.notes?.includes('Brand partner API keys are read-only (403).'))
      .map((item) => item.key);
    expect(writesWithoutNote).toEqual([]);
  });

  it.each(['partner.orders.getOrders', 'partner.orders.getOrder', 'partner.orders.approveOrder'])(
    'notes the approved_by field on %s',
    (key) => {
      const notes = endpoints.find((item) => item.key === key)?.notes ?? [];
      expect(notes.some((note) => note.includes('approved_by'))).toBe(true);
    }
  );

  it.each([
    'partner.orders.getOrders',
    'partner.orders.getOrder',
    'partner.orders.approveOrder',
    'partner.products.getProducts',
    'partner.products.getProduct'
  ])('notes the store_department field on %s', (key) => {
    const notes = endpoints.find((item) => item.key === key)?.notes ?? [];
    expect(notes.some((note) => note.includes('store_department'))).toBe(true);
  });

  it('notes the source field on partner getCommands', () => {
    const notes = endpoints.find((item) => item.key === 'partner.devices.getCommands')?.notes?.join(' ') ?? '';
    expect(notes).toContain('source (nullable string)');
    for (const value of ['ui', 'api', 'schedule', 'support_ticket', 'ai', 'system']) {
      expect(notes).toContain(`${value} (`);
    }
  });

  it('notes that getStoreSettings returns the store defaults a department can override', () => {
    const notes = endpoints.find((item) => item.key === 'partner.storeSettings.getStoreSettings')?.notes ?? [];
    expect(notes.some((note) => note.includes('store defaults') && note.includes('store_department'))).toBe(true);
  });

  it.each(['partner.payments.getPayments', 'partner.payments.getPayment'])(
    'notes that %s totals are the partner share, not the buyer charge',
    (key) => {
      const notes = endpoints.find((item) => item.key === key)?.notes ?? [];
      expect(notes.some((note) => note.includes("not the buyer's full charge"))).toBe(true);
    }
  );

  it('includes partner organization creation endpoint metadata', () => {
    const endpoint = endpoints.find((item) => item.key === 'partner.organizations.createOrganization');
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe('POST');
    expect(endpoint?.pathTemplate).toBe('/core/v1/partner/organizations');
    expect(endpoint?.authScope).toBe('partner');
    expect(endpoint?.bodyType).toBe('json');
    expect(endpoint?.hasBody).toBe(true);
    expect(endpoint?.pathParams).toEqual([]);
    expect(endpoint?.queryParams).toEqual([]);
  });

  it.each([
    ['partner.organizations.getOrganizations', 'GET', '/core/v1/partner/organizations', [], ['name', 'tag', 'page', 'per_page'], 'none'],
    ['partner.organizationTags.addOrganizationTag', 'POST', '/core/v1/partner/organizations/:organization_id/tags', ['organization_id'], [], 'json'],
    ['partner.organizationTags.removeOrganizationTag', 'DELETE', '/core/v1/partner/organizations/:organization_id/tags/:tag_id', ['organization_id', 'tag_id'], [], 'none'],
    ['partner.organizationTags.getOrganizationTags', 'GET', '/core/v1/partner/organization_tags', [], ['page', 'per_page'], 'none'],
    ['partner.coupons.createCoupon', 'POST', '/core/v1/partner/coupons', [], [], 'json'],
    ['partner.coupons.getCoupons', 'GET', '/core/v1/partner/coupons', [], ['page', 'per_page'], 'none'],
    ['partner.coupons.updateCoupon', 'PATCH', '/core/v1/partner/coupons/:id', ['id'], [], 'json'],
    ['partner.coupons.deleteCoupon', 'DELETE', '/core/v1/partner/coupons/:id', ['id'], [], 'none'],
    ['partner.storeListings.getStoreListings', 'GET', '/core/v1/partner/store_listings', [], ['page', 'per_page'], 'none'],
    ['partner.orders.getOrders', 'GET', '/core/v1/partner/orders', [], ['page', 'per_page', 'created_from', 'created_to', 'organization_id', 'fulfillment_status', 'payment_status', 'pending_approval', 'coupon_id', 'short_id', 'reference_id', 'include_renewals'], 'none'],
    ['partner.orders.getOrder', 'GET', '/core/v1/partner/orders/:order_id', ['order_id'], [], 'none'],
    ['partner.orders.approveOrder', 'POST', '/core/v1/partner/orders/:order_id/approve', ['order_id'], [], 'json'],
    ['partner.payments.getPayments', 'GET', '/core/v1/partner/payments', [], ['page', 'per_page', 'created_from', 'created_to', 'organization_id', 'status'], 'none'],
    ['partner.payments.getPayment', 'GET', '/core/v1/partner/payments/:payment_id', ['payment_id'], [], 'none'],
    ['partner.subscriptions.getSubscriptions', 'GET', '/core/v1/partner/subscriptions', [], ['page', 'per_page', 'status', 'organization_id', 'next_charge_from', 'next_charge_to'], 'none'],
    ['partner.subscriptions.getSubscription', 'GET', '/core/v1/partner/subscriptions/:subscription_id', ['subscription_id'], [], 'none'],
    ['partner.subscriptions.getSubscriptionInvoiceItems', 'GET', '/core/v1/partner/subscriptions/:subscription_id/invoice_items', ['subscription_id'], ['page', 'per_page'], 'none'],
    ['partner.products.getProducts', 'GET', '/core/v1/partner/products', [], ['page', 'per_page', 'archived', 'type'], 'none'],
    ['partner.products.getProduct', 'GET', '/core/v1/partner/products/:product_id', ['product_id'], [], 'none'],
    ['partner.soldProducts.getSoldProducts', 'GET', '/core/v1/partner/sold_products', [], ['page', 'per_page', 'organization_id', 'order_id', 'product_id', 'redeemed'], 'none'],
    ['partner.soldProducts.getSoldProduct', 'GET', '/core/v1/partner/sold_products/:sold_product_id', ['sold_product_id'], [], 'none'],
    ['partner.storeListings.getStoreListing', 'GET', '/core/v1/partner/store_listings/:store_listing_id', ['store_listing_id'], [], 'none'],
    ['partner.storeSettings.getStoreSettings', 'GET', '/core/v1/partner/store_settings', [], [], 'none'],
    ['partner.organizationTags.updateOrganizationTag', 'PATCH', '/core/v1/partner/organizations/:organization_id/tags/:tag_id', ['organization_id', 'tag_id'], [], 'json']
  ])('includes partner store endpoint %s', (key, method, pathTemplate, pathParams, queryParams, bodyType) => {
    const endpoint = endpoints.find((item) => item.key === key);
    expect(endpoint).toBeDefined();
    expect(endpoint?.method).toBe(method);
    expect(endpoint?.pathTemplate).toBe(pathTemplate);
    expect(endpoint?.pathParams).toEqual(pathParams);
    expect(endpoint?.queryParams).toEqual(queryParams);
    expect(endpoint?.authScope).toBe('partner');
    expect(endpoint?.base).toBe('hub');
    expect(endpoint?.bodyType).toBe(bodyType);
    expect(endpoint?.hasBody).toBe(bodyType === 'json');
  });

  it('maps both removeOrganizationTag path params to utility action columns', () => {
    const profile = listUtilityActionProfiles().find((item) => item.actionKey === 'partner.organizationTags.removeOrganizationTag');
    expect(profile?.headers).toEqual(['organization_id', 'tag_id', 'query_json', 'body_json']);
  });

  it('keeps every bodyExample valid JSON and every path param in its template', () => {
    for (const endpoint of endpoints) {
      if (endpoint.bodyExample) {
        expect(() => JSON.parse(endpoint.bodyExample as string), endpoint.key).not.toThrow();
      }
      const templateParams = [...endpoint.pathTemplate.matchAll(/:([a-z_]+)/g)].map((match) => match[1]);
      expect(templateParams, endpoint.key).toEqual(endpoint.pathParams);
    }
  });
});
