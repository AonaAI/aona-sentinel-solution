#!/usr/bin/env node
/**
 * One-shot ingestion helper — useful for smoke tests and demos.
 *
 * Pulls the last N pages of events from Aona's /v1/events endpoint and
 * pushes them to your Log Analytics workspace via the legacy HTTP Data
 * Collector API. Identical to what the Logic App in azuredeploy.json
 * does, but runs locally — handy for a 30-second proof before you
 * commit to the ARM deployment.
 *
 * Required env vars:
 *   AONA_API           - Aona API base URL (e.g. https://api.aona.ai)
 *   AONA_KEY           - Aona API key (events:read scope)
 *   LA_WORKSPACE_ID    - Log Analytics customer ID (UUID)
 *   LA_SHARED_KEY      - Log Analytics primary or secondary shared key
 *
 * Optional:
 *   LOG_TYPE           - Custom log type name (default: AonaEvents)
 *   MAX_PAGES          - Max pagination depth (default: 5)
 */
import { createHmac } from 'crypto';

const required = ['AONA_API', 'AONA_KEY', 'LA_WORKSPACE_ID', 'LA_SHARED_KEY'];
for (const k of required) {
  if (!process.env[k]) {
    console.error(`Missing required env var: ${k}`);
    process.exit(1);
  }
}
const AONA_API = process.env.AONA_API.replace(/\/+$/, '');
const AONA_KEY = process.env.AONA_KEY;
const WORKSPACE_ID = process.env.LA_WORKSPACE_ID;
const WORKSPACE_KEY = process.env.LA_SHARED_KEY;
const LOG_TYPE = process.env.LOG_TYPE || 'AonaEvents';
const MAX_PAGES = parseInt(process.env.MAX_PAGES || '5', 10);

async function pullEvents() {
  const all = [];
  let cursor = null;
  for (let p = 0; p < MAX_PAGES; p++) {
    const url = new URL('/v1/events', AONA_API);
    url.searchParams.set('limit', '100');
    if (cursor) url.searchParams.set('cursor', cursor);
    const r = await fetch(url, { headers: { 'X-Api-Key': AONA_KEY } });
    if (!r.ok) throw new Error(`Aona ${r.status}: ${await r.text()}`);
    const body = await r.json();
    all.push(...body.data);
    if (!body.has_more) break;
    cursor = body.next_cursor;
  }
  return all;
}

function flatten(e) {
  const enr = Object.fromEntries((e.enrichments || []).map(x => [x.name, x.value]));
  const risk = enr.data_security_risk ?? 0;
  return {
    EventOriginalUid: e.id,
    EventVersion: e.version,
    EventTime: e.time,
    EventType: 'AppActivity',
    EventSubType: e.type_name,
    Disposition: e.disposition,
    EventResult:
      e.disposition === 'BLOCK' ? 'Failure'
      : e.disposition === 'WARN' || e.disposition === 'FLAG' ? 'Partial'
      : 'Success',
    EventSeverity:
      e.disposition === 'BLOCK' ? 'High'
      : e.disposition === 'FLAG' ? 'Medium'
      : e.disposition === 'WARN' && risk > 0.7 ? 'Medium'
      : e.disposition === 'WARN' ? 'Low'
      : e.disposition === 'AUTO_REDACT' ? 'Low'
      : 'Informational',
    ActorUserId: e.actor?.user?.uid ?? null,
    TargetAppName: e.app?.name ?? null,
    TargetAppId: e.app?.uid ?? null,
    SrcOrgId: e.metadata?.tenant_uid ?? null,
    ProductName: e.metadata?.product?.name ?? 'Aona Workforce AI Security',
    ClassUid: e.class_uid,
    CategoryName: e.category_name,
    ActivityName: e.activity_name,
    PolicyId: enr.policy_id ?? null,
    Action: enr.action ?? null,
    ChatId: enr.chat_id ?? null,
    DataSecurityRisk: enr.data_security_risk ?? null,
    DataPrivacyRisk: enr.data_privacy_risk ?? null,
  };
}

function buildSig(method, len, contentType, date, resource) {
  const x = `${method}\n${len}\n${contentType}\nx-ms-date:${date}\n${resource}`;
  const hmac = createHmac('sha256', Buffer.from(WORKSPACE_KEY, 'base64'));
  hmac.update(x, 'utf8');
  return `SharedKey ${WORKSPACE_ID}:${hmac.digest('base64')}`;
}

async function pushBatch(records) {
  const body = JSON.stringify(records);
  const date = new Date().toUTCString();
  const sig = buildSig('POST', Buffer.byteLength(body, 'utf8'), 'application/json', date, '/api/logs');
  const r = await fetch(
    `https://${WORKSPACE_ID}.ods.opinsights.azure.com/api/logs?api-version=2016-04-01`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Log-Type': LOG_TYPE,
        'x-ms-date': date,
        'time-generated-field': 'EventTime',
        Authorization: sig,
      },
      body,
    },
  );
  return { status: r.status, text: await r.text() };
}

const events = await pullEvents();
console.log(`Pulled ${events.length} events from ${AONA_API}`);
const flat = events.map(flatten);
for (let i = 0; i < flat.length; i += 100) {
  const chunk = flat.slice(i, i + 100);
  const res = await pushBatch(chunk);
  if (res.status >= 300) console.error(`Batch ${i}: HTTP ${res.status} ${res.text}`);
  else console.log(`Batch ${i}-${i+chunk.length-1}: ok`);
}
console.log(`Done. Query: ${LOG_TYPE}_CL | take 10`);
