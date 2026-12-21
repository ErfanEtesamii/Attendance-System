// محدوده‌های مجاز لوکیشن و مجوزهای کوتاه‌مدت آن (migration ۰۷۷). فقط SQL.
const { getDb } = require('../db/connection');

function list({ activeOnly = false } = {}) {
  return getDb().prepare(`SELECT * FROM work_locations ${activeOnly ? 'WHERE is_active = 1' : ''} ORDER BY id`).all();
}

function findById(id) {
  return getDb().prepare('SELECT * FROM work_locations WHERE id = ?').get(id) || null;
}

function create({ name, latitude, longitude, radiusM, isActive }) {
  const info = getDb().prepare('INSERT INTO work_locations (name, latitude, longitude, radius_m, is_active) VALUES (?, ?, ?, ?, ?)')
    .run(name, latitude, longitude, radiusM, isActive ? 1 : 0);
  return findById(info.lastInsertRowid);
}

function update(id, { name, latitude, longitude, radiusM, isActive }) {
  getDb().prepare('UPDATE work_locations SET name = ?, latitude = ?, longitude = ?, radius_m = ?, is_active = ? WHERE id = ?')
    .run(name, latitude, longitude, radiusM, isActive ? 1 : 0, id);
  // محدوده عوض شد ⇒ مجوزهای قبلیِ آن دیگر معتبر نیستند
  getDb().prepare('DELETE FROM location_grants WHERE location_id = ?').run(id);
  return findById(id);
}

function remove(id) {
  getDb().prepare('DELETE FROM location_grants WHERE location_id = ?').run(id);
  getDb().prepare('DELETE FROM work_locations WHERE id = ?').run(id);
}

function saveGrant({ userId, locationId, accuracyM, distanceM, expiresAt }) {
  getDb().prepare(`INSERT INTO location_grants (user_id, location_id, accuracy_m, distance_m, expires_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET location_id = excluded.location_id, accuracy_m = excluded.accuracy_m, distance_m = excluded.distance_m, expires_at = excluded.expires_at`)
    .run(userId, locationId, accuracyM, distanceM, expiresAt);
}

// مجوزِ منقضی‌نشده روی محدوده‌ی هنوز فعال
function findValidGrant(userId, nowIso) {
  return getDb().prepare(`SELECT g.*, l.name AS location_name FROM location_grants g JOIN work_locations l ON l.id = g.location_id
    WHERE g.user_id = ? AND g.expires_at > ? AND l.is_active = 1`).get(userId, nowIso) || null;
}

function deleteGrant(userId) {
  getDb().prepare('DELETE FROM location_grants WHERE user_id = ?').run(userId);
}

module.exports = { list, findById, create, update, remove, saveGrant, findValidGrant, deleteGrant };
