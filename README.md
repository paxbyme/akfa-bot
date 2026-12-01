# Xodimlar davomati

Python 3.9+ va Asia/Tashkent vaqt mintaqasi ma’lumotlari kerak. Bot Telegram shaxsiy chatida ishlaydi.

1. BotFather orqali bot oching. `bot.py` yonidagi `.env` fayliga `BOT_TOKEN` va `OWNER_TELEGRAM_ID` qiymatlarini yozing. Namuna `.env.example` faylida.
2. Terminalda `python3 bot.py` buyrug‘ini ishga tushiring. Bitta nusxa ishlasin.
3. Owner botga `/start` yuboradi. Xodim yoki admin taklif qilish tugmasi orqali bir martalik taklif havolasini yuboradi. Havola 24 soat amal qiladi.
4. Owner Mini App’ni telefonida, loyiha hududida ochib, loyiha nomini kiritadi va joylashuv tugmasini bosib ish joyi nuqtasini saqlaydi. Dastlabki ruxsat masofasi 150 metr; loyiha qo‘shayotganda 25–5000 metr oralig‘ida tanlash mumkin.
5. Owner “Xodimga loyiha tayinlash” bo‘limidan loyiha joyini xodimga tayinlaydi. Xodim avval taklif havolasi orqali botga kirgan bo‘lishi kerak.
6. Xodim smenani boshlash va tugatish tugmasini bosganda Mini App telefon joylashuviga ruxsat so‘raydi. Qayd faqat telefon loyiha hududida bo‘lsa va GPS aniqligi tanlangan radiusdan yaxshi bo‘lsa saqlanadi. Telegram chatidagi matn tugmalari davomatni qayd eta olmaydi.

Joylashuv faqat xodim smenani boshlash yoki tugatishni bosganda olinadi. Fon rejimida yoki smena davomida kuzatuv yo‘q. Xodimlarga joylashuv nima uchun olinishi va kim ko‘rishi haqida oldindan ayting. GPS nuqtasi telefon xabar qilgan joylashuvdir; u aldashni mutlaq istisno qilmaydi.

Admin bugungi davomatni, owner esa umumiy oylik hisobni va loyiha/site ro‘yxatini ko‘radi. Bugungi davomatda loyiha nomi va kelish/ketish GPS aniqligi ko‘rsatiladi. Hisob Toshkent vaqti bo‘yicha joriy kalendar oyiga tegishli smena soniyalari va smena boshidagi soatlik stavkadan hisoblanadi. Ochiq smenalar hisobot so‘ralgan vaqtgacha hisoblanadi. Natija butun so‘mgacha yaxlitlanadi.

Ma’lumotlar `attendance.sqlite3` faylida saqlanadi. Avvalgi smena yozuvlari saqlanadi; yangilanishdan oldingi yozuvlarda joylashuv ma’lumoti bo‘lmaydi. Serverda `DB_PATH` orqali doimiy diskdagi fayl yo‘lini belgilang va muntazam zaxira nusxa oling.

## Telegram Mini App

Bot va Mini App bitta jarayonda umumiy bazadan foydalanadi. Serverda 8080-portni HTTPS domenining ildiziga proksi qiling. `.env` fayliga `MINI_APP_URL=https://sizning-domeningiz.uz` va zarur bo‘lsa `PORT` qiymatini kiriting. Botni qayta ishga tushirganda shaxsiy chat menyusida Davomat tugmasi paydo bo‘ladi. Telefon joylashuvi ishlashi uchun Mini App HTTPS orqali ochilishi kerak.
