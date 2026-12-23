import type { PublicEndpointSpec } from './endpoints';
import type { HttpTransport } from '../http/transport';
import type { SecretStore, ProfileStore } from './stores';

export interface XyteClientOptions {
  tenantId?: string;
  hubBaseUrl?: string;
  entryBaseUrl?: string;
  timeoutMs?: number;
  retryAttempts?: number;
  retryBackoffMs?: number;
  auth?: {
    organization?: string;
    partner?: string;
  };
  profileStore?: ProfileStore;
  secretStore?: SecretStore;
  transport?: HttpTransport;
}

export interface XyteCallArgs {
  requestId?: string;
  signal?: AbortSignal;
  path?: Record<string, string | number>;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  tenantId?: string;
}

export interface XyteCallResult<T = unknown> {
  status: number;
  headers: Record<string, string>;
  data: T;
  durationMs: number;
  retryCount: number;
  attempts: number;
}

export type NamespaceCall = (args?: XyteCallArgs) => Promise<unknown>;

export interface OrganizationNamespace {
  closeIncident: NamespaceCall;
  cancelCommand: NamespaceCall;
  getCommands: NamespaceCall;
  sendCommand: NamespaceCall;
  claimDevice: NamespaceCall;
  moveDevice: NamespaceCall;
  mergeDevice: NamespaceCall;
  splitDevice: NamespaceCall;
  suspendIncidents: NamespaceCall;
  resumeIncidents: NamespaceCall;
  updateDevice: NamespaceCall;
  deleteDevice: NamespaceCall;
  getDevice: NamespaceCall;
  getDeviceDetailsHistory: NamespaceCall;
  getDevices: NamespaceCall;
  getHistories: NamespaceCall;
  getEdges: NamespaceCall;
  createEdge: NamespaceCall;
  updateEdge: NamespaceCall;
  deleteEdge: NamespaceCall;
  replaceEdge: NamespaceCall;
  checkEdgeStatus: NamespaceCall;
  moveEdgeDevices: NamespaceCall;
  getEdgeDevicesExport: NamespaceCall;
  importEdgeDevices: NamespaceCall;
  getAsyncTask: NamespaceCall;
  getExports: NamespaceCall;
  getExport: NamespaceCall;
  getOrganizationInfo: NamespaceCall;
  addExternalUser: NamespaceCall;
  addUsers: NamespaceCall;
  createGroup: NamespaceCall;
  deleteGroup: NamespaceCall;
  getGroup: NamespaceCall;
  getGroups: NamespaceCall;
  removeUsers: NamespaceCall;
  updateGroup: NamespaceCall;
  getIncidents: NamespaceCall;
  getMaintenanceSchedules: NamespaceCall;
  getSpaceMaintenanceSchedules: NamespaceCall;
  createMaintenanceSchedule: NamespaceCall;
  updateMaintenanceSchedule: NamespaceCall;
  deleteMaintenanceSchedule: NamespaceCall;
  getModel: NamespaceCall;
  getModels: NamespaceCall;
  createDeviceNote: NamespaceCall;
  createSpaceNote: NamespaceCall;
  deleteDeviceNote: NamespaceCall;
  deleteSpaceNote: NamespaceCall;
  getAllDeviceNotes: NamespaceCall;
  getAllSpaceNotes: NamespaceCall;
  getDeviceNotes: NamespaceCall;
  getSpaceNotes: NamespaceCall;
  createSpace: NamespaceCall;
  deleteSpace: NamespaceCall;
  findOrCreateSpace: NamespaceCall;
  getSpace: NamespaceCall;
  getSpaces: NamespaceCall;
  updateSpace: NamespaceCall;
  getTicket: NamespaceCall;
  getTickets: NamespaceCall;
  markResolved: NamespaceCall;
  sendMessage: NamespaceCall;
  updateTicket: NamespaceCall;
  startEdgeClaim: NamespaceCall;
  getEdgeClaimStatus: NamespaceCall;
  startEdgePing: NamespaceCall;
  getEdgePingStatus: NamespaceCall;
  updateEdgeHostname: NamespaceCall;
  startEdgeCredentialsCheck: NamespaceCall;
  getEdgeCredentialsCheckStatus: NamespaceCall;
  createUser: NamespaceCall;
  deactivateUser: NamespaceCall;
  getUser: NamespaceCall;
  getUsers: NamespaceCall;
  resendWelcome: NamespaceCall;
}

export interface PartnerNamespace {
  deleteDevice: NamespaceCall;
  getCommands: NamespaceCall;
  getConfiguration: NamespaceCall;
  getDeviceInfo: NamespaceCall;
  getDevices: NamespaceCall;
  getStateHistory: NamespaceCall;
  getStateHistoryMultiDevices: NamespaceCall;
  getTelemetries: NamespaceCall;
  createOrganization: NamespaceCall;
  getOrganizations: NamespaceCall;
  addOrganizationTag: NamespaceCall;
  removeOrganizationTag: NamespaceCall;
  updateOrganizationTag: NamespaceCall;
  getOrganizationTags: NamespaceCall;
  createCoupon: NamespaceCall;
  getCoupons: NamespaceCall;
  updateCoupon: NamespaceCall;
  deleteCoupon: NamespaceCall;
  getStoreListings: NamespaceCall;
  getStoreListing: NamespaceCall;
  getStoreSettings: NamespaceCall;
  getOrders: NamespaceCall;
  getOrder: NamespaceCall;
  approveOrder: NamespaceCall;
  getPayments: NamespaceCall;
  getPayment: NamespaceCall;
  getSubscriptions: NamespaceCall;
  getSubscription: NamespaceCall;
  getSubscriptionInvoiceItems: NamespaceCall;
  getProducts: NamespaceCall;
  getProduct: NamespaceCall;
  getSoldProducts: NamespaceCall;
  getSoldProduct: NamespaceCall;
  addComment: NamespaceCall;
  closeTicket: NamespaceCall;
  getTicket: NamespaceCall;
  getTickets: NamespaceCall;
  updateTicket: NamespaceCall;
}

export interface XyteClient {
  organization: OrganizationNamespace;
  partner: PartnerNamespace;
  call<T = unknown>(endpointKey: string, args?: XyteCallArgs): Promise<T>;
  callWithMeta<T = unknown>(endpointKey: string, args?: XyteCallArgs): Promise<XyteCallResult<T>>;
  describeEndpoint(key: string): PublicEndpointSpec;
  listEndpoints(): PublicEndpointSpec[];
  listTenantEndpoints(tenantId: string): Promise<PublicEndpointSpec[]>;
}
