# Endpoint Usage Reference (CLI + Headless Agents)

Use this file for deterministic endpoint operations with `xyte-cli api call`.

## Discovery Sequence

1. List available endpoint keys:

```bash
xyte-cli api endpoints list
```

2. Inspect one endpoint contract before calling:

```bash
xyte-cli api endpoints describe <endpoint-key>
```

3. Call with explicit tenant and structured params:

```bash
xyte-cli api call <endpoint-key> \
  --tenant <tenant-id> \
  --output-mode envelope \
  --path-json '{"id":"..."}' \
  --query-json '{"page":1}' \
  --body-json '{"field":"value"}'
```

## Method Behavior

| Method | Operator expectation |
| --- | --- |
| `GET`, `HEAD`, `OPTIONS` | Read-only request |
| `POST`, `PUT`, `PATCH` | Execute only after explicit user approval |
| `DELETE` | Execute only after explicit user approval |

## Filters And Pagination Matrix (From Spec)

Derived from the bundled public endpoint spec.

| Endpoint Key | Query Fields | Pagination Fields | Notes |
| --- | --- | --- | --- |
| `organization.spaces.getSpaces` | `page`, `per_page`, `id`, `name`, `parent_id`, `space_type`, `created_before`, `created_after`, `path_includes`, `room_status`, `maintenance_scheduled_active`, `has_maintenance_schedules` | `page`, `per_page` | Main listing endpoint with server-side filtering. `maintenance_scheduled_active` / `has_maintenance_schedules` are booleans (a scheduled window covers the space now / an enabled schedule is set on it or an ancestor; non-boolean values return 422). `room_status` is one of `no_devices`, `maintenance_mode`, `error`, `warning`, `unknown`, `healthy` (case-insensitive; other values return 400). Each space carries `maintenance: {manual, scheduled}`, `room_status`, `room_status_updated_at` and `is_vip` (a space with child spaces has `room_status` `null` and normally `room_status_updated_at` `null` and `is_vip` `false`). Continue while `next_page` is set; `per_page` max 100 |
| `organization.devices.getDevices` | `page`, `per_page`, `space_id`, `name`, `status`, `effective_status`, `model_id`, `connection_method`, `connector_id`, `host_address` | `page`, `per_page` | Filters combine with AND; `name` is a case-insensitive substring; `status` (online/offline/unavailable/error) and `effective_status` (ok/warning/error/offline/disconnected/never_seen) take a comma-separated list and can trail the live `status` by up to a minute; `connection_method` is native/c2c/edge; `model_id`/`connector_id` are UUIDs (`connector_id` = a device's `connector.id`); `host_address` is an exact, case-insensitive match on the device's `host_address` (IP or hostname, surrounding spaces ignored, so `10.0.0.1` does not match `10.0.0.10`; blank = no filter; it takes a single value and is never rejected, so a list or non-matching value returns an empty page). Unknown params and invalid values return 422. Continue while `next_page` is set. Each device carries `connector: {type, id, name}` and `merged_effective_status_updated_at` (nullable ISO 8601: when `merged_effective_status` last changed, as recorded by the hub up to about a minute late; null until its first change after the field was added), and `model.release_stage` (`alpha`/`beta`/`public`; legacy `model.beta` is true only for `beta`) |
| `organization.devices.getHistories` | `status`, `from`, `to`, `device_id`, `space_id`, `name`, `page`, `per_page` | `page`, `per_page` | Filtered history lookup. `from`/`to` window must not exceed 31 days (422 otherwise); defaults: `from` = 1 week ago, `to` = now, applied independently — send both. `status` filters the device's *current* status. |
| `organization.commands.getCommands` | `status`, `page`, `per_page` | `page`, `per_page` | Command history pagination and status filter. Oldest first (`created_at`, then `id`); a command deleted while you page, or one whose status changes under a `status` filter, shifts later pages |
| `organization.incidents.getIncidents` | `from`, `to`, `status`, `priority`, `title`, `description`, `issue`, `device_model`, `partner_name`, `sub_model`, `space_id`, `page`, `per_page`, `include_suppressed` | `page`, `per_page` | Incident filtering matrix. Use integer `from` and `to`; for reliable active-incident fetches use both (`from=0`, `to=<now>`). Incidents suppressed by a scheduled maintenance window are left out unless `include_suppressed=true`. |
| `organization.maintenanceSchedules.getMaintenanceSchedules` | `page`, `per_page`, `space_id`, `enabled`, `active` | `page`, `per_page` | Recurring maintenance windows, oldest first; `per_page` max 100; continue while `next_page` is set. `space_id` = schedules set on that space only; use `getSpaceMaintenanceSchedules` (path `space_id`) for own + inherited + effective coverage |
| `organization.notes.getAllDeviceNotes` | `page`, `per_page` | `page`, `per_page` | Paginated notes across all devices |
| `organization.notes.getAllSpaceNotes` | `page`, `per_page` | `page`, `per_page` | Paginated notes across all spaces |
| `organization.notes.getDeviceNotes` | `page`, `per_page` | `page`, `per_page` | Paginated notes for one device; path `device_id` |
| `organization.notes.getSpaceNotes` | `page`, `per_page` | `page`, `per_page` | Paginated notes for one space; path `space_id` |
| `organization.edges.getEdges` | `page`, `per_page` | `page`, `per_page` | Paginated Edge records. `id` is what other endpoints take as `edge_id` or `proxy_id`; `name` is the Edge ID the agent reports |
| `organization.groups.getGroups` | `page`, `per_page` | `page`, `per_page` | Paginated team access groups |
| `organization.users.getUsers` | `page`, `per_page` | `page`, `per_page` | Paginated active users |
| `organization.models.getModels` | `page`, `per_page`, `search`, `edge_only` | `page`, `per_page` | Use `edge_only=true` for Edge model discovery and custom parameter labels. Items carry `release_stage` (`alpha`/`beta`/`public`): published models from visible partners, plus beta models with beta access and, for lab organizations, the vendor's own unpublished models; `release_stage` is the stage, not the published flag |
| `partner.organizations.getOrganizations` | `name`, `tag`, `page`, `per_page` | `page`, `per_page` | `name` is a case-insensitive substring; `tag` is an exact partner tag name, case-insensitive. `per_page` 1-500, default 100 (422 otherwise) |
| `partner.organizationTags.getOrganizationTags` | `page`, `per_page` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise) |
| `partner.coupons.getCoupons` | `page`, `per_page` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first |
| `partner.storeListings.getStoreListings` | `page`, `per_page` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise) |
| `partner.orders.getOrders` | `page`, `per_page`, `created_from`, `created_to`, `organization_id`, `fulfillment_status`, `payment_status`, `pending_approval`, `coupon_id`, `short_id`, `reference_id`, `include_renewals` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first. `created_from` inclusive, `created_to` exclusive; both need a time-zone offset (`Z` or `+hh:mm`), 422 otherwise. `pending_approval=true` lists orders waiting for `approveOrder`; `include_renewals` defaults to `false` (first purchases only). Each order has `approved_by`: `{type: api_key, name}`, `{type: user, id, name}` or `null`, and `store_department`: `{id, name}` of the department it was placed in (it overrides only the settings it sets; tax and branding come from the store), or `null` (store's own settings) |
| `partner.payments.getPayments` | `page`, `per_page`, `created_from`, `created_to`, `organization_id`, `status` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first. `created_from` inclusive, `created_to` exclusive; both need a time-zone offset (`Z` or `+hh:mm`), 422 otherwise. Offline payments are not listed. Totals are your share of the payment, not the buyer's full charge |
| `partner.subscriptions.getSubscriptions` | `page`, `per_page`, `status`, `organization_id`, `next_charge_from`, `next_charge_to` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first. `next_charge_from` inclusive, `next_charge_to` exclusive; both need a time-zone offset (`Z` or `+hh:mm`), 422 otherwise |
| `partner.subscriptions.getSubscriptionInvoiceItems` | `page`, `per_page` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first |
| `partner.products.getProducts` | `page`, `per_page`, `archived`, `type` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first. Products other partners share with you are not listed. Each product has `store_department`: `{id, name}` of the department it is assigned to (applies only to your own listings; may be archived), or `null` (none) |
| `partner.soldProducts.getSoldProducts` | `page`, `per_page`, `organization_id`, `order_id`, `product_id`, `redeemed` | `page`, `per_page` | `per_page` 1-500, default 100 (422 otherwise). Newest first |

`partner.orders.*`, `partner.payments.*`, `partner.subscriptions.*`, `partner.products.*`, `partner.soldProducts.*`, `partner.storeListings.*`, `partner.storeSettings.*` and `partner.coupons.*` need the partner's Store plan feature (403 otherwise).

For the complete current query-param set, run `xyte-cli api endpoints describe <endpoint-key>` before calling.

## Concrete Filter/Pagination Examples

### `organization.spaces.getSpaces`

```bash
xyte-cli api call organization.spaces.getSpaces \
  --tenant <tenant-id> \
  --query-json '{
    "parent_id": "<space-id>",
    "name": "room",
    "space_type": "room"
  }'
```

Rooms currently in error (any value from the table above works):

```bash
xyte-cli api call organization.spaces.getSpaces \
  --tenant <tenant-id> \
  --query-json '{"room_status": "error"}'
```

### `organization.devices.getHistories`

```bash
xyte-cli api call organization.devices.getHistories \
  --tenant <tenant-id> \
  --query-json '{
    "status": "online",
    "from": 1707400000,
    "to": 1710000000,
    "space_id": "<space-id>",
    "page": 1,
    "per_page": 100
  }'
```

Replace `1710000000` with the current Unix timestamp and `1707400000` with a value at most 31 days earlier; the `from`/`to` window may not exceed 31 days (the API returns 422 for wider or reversed windows). Walk within a window with `page` (starts at 1) and `per_page` (default 100, 1..1000 — values outside that range are rejected with 422, not clamped) until `has_next_page` is false. To read further back, set the next window's `to` to the current window's `from` — not `from - 1`. Both bounds are inclusive, so a row landing exactly on the boundary is returned in both windows; drop rows whose `(uuid, create_at)` you have already seen. Rows are under `items`, newest-first; each has `uuid` (the device id) and `create_at` (sic — an ISO8601 string, not epoch seconds), and no row `id`. Prefer a shorter window or a `device_id`/`space_id` filter over deep page walks — each page costs a full OFFSET scan, so high page numbers can time out even inside a legal window.

### `organization.incidents.getIncidents`

```bash
xyte-cli api call organization.incidents.getIncidents \
  --tenant <tenant-id> \
  --query-json '{"status":"active","from":0,"to":1710000000,"page":1,"per_page":100}'
```

Replace `1710000000` with the current Unix timestamp in your shell or runtime. Use explicit integer Unix timestamps for `from` and `to`. In some environments, omitted or `null` bounds can return empty results. Incidents suppressed by a scheduled maintenance window are left out by default; add `"include_suppressed":true` to include them.

### `organization.devices.getDeviceDetailsHistory`

Read-only. History of the device `details` object, not status history (for that, see `organization.devices.getHistories`). Returns the device's current `details` (`current.details`, `current.since`) and earlier values in `history`, newest first: the last 5 changes (`slot: "latest"`) plus at most one older value that was at least a week old (`week`) and one at least 30 days old (`month`) when the details last changed; entries can have gaps, so read `valid_from`/`valid_until`. `history` is empty and `current.since` is `null` when no change has been recorded: history starts at the later of the hub release of this endpoint and the device's claim by the organization (a newly claimed device starts with empty history; earlier changes are not available), and changes to only the per-model untracked fields add no entry.

```bash
xyte-cli api call organization.devices.getDeviceDetailsHistory \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}'
```

## Concrete Write/Delete Examples

### `organization.incidents.closeIncident`

```bash
xyte-cli api call organization.incidents.closeIncident \
  --tenant <tenant-id> \
  --path-json '{"incident_id":"<incident-id>"}'
```

### `organization.commands.sendCommand`

Prefer `flow.device-command` for user requests like "send command X to device Y"; it first reads `organization.devices.getDevice`, describes the returned model with `organization.models.getModel`, validates required fields and declared parameter types, maps labels or label arrays through embedded static `options` to exact scalar or array values, and pauses before `organization.commands.sendCommand`. The built-in flow sends the selected `commands[].name` under request field `command`; raw or custom sends may use `friendly_name`, while request field `name` is invalid. Malformed or unresolved choices stop before the send. Send request values as an object under `extra_params`; raw sends reject response/history `params` and non-object `extra_params`. Optional polling needs one command id from the send response. If the send result is interrupted or unknown, resume stops instead of sending it again.

```bash
xyte-cli flow run flow.device-command --tenant <tenant-id> --plan --var device_id=<device-id> --var command=reboot

# Add these vars only when command queue/history polling is wanted:
xyte-cli flow run flow.device-command --tenant <tenant-id> --apply --var device_id=<device-id> --var command=reboot --var command_poll=true --var command_poll_timeout_ms=60000

xyte-cli api call organization.devices.getDevice \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}'

xyte-cli edge models describe \
  --tenant <tenant-id> \
  --model-id <model-id-from-device>

xyte-cli api call organization.commands.sendCommand \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}' \
  --body-json '{"command":"reboot","extra_params":{}}'

xyte-cli api call organization.commands.getCommands \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}' \
  --query-json '{"page":1,"per_page":500}'
```

Optional flow polling matches only the id returned by `sendCommand`, follows `has_next_page` when needed, and stops at the requested timeout. It reports Xyte command queue/history status. The verified page size limit is 500. Commands come oldest first, so on a device with more than 500 commands a manual check must follow `has_next_page` to the last page to see the command just sent.

### `organization.devices.mergeDevice` / `organization.devices.splitDevice`

Run only after explicit user approval. Merge attaches shadow devices to a primary device; split detaches one shadow device from its primary.

```bash
xyte-cli api call organization.devices.mergeDevice \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<primary-device-id>"}' \
  --body-json '{"with_device_ids":["<shadow-device-id>"]}' \
  --note "approved merge"

xyte-cli api call organization.devices.splitDevice \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<primary-device-id>"}' \
  --body-json '{"shadow_device_id":"<shadow-device-id>"}' \
  --note "approved split"
```

### `organization.devices.suspendIncidents` / `organization.devices.resumeIncidents`

```bash
xyte-cli api call organization.devices.suspendIncidents \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}'

xyte-cli api call organization.devices.resumeIncidents \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}'
```

### `organization.notes.*`

Read notes with pagination. Create and delete notes only after explicit user approval; API-created notes have `created_by: null` because raw API calls carry no user context.

```bash
xyte-cli api call organization.notes.getDeviceNotes \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}' \
  --query-json '{"page":1,"per_page":100}'

xyte-cli api call organization.notes.createDeviceNote \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>"}' \
  --body-json '{"content":"Mounted behind the left panel."}'

xyte-cli api call organization.notes.deleteDeviceNote \
  --tenant <tenant-id> \
  --path-json '{"device_id":"<device-id>","id":"<note-id>"}'

xyte-cli api call organization.notes.getSpaceNotes \
  --tenant <tenant-id> \
  --path-json '{"space_id":"<space-id>"}' \
  --query-json '{"page":1,"per_page":100}'
```

### `organization.maintenanceSchedules.*`

Read schedules freely. Create, update and delete schedules only after explicit user approval: disabling, shortening or deleting a window announces the still-open incidents it was hiding as new incidents. Create takes the space from path `space_id`; update and delete take the schedule's path `id`. `start`/`end` are `HH:MM` in the schedule's `timezone` (IANA, from its space). Every schedule endpoint answers `403` until Xyte enables scheduled maintenance for the organization.

```bash
xyte-cli api call organization.maintenanceSchedules.getSpaceMaintenanceSchedules \
  --tenant <tenant-id> \
  --path-json '{"space_id":"<space-id>"}'

xyte-cli api call organization.maintenanceSchedules.createMaintenanceSchedule \
  --tenant <tenant-id> \
  --path-json '{"space_id":"<space-id>"}' \
  --body-json '{"name":"Nightly","days":["mon","tue","wed","thu","fri"],"start":"02:00","end":"06:00"}'

xyte-cli api call organization.maintenanceSchedules.updateMaintenanceSchedule \
  --tenant <tenant-id> \
  --path-json '{"id":"<schedule-id>"}' \
  --body-json '{"enabled":false}'

xyte-cli api call organization.maintenanceSchedules.deleteMaintenanceSchedule \
  --tenant <tenant-id> \
  --path-json '{"id":"<schedule-id>"}'
```

### `organization.edges.*` (Edge management)

`organization.edges.getEdges`, `organization.edges.getEdgeDevicesExport` and `organization.asyncTasks.getAsyncTask` are reads. Every other `organization.edges.*` call changes data as soon as it is sent: `api call` has no plan mode, so run them only after explicit user approval.

- **`deleteEdge` with `delete_devices=true` deletes every device behind the Edge for good.** Once the user approved deleting the Edge, call it without `delete_devices` first: an Edge without devices is deleted at once, and one that still has devices is refused with 422 and the device count. Show that count to the user and get approval for deleting those devices, or move them first with `moveEdgeDevices`.
- `moveEdgeDevices` without `device_ids` moves every device of the Edge. It returns a `task_id`; poll `organization.asyncTasks.getAsyncTask` until `status` is `done` or `error`, and check `failed` on a `done` task. Tasks return 404 three hours after their last update.
- `importEdgeDevices` reads the `csv` that `getEdgeDevicesExport` returns (at most 350 devices) and answers 200 with one result per row: check each `status`. `claimed` means the claim started: poll `organization.edge.getClaimStatus`. The export leaves out `custom_parameters`, so claimed devices start without credentials: set them afterwards. The CLI stops waiting after 15 seconds while the hub may still finish, so split large files. After a timeout, `getEdgeDevicesExport` shows a claimed device only once its setup finishes; sending the file again skips rows already on the Edge or still being claimed, and claims failed rows again.
- `replaceEdge` disconnects the old agent. `checkEdgeStatus` marks the devices behind an offline Edge as unavailable.

```bash
xyte-cli api call organization.edges.deleteEdge \
  --tenant <tenant-id> \
  --path-json '{"edge_id":"<edge-id>"}'

# Only after the user approved deleting the Edge's devices:
xyte-cli api call organization.edges.deleteEdge \
  --tenant <tenant-id> \
  --path-json '{"edge_id":"<edge-id>"}' \
  --query-json '{"delete_devices":true}'

xyte-cli api call organization.edges.moveEdgeDevices \
  --tenant <tenant-id> \
  --path-json '{"edge_id":"<edge-id>"}' \
  --body-json '{"target_proxy_id":"<target-edge-id>","device_ids":["<device-id>"]}'

xyte-cli api call organization.asyncTasks.getAsyncTask \
  --tenant <tenant-id> \
  --path-json '{"task_id":"<task-id>"}'
```

### `organization.groups.addUsers`

```bash
xyte-cli api call organization.groups.addUsers \
  --tenant <tenant-id> \
  --path-json '{"id":"<group-id>"}' \
  --body-json '{"user_ids":["<user-id>"]}'
```

### `partner.organizations.createOrganization`

```bash
xyte-cli api call partner.organizations.createOrganization \
  --tenant <tenant-id> \
  --body-json '{"name":"Acme HQ","admin_contact_email":"admin@example.com","admin_contact_name":"Jane Doe","finance_contact_email":"finance@example.com","finance_contact_name":"Finance Team"}'
```

### `partner.coupons.*`

Coupons need the partner's Store plan feature (403 otherwise). A tag coupon takes `organization_tag_id` from `partner.organizationTags.*`; `store_listing_id` comes from `partner.storeListings.getStoreListings`.

Body: `name` is required; send `code` and/or `organization_tag_id` (at least one); `percent` needs `percent_off` (1-100), `fixed_amount` needs `amount_off` and `currency`.

```bash
xyte-cli api call partner.coupons.createCoupon \
  --tenant <tenant-id> \
  --body-json '{"name":"Spring","code":"SPRING10","discount_type":"percent","percent_off":10}'
```

## Common Endpoint Keys

Organization:
- `organization.devices.getDevices`
- `organization.devices.getDevice`
- `organization.devices.getDeviceDetailsHistory`
- `organization.devices.claimDevice` (native claim)
- `organization.devices.mergeDevice`
- `organization.devices.splitDevice`
- `organization.devices.suspendIncidents`
- `organization.devices.resumeIncidents`
- `organization.incidents.closeIncident`
- `organization.incidents.getIncidents`
- `organization.maintenanceSchedules.getMaintenanceSchedules`
- `organization.maintenanceSchedules.getSpaceMaintenanceSchedules`
- `organization.maintenanceSchedules.createMaintenanceSchedule`
- `organization.maintenanceSchedules.updateMaintenanceSchedule`
- `organization.maintenanceSchedules.deleteMaintenanceSchedule`
- `organization.notes.getAllDeviceNotes`
- `organization.notes.getAllSpaceNotes`
- `organization.notes.getDeviceNotes`
- `organization.notes.getSpaceNotes`
- `organization.notes.createDeviceNote`
- `organization.notes.createSpaceNote`
- `organization.notes.deleteDeviceNote`
- `organization.notes.deleteSpaceNote`
- `organization.edges.getEdges`
- `organization.edges.createEdge`
- `organization.edges.updateEdge`
- `organization.edges.deleteEdge`
- `organization.edges.replaceEdge`
- `organization.edges.checkEdgeStatus`
- `organization.edges.moveEdgeDevices`
- `organization.edges.getEdgeDevicesExport`
- `organization.edges.importEdgeDevices`
- `organization.asyncTasks.getAsyncTask` (progress of a background task, such as `moveEdgeDevices`)
- `organization.exports.getExports` (nightly data exports, 7 most recent, newest first)
- `organization.exports.getExport` (one day's files with 15-minute download URLs)
- `organization.groups.getGroups`
- `organization.groups.addUsers`
- `organization.users.getUsers`
- `organization.users.createUser`
- `organization.tickets.getTickets`
- `organization.commands.sendCommand`
- `organization.edge.startClaim` (edge claim — async, poll with `getClaimStatus`)
- `organization.edge.getClaimStatus`
- `organization.edge.startPing` (edge connectivity probe — async, poll with `getPingStatus`)
- `organization.edge.getPingStatus`
- `organization.edge.startCredentialsCheck` (async, poll with `getCredentialsCheckStatus`)
- `organization.edge.getCredentialsCheckStatus`

Partner (brand partner API keys are read-only: any call other than `GET` or `HEAD` returns 403):
- `partner.devices.getDevices`
- `partner.devices.getDeviceInfo`
- `partner.organizations.createOrganization`
- `partner.organizations.getOrganizations`
- `partner.organizationTags.getOrganizationTags`
- `partner.organizationTags.addOrganizationTag`
- `partner.organizationTags.removeOrganizationTag`
- `partner.organizationTags.updateOrganizationTag`
- `partner.coupons.getCoupons`
- `partner.coupons.createCoupon`
- `partner.coupons.updateCoupon`
- `partner.coupons.deleteCoupon`
- `partner.storeListings.getStoreListings`
- `partner.storeListings.getStoreListing`
- `partner.storeSettings.getStoreSettings`
- `partner.orders.getOrders`
- `partner.orders.getOrder`
- `partner.orders.approveOrder`
- `partner.payments.getPayments`
- `partner.payments.getPayment`
- `partner.subscriptions.getSubscriptions`
- `partner.subscriptions.getSubscription`
- `partner.subscriptions.getSubscriptionInvoiceItems`
- `partner.products.getProducts`
- `partner.products.getProduct`
- `partner.soldProducts.getSoldProducts`
- `partner.soldProducts.getSoldProduct`
- `partner.tickets.getTickets`

## Nightly Data Export

Organizations on a plan with the Data Export feature get a nightly export (01:00 UTC, previous UTC day) of devices, spaces, device models, incidents and device status changes as gzipped NDJSON files. Both calls are read-only.

```bash
xyte-cli api call organization.exports.getExports --tenant <tenant-id>
xyte-cli api call organization.exports.getExport --tenant <tenant-id> --path-json '{"date":"2026-11-22"}'
```

- `getExports` lists the 7 most recent exports, newest first (`{ items: [{ date, generated_at }] }`); days without an export leave gaps. It is empty until an organization admin turns the export on in the portal.
- `getExport` takes `date` as `YYYY-MM-DD` (422 otherwise) and returns `files[]` with `name`, `rows`, `bytes`, `url`, `expires_at`. `files[].name` is `devices.ndjson.gz`, `spaces.ndjson.gz`, `device_models.ndjson.gz`, `incidents.ndjson.gz`, `state_history.ndjson.gz`. Each `url` is a pre-signed link valid for 15 minutes; call again for fresh URLs. Anyone with the URL can download the file, so do not paste it into shared logs, tickets or chat.
- `incidents.ndjson.gz` holds incidents created or updated that day plus every still-active incident, so older-dated incidents are expected. `state_history.ndjson.gz` only covers devices on Xyte's current telemetry platform; other devices have no lines, which is not data loss.
- 403 means the pricing plan lacks Data Export; 404 means no export for that day (or the export is off, or the hub does not serve data export yet: xyte-io/server#9941); 503 means export is temporarily unavailable, so retry later.

## Edge Devices (Async)

Edge devices sit behind an Xyte Edge proxy. Claim/ping are **asynchronous**: the start endpoint returns 204, then you poll the matching status endpoint until terminal (`success` or `failed`). Prefer the `xyte-cli edge` command group or `flow.edge-claim*` flows over raw `api call` — they handle polling, backoff, and resume.

Model discovery:
- `organization.models.getModels` -> `GET /core/v1/organization/models` with `edge_only=true`, `page`, `per_page`, and optional `search`.
- `organization.models.getModel` -> `GET /core/v1/organization/models/:id`; returns `parameters[]` and model-supported `commands[]`.
- Use `parameters[].name` as the accepted `custom_parameters` labels for Edge claim and already-claimed parameter updates.
- For raw or custom calls, send `commands[].name` under request field `command`, or send `commands[].friendly_name` under `friendly_name`; use `commands[].custom_fields[].name` for `extra_params`, map labels or label arrays through embedded static `options`, stop on malformed or unresolved choices, and provide `file_id` when `commands[].with_file` is true. The built-in `flow.device-command` selects by `commands[].name`.

Verified raw route mapping:
- `organization.edge.startClaim` -> `POST /core/v1/organization/edges/devices/start_claim`
- `organization.edge.getClaimStatus` -> `GET /core/v1/organization/edges/devices/get_claim_status`
- `organization.edge.startPing` -> `POST /core/v1/organization/edges/devices/start_ping`
- `organization.edge.getPingStatus` -> `GET /core/v1/organization/edges/devices/get_ping_status`
- `organization.edge.startCredentialsCheck` -> `POST /core/v1/organization/edges/devices/start_credentials_check`
- `organization.edge.getCredentialsCheckStatus` -> `GET /core/v1/organization/edges/devices/get_credentials_check_status`

### `organization.edge.startClaim` + `organization.edge.getClaimStatus`

```bash
xyte-cli api call organization.edge.startClaim \
  --tenant <tenant-id> \
  --body-json '{
    "proxy_id":"<proxy-id>",
    "device_ip":"192.168.1.100",
    "device_model_id":"<device-model-id>",
    "space_id":<space-id>,
    "display_name":"Conference Room Display",
    "mac":"aa:bb:cc:dd:ee:ff",
    "sn":"SN-12345",
    "skip_connectivity_check":false
  }'

xyte-cli api call organization.edge.getClaimStatus \
  --tenant <tenant-id> \
  --query-json '{"proxy_id":"<proxy-id>","device_ip":"192.168.1.100"}'
```

### `organization.edge.startPing` + `organization.edge.getPingStatus`

```bash
xyte-cli api call organization.edge.startPing \
  --tenant <tenant-id> \
  --body-json '{"proxy_id":"<proxy-id>","device_ip":"192.168.1.100"}'

xyte-cli api call organization.edge.getPingStatus \
  --tenant <tenant-id> \
  --query-json '{"proxy_id":"<proxy-id>","device_ip":"192.168.1.100"}'
```

### `organization.edge.startCredentialsCheck` + `organization.edge.getCredentialsCheckStatus`

Makes one real login attempt on the device from the Edge, before a claim. Raw calls only (no `edge` command); 403 until Xyte enables it for the account. The start returns `{"status":"pending"}`. Poll until `status` is `done` (`result`: `accepted`, `rejected`, `not_attempted`) or `error`; results are kept for 5 minutes.

```bash
xyte-cli api call organization.edge.startCredentialsCheck \
  --tenant <tenant-id> \
  --body-json '{"proxy_id":"<proxy-id>","device_model_id":"<device-model-id>","device_ip":"192.168.1.100","space_id":<space-id>,"custom_parameters":{"<parameter-name>":"<value>"}}'

xyte-cli api call organization.edge.getCredentialsCheckStatus \
  --tenant <tenant-id> \
  --query-json '{"proxy_id":"<proxy-id>","device_ip":"192.168.1.100"}'
```

Ergonomic wrappers (recommended):
- Model discovery: `xyte-cli edge models list --tenant <tenant-id> --page 1 --per-page 100` and `xyte-cli edge models describe --tenant <tenant-id> --model-id <model-id>`.
- Single claim: `xyte-cli edge claim --plan`, then `--apply` after explicit approval.
- Bulk claim: `xyte-cli edge claim-batch --input <primary-csv> --plan [--skip-connectivity-check]`, then `--apply --resume-artifact <path>` after explicit approval.
- In bulk claim, blank or `skip_connectivity_check=false` rows run an internal pre-claim ping; standalone `edge ping` is diagnostic.
- Batch resume skips completed rows from `--resume-artifact`; it does not store in-flight claim IDs.

### Already-Claimed Edge `custom_parameters`

Use `organization.devices.updateDevice` for already-claimed Edge custom parameters only through the dedicated CLI wrappers unless the user explicitly requests raw calls:

```bash
xyte-cli edge update-params --tenant <tenant-id> --device-id <device-id> --set-json '{"Port":"161"}' --plan
xyte-cli edge update-params-batch --tenant <tenant-id> --input ./prepared/edge-params-update.csv --plan --report ./artifacts/edge-params.plan.ndjson
```

Safety rules:
- `custom_parameters` is a complete replacement write. The request body must include every value to preserve.
- The wrapper reads `organization.devices.getDevice`, reads `organization.models.getModel`, validates keys against `parameters[].name`, merges requested changes into current values, sends `{"custom_parameters": ...}` to `organization.devices.updateDevice`, and verifies with `getDevice`.
- Block unknown requested labels, unsupported existing labels, missing required model parameters, duplicate `device_id` batch rows, model mismatch, read-back mismatch, and masked password placeholders (`"*****"`) unless a real replacement value is supplied.
- Status peek: `xyte-cli edge claim-status`, `xyte-cli edge ping-status`
- Connectivity probe: `xyte-cli edge ping --plan`, then `--apply` after explicit approval.

See `references/claim-playbook.md` for the full decision tree and `references/flow-recipes.md` for flow-level recipes.

## Util Prepare + Import Tree

```bash
# discover preprocess actions
xyte-cli util list-actions --output text --mode friendly

# scaffold canonical files for one action
xyte-cli util prepare --action organization.devices.claimDevice --input ./raw-source.xlsx --output-dir ./prepared

# scaffold and execute dedicated utility workflows
xyte-cli util prepare --action space.import-tree --input ./raw-tree.pdf --output-dir ./prepared
xyte-cli util import-tree --tenant <tenant-id> --input ./prepared/space-import-tree.csv
xyte-cli util import-tree --tenant <tenant-id> --input ./prepared/space-import-tree.csv --apply --report ./artifacts/space-import.ndjson

xyte-cli util prepare --action organization.edge.startClaim --input ./edge-devices.xlsx --output-dir ./prepared
xyte-cli edge claim-batch --tenant <tenant-id> --input ./prepared/organization-edge-startclaim.csv --plan
```

Supported prepare output formats:
1. CSV (default)
2. JSONL (optional override)

Prepare output contract:
1. stdout summary: `xyte.utility.prepare.v1`
2. scaffold files: primary + rejected + notes

## Multi-Tenant Determinism

- Always pass `--tenant <tenant-id>` for automation.
- Prefer `--output-mode envelope` for machine loops to capture request/guard/retry metadata.
- Use `xyte-cli config tenant use <tenant-id>` only for interactive/default context.
- Keep auth explicit with named slots:
  - `xyte-cli config key list --tenant <tenant-id> --output json`
  - `xyte-cli config key use --tenant <tenant-id> --provider <provider> --slot <id|name>`

## Notes

- Keep endpoint exploration and invocation on `xyte-cli` commands.
- Do not rely on repo-local script paths for agent operation.
- Examples that pass `--path-json`, `--query-json`, or `--body-json` use inline JSON strings. If the host shell has different quoting rules, construct the JSON string in that shell or runtime before calling `xyte-cli`.
