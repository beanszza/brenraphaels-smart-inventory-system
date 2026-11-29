// One-time move of file bytes stored inline in the IMS database (base64 `data:` values) into the
// file-storage microservice. Each row then holds only the new file id.
//
//   node scripts/migrate-db-files.mjs <env-file> [more env files...] [--apply]
//
// Later env files override earlier ones; they must supply DATABASE_URL, IMS_GATEWAY_URL and
// IMS_GATEWAY_CALLER_KEY (e.g. `.env .env.local`). Without --apply it only reports what it would do.
// A row is updated only after its file is confirmed in storage, and only if the column still holds
// the same value, so an interrupted run leaves every row either untouched or migrated. Re-runs skip
// rows that already hold file ids. Output never includes row contents or credentials.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const envFiles = args.filter((a) => a !== '--apply');
if (!envFiles.length) {
  console.error('Usage: node scripts/migrate-db-files.mjs <env-file> [more env files...] [--apply]');
  process.exit(1);
}
const env = Object.assign({}, ...envFiles.map((f) => parseEnv(readFileSync(f, 'utf8'))));
for (const name of ['DATABASE_URL', 'IMS_GATEWAY_URL', 'IMS_GATEWAY_CALLER_KEY']) {
  if (!env[name]) { console.error(`Missing ${name} in ${envFiles.join(', ')}`); process.exit(1); }
}
const base = env.IMS_GATEWAY_URL.replace(/\/$/, '');
const ACTOR = 'ims-migration';
const MAX_BYTES = 10 * 1024 * 1024;
const IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
const DOCS = [...IMAGES, 'application/pdf'];

// Mirrors FILE_KINDS in lib/files.ts and the record links used by lib/file-routes.ts and lib/files.ts.
const COLUMNS = [
  { table: 'Deliveries', pk: 'DeliveryId', column: 'AttachmentUrl', visibility: 'private', types: DOCS, entityType: 'delivery', role: 'scheduled proof' },
  { table: 'Deliveries', pk: 'DeliveryId', column: 'ScheduledAttachment', visibility: 'private', types: DOCS, entityType: 'delivery', role: 'scheduled proof' },
  { table: 'Deliveries', pk: 'DeliveryId', column: 'ArrivalAttachment', visibility: 'private', types: DOCS, entityType: 'delivery', role: 'arrival proof' },
  { table: 'Deliveries', pk: 'DeliveryId', column: 'DispatchAttachment', visibility: 'private', types: DOCS, entityType: 'delivery', role: 'dispatch proof' },
  { table: 'FinishedProducts', pk: 'ProductId', column: 'ImageUrl', visibility: 'public', types: IMAGES, entityType: 'finished-product', role: 'product image' },
  { table: 'ProductionBatches', pk: 'BatchId', column: 'ImageUrl', visibility: 'private', types: IMAGES, entityType: 'production-batch', role: 'batch image' },
  { table: 'PurchaseOrders', pk: 'PoId', column: 'ProofImageUrl', visibility: 'private', types: DOCS, entityType: 'purchase-order', role: 'receipt' },
  { table: 'StockTransfers', pk: 'TransferId', column: 'ProofOfReceipt', visibility: 'private', types: DOCS, entityType: 'stock-transfer', role: 'booking proof' },
  { table: 'SupplierDocuments', pk: 'DocumentId', column: 'FileUrl', visibility: 'private', types: DOCS, entityType: 'supplier-document', role: 'document' },
  { table: 'StockWriteOffPhotos', pk: 'PhotoId', column: 'FileId', visibility: 'private', types: IMAGES, entityType: 'stock-write-off-photo', role: 'evidence photo' },
];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

function decode(value) {
  const match = /^data:([^;,]+)((?:;[^;,]+)*?);base64,(.*)$/s.exec(value);
  if (!match) return null;
  let type = match[1].toLowerCase();
  if (type === 'image/jpg') type = 'image/jpeg';
  return { type, bytes: Buffer.from(match[3], 'base64') };
}

async function files(method, path, body) {
  const response = await fetch(`${base}/files${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.IMS_GATEWAY_CALLER_KEY}`,
      'X-Actor-Id': ACTOR,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`file storage ${method} ${path.split('?')[0] || '/'} refused: HTTP ${response.status}`);
  return response.status === 204 ? null : response.json();
}

async function store(spec, recordId, decoded) {
  const created = await files('POST', '', {
    filename: `${spec.entityType}-${recordId}.${EXT[decoded.type]}`,
    contentType: decoded.type,
    size: decoded.bytes.length,
    visibility: spec.visibility,
    retentionType: 'permanent',
  });
  const put = await fetch(created.uploadUrl, {
    method: 'PUT', headers: { 'Content-Type': decoded.type }, body: decoded.bytes, signal: AbortSignal.timeout(60_000),
  });
  if (!put.ok) throw new Error(`storage upload refused: HTTP ${put.status}`);
  let confirmed;
  for (let attempt = 1; ; attempt++) {
    try { confirmed = await files('POST', `/${created.id}/confirm`, {}); break; } catch (error) {
      if (attempt >= 5) throw error;
      await new Promise((r) => setTimeout(r, attempt * 400));
    }
  }
  if (confirmed?.status !== 'active') throw new Error(`file ${created.id} not active after confirm`);
  return created.id;
}

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
const host = new URL(env.DATABASE_URL).host;
console.log(`${apply ? 'APPLY' : 'DRY RUN'} — database ${host}, gateway ${new URL(base).host}\n`);

const uploaded = new Map(); // sha256 of the data value -> file id, so a picture shared by rows is stored once
const totals = { migrated: 0, wouldMigrate: 0, skipped: 0, failed: 0, alreadyIds: 0, otherRefs: 0 };
try {
  for (const spec of COLUMNS) {
    const t = `"${spec.table}"`, c = `"${spec.column}"`, k = `"${spec.pk}"`;
    const [counts] = await prisma.$queryRawUnsafe(`SELECT
      count(*) FILTER (WHERE ${c} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')::int AS ids,
      count(*) FILTER (WHERE ${c} LIKE 'data:%')::int AS inline,
      count(*) FILTER (WHERE coalesce(${c}, '') <> '' AND ${c} NOT LIKE 'data:%'
        AND ${c} !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')::int AS other
      FROM ${t}`);
    totals.alreadyIds += counts.ids;
    totals.otherRefs += counts.other;
    const label = `${spec.table}.${spec.column}`;
    console.log(`${label.padEnd(34)} inline=${counts.inline} fileIds=${counts.ids} otherRefs=${counts.other}`);
    if (!counts.inline) continue;

    const rows = await prisma.$queryRawUnsafe(`SELECT ${k} AS id FROM ${t} WHERE ${c} LIKE 'data:%' ORDER BY ${k}`);
    for (const { id } of rows) {
      const [{ value }] = await prisma.$queryRawUnsafe(`SELECT ${c} AS value FROM ${t} WHERE ${k} = $1`, id);
      if (typeof value !== 'string' || !value.startsWith('data:')) continue;
      const decoded = decode(value);
      const where = `  ${label} #${id}`;
      if (!decoded || !spec.types.includes(decoded.type)) {
        console.log(`${where}: SKIP unsupported content (${decoded?.type ?? 'not base64'})`); totals.skipped++; continue;
      }
      if (!decoded.bytes.length || decoded.bytes.length > MAX_BYTES) {
        console.log(`${where}: SKIP size ${decoded.bytes.length} bytes outside 1 byte–10 MB`); totals.skipped++; continue;
      }
      const kb = Math.ceil(decoded.bytes.length / 1024);
      if (!apply) { console.log(`${where}: would move ${decoded.type} ${kb} KB`); totals.wouldMigrate++; continue; }
      try {
        const hash = createHash('sha256').update(`${spec.visibility}:${value}`).digest('hex');
        let fileId = uploaded.get(hash);
        if (!fileId) { fileId = await store(spec, id, decoded); uploaded.set(hash, fileId); }
        // The same picture may already be linked to this record through another column.
        await files('POST', `/${fileId}/links`, { system: 'IMS', entityType: spec.entityType, entityId: String(id), role: spec.role })
          .catch((error) => { if (!/HTTP 409/.test(error.message)) throw error; });
        const changed = await prisma.$executeRawUnsafe(`UPDATE ${t} SET ${c} = $1 WHERE ${k} = $2 AND ${c} = $3`, fileId, id, value);
        if (changed !== 1) throw new Error('row changed during migration; left as is');
        console.log(`${where}: moved ${decoded.type} ${kb} KB -> ${fileId}`); totals.migrated++;
      } catch (error) {
        console.log(`${where}: FAILED ${error.message}`); totals.failed++;
      }
    }
  }
} finally {
  await prisma.$disconnect();
}

console.log(`\n${apply ? `migrated=${totals.migrated}` : `wouldMigrate=${totals.wouldMigrate}`} skipped=${totals.skipped} failed=${totals.failed} alreadyFileIds=${totals.alreadyIds} otherRefsLeftAlone=${totals.otherRefs}`);
if (totals.otherRefs) console.log('otherRefs are URLs, paths or markers (e.g. EMAIL_PENDING); they are not file bytes and are left unchanged.');
process.exit(totals.failed ? 1 : 0);
