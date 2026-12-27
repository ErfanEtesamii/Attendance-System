// پنل مدیریتی وب: همه‌ی مسیرهای /api/admin/* (به‌جز ورود/خروج که در adminAuth.js است).
//
// قبلاً این مسیرها در دو فایل همپوشان (admin.js و adminPanel.js) بودند و requireAdminAuth در هر دو
// جداگانه ثبت می‌شد (دو بار تأیید سشن در هر درخواست). حالا:
//   - requireAdminAuth فقط یک‌بار و قبل از همه‌ی مسیرها ثبت می‌شود.
//   - مسیرها بر اساس دامنه تقسیم شده‌اند؛ URLها و رفتار دقیقاً همان قبلی است.
//   - ترتیب ثبت فقط وقتی اهمیت دارد که دو الگو یک URL را بپوشانند (مثل /admin/users/export قبل از
//     /admin/users/:id)؛ این ترتیب‌ها داخل همان فایل دامنه حفظ شده‌اند و توسط تست
//     test/routeOrder.test.js تضمین می‌شوند.
const express = require('express');
const router = express.Router();
const { requireAdminAuth } = require('../../../middleware/adminAuth');
const { analyticsCache } = require('../../../utils/analyticsCache');

router.use('/admin', requireAdminAuth);

// S5-6c: هر نوشتنِ موفق در پنل (POST/PUT/PATCH/DELETE با پاسخ < ۴۰۰) کش تحلیل‌ها را کامل پاک می‌کند تا ادمین بعد از ویرایش/بستن ماه/تغییر تنظیمات
// عدد کهنه نبیند. (تغییرهای بات/Mini App، مثل ثبت ورود، از این مسیر نمی‌گذرند و فقط با گذشتن TTL کش دیده می‌شوند.)
router.use('/admin', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.path.startsWith('/admin/ai/')) { // چت ایجنت چیزی را تغییر نمی‌دهد؛ کش را خالی نکن
    res.on('finish', () => { if (res.statusCode < 400) analyticsCache.clear(); });
  }
  next();
});

router.use(require('./exportsHub')); // «خروجی‌ها»: Excel/CSV مرخصی، مانده‌ی مرخصی، اعتراض‌ها، تعطیلات، شیفت‌ها (قبل از routeهای /:id)
router.use(require('./dashboard'));
router.use(require('./calendar')); // S4-14a: تقویم تیم
router.use(require('./commission')); // پورسانت فروش (دیدار)
router.use(require('./users'));
router.use(require('./attendance'));
router.use(require('./leave'));
router.use(require('./leaveQueue'));
router.use(require('./checkinPermissions')); // D3: صف اجازه‌ی ورود (سقف تأخیر ماهانه)
router.use(require('./leaveTypes'));
router.use(require('./leaveBalances'));
router.use(require('./disputes'));
router.use(require('./overtime'));
router.use(require('./reports'));
router.use(require('./monthClosures')); // S5-3: بستن ماه (چک‌لیست؛ بستن/بازکردن در S5-3b/c)
router.use(require('./analytics')); // S5-6a: روند/مقایسه‌ی تأخیر (فقط‌خواندنی؛ کارمند ممنوع)
router.use(require('./performance')); // نمودار عملکرد کارمند (مثل Search Console) + حقوق دقیق (فقط admin)
router.use(require('./settings'));
router.use(require('./workLocations')); // محدوده‌های لوکیشن
router.use(require('./supervisors')); // فاز C: مدیریت سرپرست‌ها و تیم‌ها (فقط admin/owner)
router.use(require('./shifts'));
router.use(require('./userSchedule')); // B2: برنامه‌ی کاری روزبه‌روز هر کارمند
router.use(require('./audit'));
router.use(require('./suspicious'));
router.use(require('./planAccess')); // بستن/باز کردن دسترسی برنامه‌ی هفتگی
router.use(require('./planGate')); // D5: معافیت یک‌باره از گیت خروجِ برنامه‌ی هفتگی
router.use(require('./teamReview')); // D9: مشاهده‌ی گزارش روزانه‌ی تیم (سرپرست/ادمین)
router.use(require('./urgentTasks')); // E1: تسک فوری (تعیین/حذف/فهرست)
router.use(require('./employeeWeek')); // F1: نمای هفتگی کامل کارمند (فقط‌خواندنی)
router.use(require('./myTasks')); // M3: تیک‌زدن تسک‌های خودِ کاربر از پنل («وضعیت من»)
router.use(require('./employeeTaskTime')); // ویرایش ساعت/توضیحِ انجامِ تسک کارمند توسط admin/owner
router.use(require('./myRemote')); // دورکاری‌های ردشده‌ی خودِ کاربر + دلیل ادمین («وضعیت من»)
router.use(require('./myUrgent')); // تسک فوریِ خودِ کاربر از پنل («وضعیت من»؛ همان selfUrgentTaskService)
router.use(require('./employeePlan')); // A2 (فاز ۱۳): برنامه‌ی هفتگی کارمند برای ادمین/سرپرست (بخش ۱: خواندن)
router.use(require('./remoteWork')); // R5-۳ (فاز ۱۴): صف بررسی دورکاری (فقط‌خواندنی)
router.use(require('./ai')); // ایجنت هوش مصنوعی (فقط admin؛ فقط‌خواندنی روی داده‌ها)
router.use(require('./avatar')); // عکس پروفایل (خودِ کاربر)
router.use(require('./resume')); // رزومه‌ی کارمند + آزمون MBTI
router.use(require('./notifications'));
router.use(require('./system'));
router.use(require('./appAlarm')); // اپ آلارم اندروید: دستگاه‌ها و آلارم یک‌باره (system.manage)

module.exports = router;
