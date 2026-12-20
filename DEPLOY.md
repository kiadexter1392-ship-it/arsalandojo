# 🚀 راهنمای دیپلوی روی Render (جایگزین Railway)

## گزینه ۱: Render (ساده‌ترین - رایگان برای تست و رفع باگ)

### روش سریع با Blueprint (`render.yaml`)
1. وارد [dashboard.render.com](https://dashboard.render.com) شوید و با اکانت GitHub وارد شوید.
2. گزینه **New +** ← **Blueprint** را انتخاب کنید و مخزن GitHub پروژه را وصل کنید.
3. Render فایل `render.yaml` را به‌صورت خودکار می‌خواند و سرویس وب را با `Dockerfile` می‌سازد (**Root Directory** را خالی بگذارید).
4. مقادیر محرمانه (`ADMIN_USERNAME`, `ADMIN_PASSWORD`, `GOOGLE_CLIENT_ID`, `GEMINI_API_KEY` و...) را فقط در بخش **Environment** داشبورد Render وارد کنید؛ سه کلید امنیتی `ARSLAN_STORAGE_SECRET`, `ARSLAN_INTERNAL_PROXY_TOKEN` و `ARSLAN_ENCRYPTION_KEY` به‌صورت خودکار تولید می‌شوند.
5. پس از پایان دیپلوی، لینک عمومی `https://<service-name>.onrender.com` آماده است.

### روش دستی (Web Service)
1. **New +** ← **Web Service** ← انتخاب مخزن GitHub.
2. تنظیمات:
   - **Runtime:** `Docker`
   - **Root Directory:** خالی (ریشهٔ مخزن)
   - **Health Check Path:** `/health`
   - **Environment Variables:** طبق `.env.example` (`NODE_ENV=production`, `FORCE_HTTPS=1`, `ARSLAN_DATA_DIR=/data` و کلیدهای امنیتی).

### نکات مهم پلن رایگان Render
- در پلن **Free**، سیستم‌فایل موقت است (با ری‌استارت یا دیپلوی جدید، دیتابیس SQLite و فایل‌های آپلودشده پاک می‌شوند) و سرویس پس از بی‌کاری حدود ۱۵ دقیقه به حالت خواب می‌رود.
- برای استفادهٔ واقعی و ماندگاری دیتابیس، پس از اتمام تست، پلن را به دارای **Disk** ارتقا دهید و بخش `disk` داخل `render.yaml` را از حالت کامنت خارج کنید (یا یک دیسک با مسیر `/data` اضافه کنید).

---

## گزینه ۲: VPS (برای پروژه واقعی و دائمی)

### سرورهای پیشنهادی:
- **Hetzner** (آلمان) - [hetzner.com](https://hetzner.com)
- **Liara** (ایران) - [liara.ir](https://liara.ir)
- **DigitalOcean** - [digitalocean.com](https://digitalocean.com)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
git clone https://github.com/YOUR_USERNAME/Kia-Dexter.git
cd Kia-Dexter
node start.js
```

---

## 🔧 نکات فنی و امنیتی

- **پورت داینامیک:** `start.js` به‌طور خودکار از متغیر `PORT` که Render تنظیم می‌کند استفاده می‌کند؛ روی دامنهٔ عمومی هیچ شمارهٔ پورت داخلی ننویسید.
- **مسیرها روی یک دامنه:** `/` پنل شاگردان، `/coach/` پنل مربی، `/admin` مدیریت مستقل و `/health` بررسی سلامت سرویس.
- **پروژهٔ اندروید:** اپلیکیشن اندروید (`DojoPortalScreen.kt` و `network_security_config.xml`) و صفحهٔ حریم خصوصی به نشانی `https://arsalandojo.onrender.com/` متصل شده‌اند.
- **قطع کامل Railway:** پس از اطمینان از اجرای سرویس در Render، پروژهٔ قبلی را از داخل داشبورد Railway متوقف یا حذف کنید.
- **حساب پیش‌فرض وجود ندارد:** هیچ رمز پیش‌فرض یا دادهٔ نمایشی در تولید فعال نکنید (`DOJO_TEST_FIXTURES` و `RESET_DB` را تنظیم نکنید).
- **بکاپ:** برای بکاپ رمزشده از `node scripts/backup-encrypted.js` همراه با `ARSLAN_ENCRYPTION_KEY` و `ARSLAN_BACKUP_DIR` استفاده کنید.
