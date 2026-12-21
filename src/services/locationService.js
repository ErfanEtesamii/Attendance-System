// ثبت تردد با لوکیشن: وقتی IP کاربر در شبکه‌ی شرکت تشخیص داده نشد، مختصات دستگاهش با محدوده‌های تعریف‌شده مقایسه می‌شود.
// تصمیم فقط سمت سرور است. توجه: مختصات را خود دستگاه اعلام می‌کند و با برنامه‌ی GPS جعلی قابل دستکاری است؛
// این روش مکمل IP است، نه اثبات قطعی حضور (همه‌ی تلاش‌ها در audit ثبت می‌شوند).
const settingsRepository = require('../repositories/settingsRepository');
const workLocationsRepository = require('../repositories/workLocationsRepository');
const remoteWorkRepository = require('../repositories/remoteWorkRepository');

const OUTSIDE_MESSAGE = 'شما در محدوده‌ی موردنظر نیستید یا لوکیشن شما موقعیت درستی نمی‌دهد.';
const EARTH_RADIUS_M = 6371000;

function distanceMeters(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// فعال = تیک تنظیمات روشن + حداقل یک محدوده‌ی فعال
function isEnabled() {
  if (settingsRepository.getAll().locationCheckEnabled !== true) return false;
  return workLocationsRepository.list({ activeOnly: true }).length > 0;
}

// آیا برای این کاربر می‌شود لوکیشن را پیشنهاد داد؟ دورکاریِ باز ⇒ نه (باید اول همان را ببندد)
function isAvailableFor(user) {
  if (!user || !user.id || !user.is_active) return false;
  return isEnabled() && !remoteWorkRepository.findOpenSession(user.id);
}

function activeGrant(user, now = new Date()) {
  if (!isAvailableFor(user)) return null;
  return workLocationsRepository.findValidGrant(user.id, now.toISOString());
}

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

// خروجی: { ok: true, location, distance, accuracy, expiresAt } | { ok: false, status, code, error, ... }
function verify(user, body, { now = new Date() } = {}) {
  if (!isAvailableFor(user)) return { ok: false, status: 409, code: 'LOCATION_DISABLED', error: 'ثبت تردد با لوکیشن فعلاً برای شما فعال نیست.' };
  const { latitude, longitude, accuracy } = body || {};
  if (!isNumber(latitude) || !isNumber(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return { ok: false, status: 400, code: 'LOCATION_INVALID', error: OUTSIDE_MESSAGE };
  }
  const settings = settingsRepository.getAll();
  const accuracyM = isNumber(accuracy) && accuracy >= 0 ? accuracy : null;
  const maxAccuracy = Number(settings.locationMaxAccuracyMeters);
  const reject = (code, extra) => {
    workLocationsRepository.deleteGrant(user.id); // موقعیت تازه ردشده ⇒ مجوز قبلی هم باطل
    return { ok: false, status: 403, code, error: OUTSIDE_MESSAGE, latitude, longitude, accuracy: accuracyM, ...extra };
  };
  if (maxAccuracy > 0 && (accuracyM === null || accuracyM > maxAccuracy)) return reject('LOCATION_INACCURATE');

  const nearest = workLocationsRepository.list({ activeOnly: true })
    .map((location) => ({ location, distance: distanceMeters({ latitude, longitude }, location) }))
    .sort((a, b) => (a.distance - a.location.radius_m) - (b.distance - b.location.radius_m))[0];
  if (nearest.distance > nearest.location.radius_m) return reject('LOCATION_OUTSIDE', { distance: Math.round(nearest.distance), nearestLocationId: nearest.location.id });

  const expiresAt = new Date(now.getTime() + Number(settings.locationGrantMinutes) * 60000).toISOString();
  workLocationsRepository.saveGrant({ userId: user.id, locationId: nearest.location.id, accuracyM, distanceM: Math.round(nearest.distance), expiresAt });
  return { ok: true, location: nearest.location, distance: Math.round(nearest.distance), latitude, longitude, accuracy: accuracyM, expiresAt };
}

module.exports = { OUTSIDE_MESSAGE, distanceMeters, isEnabled, isAvailableFor, activeGrant, verify };
