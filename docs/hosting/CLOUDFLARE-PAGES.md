# نقل الواجهة إلى Cloudflare Pages

**الهدف:** عنوان للموقع لا يرتبط باسم مستخدم GitHub، وهو `https://rafeeq-dirasa.pages.dev`.

الاسم `rafeeq-study.pages.dev` محجوز لموقع آخر لا علاقة له برفيق.

## ما لا يتغير

- الخادم `rafeeq-ai.rafeeq-study.workers.dev` يبقى كما هو.
- قاعدة D1 `rafeeq` ومخزن KV `EXAMS` يبقيان كما هما، ولا تنتقل أي بيانات.
- عنوان الخادم يُعطى للواجهة عند البناء عبر `VITE_WORKER_URL` (متغير المستودع `WORKER_URL`).
- لا توجد أي مفاتيح في الواجهة.
- عنوان Pages الجديد مضاف إلى `ALLOWED_ORIGINS` في `worker/wrangler.toml`، بجانب عنوان GitHub Pages.

## النشر التلقائي

- الملف `.github/workflows/deploy.yml` يحتوي وظيفتين مستقلتين:
  - **`deploy`:** تنشر على GitHub Pages كما كان. تبقى للرجوع إليها.
  - **`cloudflare`:** تبني نسخة مستقلة وتنشرها على Cloudflare Pages عند كل دفع إلى `main`.
- تنشئ وظيفة `cloudflare` المشروع عند أول تشغيل، ولا تعمل إلا بعد إضافة السر `CLOUDFLARE_API_TOKEN`.
- **حد حجم الملف:** Cloudflare Pages يرفض الملف الأكبر من 25 MiB.
  - السكربت `scripts/split-large.mjs` يقسم ملفات المكتبة الكبيرة إلى أجزاء بعد البناء.
  - `src/services/books/library.ts` يجمع الأجزاء في المتصفح.
  - تتحقق اختبارات المتصفح من أن الجمع يعيد الملف كما هو، بايتاً ببايت.

## الطريقة المختارة: ربط Cloudflare Pages بالمستودع (Git integration)

مشروع Pages المنشأ برفع مباشر (Direct Upload) لا يمكن تحويله لاحقاً إلى ربط Git، لذلك يُنشأ المشروع من البداية بربط Git.
الإنشاء يحتاج موافقة صاحب الحساب على تطبيق Cloudflare في GitHub، فهو الخطوة الوحيدة اليدوية:

1. لوحة Cloudflare ← Workers & Pages ← Create ← Pages ← **Connect to Git**.
2. اختر GitHub واسمح لتطبيق Cloudflare بالوصول إلى المستودع `rafeeq-study` وحده (Only select repositories).
3. الإعدادات بالضبط:
   - Project name: `rafeeq-dirasa` (فيصير العنوان `https://rafeeq-dirasa.pages.dev`)
   - Production branch: `main`
   - Framework preset: None
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variables (Production):
     - `VITE_WORKER_URL` = `https://rafeeq-ai.rafeeq-study.workers.dev`
     - `NODE_VERSION` = `24`
4. Save and Deploy.

ما جُهّز في المستودع لهذا:
- `scripts/split-large.mjs` يرى المتغير `CF_PAGES=1` (يضبطه Cloudflare تلقائياً) فيحذف ملفات المكتبة الأكبر من 25 MiB بعد تقسيمها، وعلى GitHub Pages تبقى كما هي.
- رقم الإصدار في `version.json` يؤخذ من `CF_PAGES_COMMIT_SHA`.
- `public/_headers`: رؤوس أمان بسيطة وعدم تخزين `sw.js` و`index.html` و`version.json`.
- لا حاجة إلى قاعدة SPA fallback: الموقع يستعمل روابط `#/`، فكل رابط داخلي يفتح `index.html` نفسه ويعمل بعد التحديث.
- `https://rafeeq-dirasa.pages.dev` مضاف مسبقاً إلى `ALLOWED_ORIGINS` في الخادم.

**لا تفعّل الطريقتين معاً:** إن اخترت ربط Git فلا تضف السر `CLOUDFLARE_API_TOKEN`؛ وظيفة `cloudflare` في GitHub Actions تبقى متوقفة تلقائياً دونه.

## بديل: النشر برمز API من GitHub Actions (خطوة صاحب المشروع، مرة واحدة)

1. **إنشاء رمز API:** في لوحة Cloudflare، My Profile ← API Tokens ← Create Token ← Custom token.
   - الصلاحية الوحيدة: `Account` ← `Cloudflare Pages` ← `Edit`، على حساب المشروع وحده.
2. **إضافة السر في GitHub:** في المستودع، Settings ← Secrets and variables ← Actions ← New repository secret.
   - الاسم `CLOUDFLARE_API_TOKEN`، والقيمة هي الرمز.
3. **تشغيل النشر:** من Actions شغّل «نشر رفيق» يدوياً، أو ادفع أي تحديث.

## الرجوع

- **عنوان GitHub Pages:** يبقى يعمل ولا يُحذف إلى أن يُتحقق من الموقع الجديد كاملاً.
- **نسخة إعدادات النشر الأصلية:** في `docs/hosting/github-pages-deploy.backup.yml`.
- **نشرة سابقة على Pages:** تُستعاد من لوحة Cloudflare، Workers & Pages ← rafeeq-dirasa ← Deployments ← Rollback.

## تغيير اسم مستخدم GitHub

- **العنوان الجديد لا يتأثر:** `rafeeq-dirasa.pages.dev` لا يحتوي اسم المستخدم.
- **ما يتأثر:**
  - عنوان GitHub Pages القديم.
  - عنوان المستودع: GitHub يعيد توجيهه تلقائياً.
- **بعد تغيير الاسم:** أضف عنوان GitHub Pages الجديد إلى `ALLOWED_ORIGINS` إن أُريد إبقاؤه.
- **أثر تغيير الاسم على ربط Cloudflare بـ GitHub:** لا يوجد، لأن النشر يمر عبر GitHub Actions برمز API، لا عبر ربط Cloudflare بحساب GitHub.

---

# حساب العرض التجريبي `rafeeq-demo`

- **الدور:** دور مستقل `demo` في الخادم، ليس طالباً ولا مسؤولاً. الكود في `worker/demo.mjs`.
- **ما يتاح له:**
  - المواد الثماني والكتب والدروس الجاهزة والأوراق والأدوات.
  - بيانات تجريبية خاصة به، مقيدة بمعرّفه في الخادم.
- **ما يُمنع عنه:**
  - كل مسارات `/admin`.
  - بيانات الطالبين ونتائجهما ومحادثاتهما.
- **الدخول:** برابط الموقع مضافاً إليه `#/?demo=1`. زر الحساب لا يظهر في صفحة الدخول العادية.
- **الإدارة:** من لوحة المسؤول، قسم «حساب العرض»:
  - التفعيل والتعطيل. التعطيل يسقط كل الجلسات فوراً.
  - إعادة تعيين كلمة المرور: تُولَّد في متصفح المسؤول وتظهر مرة واحدة فقط.
  - إبطال الجلسات.
  - آخر دخول وآخر نشاط.
  - حدود الاستخدام اليومية.
  - مسح بيانات التجربة.
- **حدود الذكاء الاصطناعي:** يفرضها الخادم قبل الوصول إلى أي مزود.
  - الافتراضي: 20 طلب محادثة في اليوم، و150 طلب بحث دلالي.
  - الرد بحد أقصى 2500 رمز.
  - لا يُرسل صوراً.
  - حد أقصى 40 ملف بيانات.
- **كلمة المرور:** لا تُحفظ في Git. النسخة المحلية للمسؤول في `worker/.local/demo-credentials.txt`، وهذا المجلد مستثنى من Git.
