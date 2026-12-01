# Xodimlar davomati

Python 3.9+ va Asia/Tashkent vaqt mintaqasi ma’lumotlari kerak. Bot Telegram shaxsiy chatida ishlaydi.

1. BotFather orqali bot oching. bot.py yonidagi .env fayliga BOT_TOKEN va OWNER_TELEGRAM_ID qiymatlarini yozing. Namuna .env.example faylida.
2. Terminalda `python3 bot.py` buyrug‘ini ishga tushiring. Bitta nusxa ishlasin.
3. Owner botga /start yuboradi. Xodim yoki admin taklif qilish tugmasini bosib, soatlik stavkani kiritadi va bir martalik havolani tegishli kishiga yuboradi. Havolani birinchi ishlatgan yangi foydalanuvchi rolni oladi.
4. Xodim har smena boshida va oxirida tugmani bosadi. Admin bugungi davomatni, owner esa umumiy oylik hisobni ham ko‘radi. Har kim shaxsiy hisobini ochishi mumkin.

Hisob Toshkent vaqti bo‘yicha joriy kalendar oyiga tegishli smena soniyalari va smena boshidagi soatlik stavkadan hisoblanadi. Ochiq smenalar hisobot so‘ralgan vaqtgacha hisoblanadi. Natija butun so‘mgacha yaxlitlanadi.

Ma’lumotlar attendance.sqlite3 faylida saqlanadi. Serverda DB_PATH orqali doimiy diskdagi fayl yo‘lini belgilang.

## Telegram Mini App

Bot va Mini App bitta jarayonda umumiy bazadan foydalanadi. Serverda 8080-portni HTTPS domenining ildiziga proksi qiling. .env fayliga MINI_APP_URL=https://sizning-domенingiz.uz va zarur bo‘lsa PORT qiymatini kiriting. Botni qayta ishga tushirganda shaxsiy chat menyusida Davomat tugmasi paydo bo‘ladi. Yangi xodim avval taklif havolasi orqali botga kirishi kerak.
# akfa-bot
# akfa-bot
# akfa-bot
