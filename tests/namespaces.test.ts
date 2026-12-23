import { describe, expect, it, vi } from 'vitest';

import { listEndpoints } from '../src/client/catalog';
import { createOrganizationNamespace } from '../src/client/namespaces/organization';
import { createPartnerNamespace } from '../src/client/namespaces/partner';

describe('namespace endpoint mappings', () => {
  it.each([
    ['organization', createOrganizationNamespace],
    ['partner', createPartnerNamespace]
  ] as const)('maps every %s catalog key to exactly one client method', async (namespace, create) => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const methods = Object.values(create(call)) as Array<(args?: unknown) => Promise<unknown>>;

    for (const method of methods) {
      await method();
    }

    const calledKeys = call.mock.calls.map(([key]) => key as string);
    expect(new Set(calledKeys).size).toBe(calledKeys.length);
    expect([...calledKeys].sort()).toEqual(listEndpoints(namespace).map((endpoint) => endpoint.key).sort());
  });

  it('maps partner.getDevices to partner.devices.getDevices', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const partner = createPartnerNamespace(call);

    await partner.getDevices({ query: { page: 1 } });

    expect(call).toHaveBeenCalledWith('partner.devices.getDevices', {
      query: { page: 1 }
    });
  });

  it('maps organization.closeIncident to organization.incidents.closeIncident', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.closeIncident({ path: { incident_id: 'inc-1' } });

    expect(call).toHaveBeenCalledWith('organization.incidents.closeIncident', {
      path: { incident_id: 'inc-1' }
    });
  });

  it('maps organization.updateDevice to organization.devices.updateDevice', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.updateDevice({ path: { device_id: 'dev-1' }, body: { nickname: 'Lab Unit' } });

    expect(call).toHaveBeenCalledWith('organization.devices.updateDevice', {
      path: { device_id: 'dev-1' },
      body: { nickname: 'Lab Unit' }
    });
  });

  it('maps organization.moveDevice to organization.devices.moveDevice', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.moveDevice({ path: { device_id: 'dev-1' }, body: { space_id: 99592 } });

    expect(call).toHaveBeenCalledWith('organization.devices.moveDevice', {
      path: { device_id: 'dev-1' },
      body: { space_id: 99592 }
    });
  });

  it('maps organization merge and split device methods', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.mergeDevice({
      path: { device_id: 'primary-1' },
      body: { with_device_ids: ['shadow-1'] }
    });
    await organization.splitDevice({
      path: { device_id: 'primary-1' },
      body: { shadow_device_id: 'shadow-1' }
    });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.devices.mergeDevice', {
      path: { device_id: 'primary-1' },
      body: { with_device_ids: ['shadow-1'] }
    });
    expect(call).toHaveBeenNthCalledWith(2, 'organization.devices.splitDevice', {
      path: { device_id: 'primary-1' },
      body: { shadow_device_id: 'shadow-1' }
    });
  });

  it('maps new organization device incident controls', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.suspendIncidents({ path: { device_id: 'dev-1' } });
    await organization.resumeIncidents({ path: { device_id: 'dev-1' } });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.devices.suspendIncidents', {
      path: { device_id: 'dev-1' }
    });
    expect(call).toHaveBeenNthCalledWith(2, 'organization.devices.resumeIncidents', {
      path: { device_id: 'dev-1' }
    });
  });

  it('maps organization maintenance schedule endpoints', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.getMaintenanceSchedules({ query: { space_id: 17517, active: true } });
    await organization.getSpaceMaintenanceSchedules({ path: { space_id: 17517 } });
    await organization.createMaintenanceSchedule({
      path: { space_id: 17517 },
      body: { days: ['mon'], start: '02:00', end: '06:00' }
    });
    await organization.updateMaintenanceSchedule({ path: { id: 'sched-1' }, body: { enabled: false } });
    await organization.deleteMaintenanceSchedule({ path: { id: 'sched-1' } });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.maintenanceSchedules.getMaintenanceSchedules', {
      query: { space_id: 17517, active: true }
    });
    expect(call).toHaveBeenNthCalledWith(2, 'organization.maintenanceSchedules.getSpaceMaintenanceSchedules', {
      path: { space_id: 17517 }
    });
    expect(call).toHaveBeenNthCalledWith(3, 'organization.maintenanceSchedules.createMaintenanceSchedule', {
      path: { space_id: 17517 },
      body: { days: ['mon'], start: '02:00', end: '06:00' }
    });
    expect(call).toHaveBeenNthCalledWith(4, 'organization.maintenanceSchedules.updateMaintenanceSchedule', {
      path: { id: 'sched-1' },
      body: { enabled: false }
    });
    expect(call).toHaveBeenNthCalledWith(5, 'organization.maintenanceSchedules.deleteMaintenanceSchedule', {
      path: { id: 'sched-1' }
    });
  });

  it('maps organization.getDeviceDetailsHistory to its catalog key', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.getDeviceDetailsHistory({ path: { device_id: 'dev-1' } });

    expect(call).toHaveBeenCalledWith('organization.devices.getDeviceDetailsHistory', {
      path: { device_id: 'dev-1' }
    });
  });

  it('maps organization.startEdgeClaim to organization.edge.startClaim', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.startEdgeClaim({
      body: {
        proxy_id: 'proxy-1',
        device_ip: '192.168.1.100',
        device_model_id: 'model-1',
        space_id: 10000
      }
    });

    expect(call).toHaveBeenCalledWith('organization.edge.startClaim', {
      body: {
        proxy_id: 'proxy-1',
        device_ip: '192.168.1.100',
        device_model_id: 'model-1',
        space_id: 10000
      }
    });
  });

  it('maps organization model discovery methods', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.getModels({ query: { edge_only: true, page: 1, per_page: 100 } });
    await organization.getModel({ path: { id: 'model-1' } });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.models.getModels', {
      query: { edge_only: true, page: 1, per_page: 100 }
    });
    expect(call).toHaveBeenNthCalledWith(2, 'organization.models.getModel', {
      path: { id: 'model-1' }
    });
  });

  it('maps organization.getEdgeClaimStatus to organization.edge.getClaimStatus', async () => {
    const call = vi.fn().mockResolvedValue({ result: 'pending' });
    const organization = createOrganizationNamespace(call);

    await organization.getEdgeClaimStatus({
      query: { proxy_id: 'proxy-1', device_ip: '192.168.1.100' }
    });

    expect(call).toHaveBeenCalledWith('organization.edge.getClaimStatus', {
      query: { proxy_id: 'proxy-1', device_ip: '192.168.1.100' }
    });
  });

  it('maps organization.startEdgePing to organization.edge.startPing', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.startEdgePing({
      body: { proxy_id: 'proxy-1', device_ip: '192.168.1.100' }
    });

    expect(call).toHaveBeenCalledWith('organization.edge.startPing', {
      body: { proxy_id: 'proxy-1', device_ip: '192.168.1.100' }
    });
  });

  it('maps organization.getEdgePingStatus to organization.edge.getPingStatus', async () => {
    const call = vi.fn().mockResolvedValue({ status: 'pending' });
    const organization = createOrganizationNamespace(call);

    await organization.getEdgePingStatus({
      query: { proxy_id: 'proxy-1', device_ip: '192.168.1.100' }
    });

    expect(call).toHaveBeenCalledWith('organization.edge.getPingStatus', {
      query: { proxy_id: 'proxy-1', device_ip: '192.168.1.100' }
    });
  });

  it('maps organization.updateEdgeHostname to organization.edge.updateHostname', async () => {
    const call = vi.fn().mockResolvedValue({ success: true });
    const organization = createOrganizationNamespace(call);

    await organization.updateEdgeHostname({
      path: { device_id: 'dev-1' },
      body: { device_ip: '192.168.1.100', skip_connectivity_check: false }
    });

    expect(call).toHaveBeenCalledWith('organization.edge.updateHostname', {
      path: { device_id: 'dev-1' },
      body: { device_ip: '192.168.1.100', skip_connectivity_check: false }
    });
  });

  it.each([
    ['createEdge', 'organization.edges.createEdge'],
    ['updateEdge', 'organization.edges.updateEdge'],
    ['deleteEdge', 'organization.edges.deleteEdge'],
    ['replaceEdge', 'organization.edges.replaceEdge'],
    ['checkEdgeStatus', 'organization.edges.checkEdgeStatus'],
    ['moveEdgeDevices', 'organization.edges.moveEdgeDevices'],
    ['getEdgeDevicesExport', 'organization.edges.getEdgeDevicesExport'],
    ['importEdgeDevices', 'organization.edges.importEdgeDevices'],
    ['getAsyncTask', 'organization.asyncTasks.getAsyncTask'],
    ['startEdgeCredentialsCheck', 'organization.edge.startCredentialsCheck'],
    ['getEdgeCredentialsCheckStatus', 'organization.edge.getCredentialsCheckStatus']
  ] as const)('maps organization.%s to %s', async (method, key) => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const args = { path: { edge_id: 'edge-1' } };

    await createOrganizationNamespace(call)[method](args);

    expect(call).toHaveBeenCalledExactlyOnceWith(key, args);
  });

  it('maps organization.getEdges to organization.edges.getEdges', async () => {
    const call = vi.fn().mockResolvedValue({ items: [] });
    const organization = createOrganizationNamespace(call);

    await organization.getEdges({ query: { page: 1, per_page: 50 } });

    expect(call).toHaveBeenCalledWith('organization.edges.getEdges', {
      query: { page: 1, per_page: 50 }
    });
  });

  it('maps organization data export methods to their endpoint keys', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.getExports({});
    await organization.getExport({ path: { date: '2026-11-22' } });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.exports.getExports', {});
    expect(call).toHaveBeenNthCalledWith(2, 'organization.exports.getExport', { path: { date: '2026-11-22' } });
  });

  it('maps organization users and groups to their endpoint keys', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.getUsers({ query: { page: 1 } });
    await organization.createUser({ body: { email: 'jane@example.com', name: 'Jane Doe' } });
    await organization.getUser({ path: { id: 'user-1' } });
    await organization.deactivateUser({ path: { id: 'user-1' } });
    await organization.resendWelcome({ path: { id: 'user-1' } });
    await organization.getGroups({ query: { page: 1 } });
    await organization.createGroup({ body: { name: 'Support' } });
    await organization.getGroup({ path: { id: 'group-1' } });
    await organization.updateGroup({ path: { id: 'group-1' }, body: { name: 'Field Support' } });
    await organization.addUsers({ path: { id: 'group-1' }, body: { user_ids: ['user-1'] } });
    await organization.addExternalUser({
      path: { id: 'group-1' },
      body: { email: 'partner@example.com' }
    });
    await organization.removeUsers({ path: { id: 'group-1' }, body: { user_ids: ['user-1'] } });
    await organization.deleteGroup({ path: { id: 'group-1' } });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.users.getUsers', { query: { page: 1 } });
    expect(call).toHaveBeenNthCalledWith(2, 'organization.users.createUser', {
      body: { email: 'jane@example.com', name: 'Jane Doe' }
    });
    expect(call).toHaveBeenNthCalledWith(3, 'organization.users.getUser', { path: { id: 'user-1' } });
    expect(call).toHaveBeenNthCalledWith(4, 'organization.users.deactivateUser', { path: { id: 'user-1' } });
    expect(call).toHaveBeenNthCalledWith(5, 'organization.users.resendWelcome', { path: { id: 'user-1' } });
    expect(call).toHaveBeenNthCalledWith(6, 'organization.groups.getGroups', { query: { page: 1 } });
    expect(call).toHaveBeenNthCalledWith(7, 'organization.groups.createGroup', { body: { name: 'Support' } });
    expect(call).toHaveBeenNthCalledWith(8, 'organization.groups.getGroup', { path: { id: 'group-1' } });
    expect(call).toHaveBeenNthCalledWith(9, 'organization.groups.updateGroup', {
      path: { id: 'group-1' },
      body: { name: 'Field Support' }
    });
    expect(call).toHaveBeenNthCalledWith(10, 'organization.groups.addUsers', {
      path: { id: 'group-1' },
      body: { user_ids: ['user-1'] }
    });
    expect(call).toHaveBeenNthCalledWith(11, 'organization.groups.addExternalUser', {
      path: { id: 'group-1' },
      body: { email: 'partner@example.com' }
    });
    expect(call).toHaveBeenNthCalledWith(12, 'organization.groups.removeUsers', {
      path: { id: 'group-1' },
      body: { user_ids: ['user-1'] }
    });
    expect(call).toHaveBeenNthCalledWith(13, 'organization.groups.deleteGroup', { path: { id: 'group-1' } });
  });

  it('maps organization note methods to their endpoint keys', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const organization = createOrganizationNamespace(call);

    await organization.createDeviceNote({
      path: { device_id: 'dev-1' },
      body: { content: 'Rack service note' }
    });
    await organization.createSpaceNote({
      path: { space_id: 123 },
      body: { content: 'Room access note' }
    });
    await organization.deleteDeviceNote({ path: { device_id: 'dev-1', id: 'note-1' } });
    await organization.deleteSpaceNote({ path: { space_id: 123, id: 'note-2' } });
    await organization.getAllDeviceNotes({ query: { page: 1, per_page: 100 } });
    await organization.getAllSpaceNotes({ query: { page: 2, per_page: 50 } });
    await organization.getDeviceNotes({ path: { device_id: 'dev-1' }, query: { page: 1 } });
    await organization.getSpaceNotes({ path: { space_id: 123 }, query: { page: 1 } });

    expect(call).toHaveBeenNthCalledWith(1, 'organization.notes.createDeviceNote', {
      path: { device_id: 'dev-1' },
      body: { content: 'Rack service note' }
    });
    expect(call).toHaveBeenNthCalledWith(2, 'organization.notes.createSpaceNote', {
      path: { space_id: 123 },
      body: { content: 'Room access note' }
    });
    expect(call).toHaveBeenNthCalledWith(3, 'organization.notes.deleteDeviceNote', {
      path: { device_id: 'dev-1', id: 'note-1' }
    });
    expect(call).toHaveBeenNthCalledWith(4, 'organization.notes.deleteSpaceNote', {
      path: { space_id: 123, id: 'note-2' }
    });
    expect(call).toHaveBeenNthCalledWith(5, 'organization.notes.getAllDeviceNotes', {
      query: { page: 1, per_page: 100 }
    });
    expect(call).toHaveBeenNthCalledWith(6, 'organization.notes.getAllSpaceNotes', {
      query: { page: 2, per_page: 50 }
    });
    expect(call).toHaveBeenNthCalledWith(7, 'organization.notes.getDeviceNotes', {
      path: { device_id: 'dev-1' },
      query: { page: 1 }
    });
    expect(call).toHaveBeenNthCalledWith(8, 'organization.notes.getSpaceNotes', {
      path: { space_id: 123 },
      query: { page: 1 }
    });
  });

  it('maps partner.createOrganization to partner.organizations.createOrganization', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const partner = createPartnerNamespace(call);

    await partner.createOrganization({ body: { name: 'Acme HQ' } });

    expect(call).toHaveBeenCalledWith('partner.organizations.createOrganization', {
      body: { name: 'Acme HQ' }
    });
  });

  it('maps partner coupon, tag and store methods to catalog keys', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const partner = createPartnerNamespace(call);
    const cases: Array<[keyof typeof partner, string]> = [
      ['getOrganizations', 'partner.organizations.getOrganizations'],
      ['addOrganizationTag', 'partner.organizationTags.addOrganizationTag'],
      ['removeOrganizationTag', 'partner.organizationTags.removeOrganizationTag'],
      ['getOrganizationTags', 'partner.organizationTags.getOrganizationTags'],
      ['createCoupon', 'partner.coupons.createCoupon'],
      ['getCoupons', 'partner.coupons.getCoupons'],
      ['updateCoupon', 'partner.coupons.updateCoupon'],
      ['deleteCoupon', 'partner.coupons.deleteCoupon'],
      ['getStoreListings', 'partner.storeListings.getStoreListings'],
      ['getOrders', 'partner.orders.getOrders'],
      ['getOrder', 'partner.orders.getOrder'],
      ['approveOrder', 'partner.orders.approveOrder'],
      ['getPayments', 'partner.payments.getPayments'],
      ['getPayment', 'partner.payments.getPayment'],
      ['getSubscriptions', 'partner.subscriptions.getSubscriptions'],
      ['getSubscription', 'partner.subscriptions.getSubscription'],
      ['getSubscriptionInvoiceItems', 'partner.subscriptions.getSubscriptionInvoiceItems'],
      ['getProducts', 'partner.products.getProducts'],
      ['getProduct', 'partner.products.getProduct'],
      ['getSoldProducts', 'partner.soldProducts.getSoldProducts'],
      ['getSoldProduct', 'partner.soldProducts.getSoldProduct'],
      ['getStoreListing', 'partner.storeListings.getStoreListing'],
      ['getStoreSettings', 'partner.storeSettings.getStoreSettings'],
      ['updateOrganizationTag', 'partner.organizationTags.updateOrganizationTag']
    ];

    for (const [method, key] of cases) {
      await partner[method]({ query: { page: 1 } });
      expect(call).toHaveBeenLastCalledWith(key, { query: { page: 1 } });
    }
  });

  it('calls every partner catalog key from some partner namespace method', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true });
    const partner = createPartnerNamespace(call);
    for (const method of Object.values(partner)) {
      await method({});
    }
    const calledKeys = new Set(call.mock.calls.map(([key]) => key));

    const catalogKeys = listEndpoints('partner').map((endpoint) => endpoint.key);
    expect(catalogKeys.length).toBeGreaterThan(0);
    expect(catalogKeys.filter((key) => !calledKeys.has(key))).toEqual([]);
  });
});
