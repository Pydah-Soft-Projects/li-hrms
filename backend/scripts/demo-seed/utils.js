const mongoose = require('mongoose');

/**
 * Resolve and validate DEMO_MONGODB_URI exclusively.
 * Never falls back to MONGODB_URI or any production database.
 */
function getDemoMongoUri() {
  const uri = (process.env.DEMO_MONGODB_URI || '').trim();
  if (!uri) {
    throw new Error(
      'DEMO_MONGODB_URI is not set. Set DEMO_MONGODB_URI in backend/.env (pointing strictly to your demo database) before running this script.'
    );
  }
  return uri;
}

/**
 * Extract the database name from a MongoDB connection URI.
 */
function extractDbName(uri) {
  try {
    const withoutQuery = uri.split('?')[0];
    const parts = withoutQuery.split('/');
    return parts[parts.length - 1] || '';
  } catch {
    return '';
  }
}

/**
 * Ensure --reset-demo is only allowed when the target database name explicitly contains "demo".
 */
function assertSafeDemoReset(uri) {
  const dbName = extractDbName(uri).toLowerCase();
  if (!dbName.includes('demo')) {
    throw new Error(
      `Refusing --reset-demo because target database name "${dbName || '(unknown)'}" does not contain "demo".`
    );
  }
}

/**
 * Idempotent find-or-create helper using Mongoose create() so pre-save hooks execute cleanly.
 */
async function ensureDoc(Model, filter, buildDoc, stats, label) {
  const existing = await Model.findOne(filter);
  if (existing) {
    if (stats && label) {
      stats[label] = stats[label] || { created: 0, skipped: 0 };
      stats[label].skipped += 1;
    }
    return { doc: existing, created: false };
  }
  const payload = typeof buildDoc === 'function' ? await buildDoc() : buildDoc;
  const created = await Model.create(payload);
  if (stats && label) {
    stats[label] = stats[label] || { created: 0, skipped: 0 };
    stats[label].created += 1;
  }
  return { doc: created, created: true };
}

/**
 * Idempotent upsert helper using findOneAndUpdate with $setOnInsert / $set.
 */
async function upsertDoc(Model, filter, setOnInsertDoc, stats, label, setDoc = null) {
  const existing = await Model.findOne(filter);
  if (existing) {
    if (setDoc) {
      await Model.updateOne({ _id: existing._id }, { $set: setDoc });
    }
    if (stats && label) {
      stats[label] = stats[label] || { created: 0, skipped: 0 };
      stats[label].skipped += 1;
    }
    return { doc: existing, created: false };
  }
  const created = await Model.create({ ...filter, ...setOnInsertDoc, ...(setDoc || {}) });
  if (stats && label) {
    stats[label] = stats[label] || { created: 0, skipped: 0 };
    stats[label].created += 1;
  }
  return { doc: created, created: true };
}

/**
 * Idempotent batch upsert using MongoDB bulkWrite ($setOnInsert).
 * Executes in a single network round-trip per batch instead of N sequential findOne+create calls.
 */
async function bulkUpsert(Model, items, stats, label, chunkSize = 500) {
  if (!items || items.length === 0) return;
  stats[label] = stats[label] || { created: 0, skipped: 0 };

  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const ops = chunk.map(({ filter, doc }) => ({
      updateOne: {
        filter,
        update: { $setOnInsert: doc },
        upsert: true,
      },
    }));
    const res = await Model.bulkWrite(ops, { ordered: false });
    const created = res.upsertedCount || 0;
    const skipped = chunk.length - created;
    stats[label].created += created;
    stats[label].skipped += skipped;
  }
}

/**
 * Generate YYYY-MM-DD dates for a given YYYY-MM month.
 */
function getMonthDates(year, monthNumber) {
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const dates = [];
  const mm = String(monthNumber).padStart(2, '0');
  for (let d = 1; d <= daysInMonth; d++) {
    const dd = String(d).padStart(2, '0');
    const dateStr = `${year}-${mm}-${dd}`;
    const dayOfWeek = new Date(Date.UTC(year, monthNumber - 1, d)).getUTCDay();
    dates.push({ dateStr, day: d, dayOfWeek, isSunday: dayOfWeek === 0 });
  }
  return dates;
}

function makeIstDate(dateStr, hhmm = '09:00') {
  return new Date(`${dateStr}T${hhmm}:00.000+05:30`);
}

const DEMO_MONTHS = [
  { month: '2026-10', year: 2026, monthNumber: 10, monthName: 'October', totalDaysInMonth: 31 },
  { month: '2026-11', year: 2026, monthNumber: 11, monthName: 'November', totalDaysInMonth: 30 },
  { month: '2026-12', year: 2026, monthNumber: 12, monthName: 'December', totalDaysInMonth: 31 },
];

const FINANCIAL_YEAR = '2026-27';
const FY_START = new Date('2026-04-01T00:00:00.000Z');
const FY_END = new Date('2027-03-31T23:59:59.999Z');

module.exports = {
  getDemoMongoUri,
  extractDbName,
  assertSafeDemoReset,
  ensureDoc,
  upsertDoc,
  bulkUpsert,
  getMonthDates,
  makeIstDate,
  DEMO_MONTHS,
  FINANCIAL_YEAR,
  FY_START,
  FY_END,
};
