import json
import logging
import math
import os
import secrets
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Tashkent")
COME, GO, OWN = "Ishga keldim", "Ishdan ketdim", "Mening hisobim"
PRESENT, REPORT = "Bugungi davomat", "Oylik hisob"
INVITE, ADMIN, RATE = "Xodim taklif qilish", "Admin taklif qilish", "Stavkani o‘zgartirish"


def database(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.executescript("""
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS sites(id INTEGER PRIMARY KEY, name TEXT NOT NULL,
        latitude REAL NOT NULL, longitude REAL NOT NULL, radius INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members(id INTEGER PRIMARY KEY, name TEXT NOT NULL,
        role TEXT NOT NULL, rate INTEGER NOT NULL DEFAULT 0,
        site_id INTEGER REFERENCES sites(id));
    CREATE TABLE IF NOT EXISTS invites(token TEXT PRIMARY KEY, role TEXT, rate INTEGER, expires INTEGER);
    CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY, member INTEGER REFERENCES members(id),
        begin INTEGER NOT NULL, finish INTEGER, rate INTEGER NOT NULL,
        site_id INTEGER REFERENCES sites(id),
        check_in_lat REAL, check_in_lon REAL, check_in_accuracy REAL,
        check_out_lat REAL, check_out_lon REAL, check_out_accuracy REAL);
    CREATE UNIQUE INDEX IF NOT EXISTS open_shift ON shifts(member) WHERE finish IS NULL;
    CREATE TABLE IF NOT EXISTS prompts(member INTEGER PRIMARY KEY, action TEXT);
    CREATE TABLE IF NOT EXISTS cursor(next INTEGER);
    INSERT INTO cursor SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM cursor);
    """)
    migrations = {
        "members": {"site_id": "INTEGER REFERENCES sites(id)"},
        "shifts": {
            "site_id": "INTEGER REFERENCES sites(id)",
            "check_in_lat": "REAL",
            "check_in_lon": "REAL",
            "check_in_accuracy": "REAL",
            "check_out_lat": "REAL",
            "check_out_lon": "REAL",
            "check_out_accuracy": "REAL",
        },
    }
    for table, columns in migrations.items():
        present = {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}
        for column, definition in columns.items():
            if column not in present:
                db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    db.commit()
    return db


def panel(role):
    rows = [[OWN]]
    if role in ("admin", "owner"):
        rows.append([PRESENT])
    if role == "owner":
        rows += [[REPORT, RATE], [INVITE, ADMIN]]
    return {"keyboard": rows, "resize_keyboard": True}


def summary(db, start, end, uid=None):
    people = db.execute("SELECT * FROM members WHERE (? IS NULL OR id=?) ORDER BY name,id", (uid, uid))
    lines = []
    for p in people:
        shifts = db.execute("SELECT * FROM shifts WHERE member=? AND begin<? AND (finish IS NULL OR finish>?)",
                            (p["id"], end, start))
        seconds = weighted = 0
        active = False
        for s in shifts:
            duration = min(s["finish"] or end, end) - max(s["begin"], start)
            if s["finish"] is None:
                active = True
            seconds += duration
            weighted += duration * s["rate"]
        lines.append(f'{p["name"]} ({p["id"]}) · {seconds//3600} soat {seconds//60%60} daq · {(weighted+1800)//3600:,} so‘m'
                     + (" · smena ochiq" if active else ""))
    return "\n".join(lines)


def location_values(request):
    values = []
    for key, low, high in (
        ("latitude", -90, 90),
        ("longitude", -180, 180),
        ("accuracy", 0, 100_000),
    ):
        value = request.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("Telefon joylashuvini olmadi. Joylashuv ruxsatini yoqing va qayta urinib ko‘ring.")
        value = float(value)
        if not math.isfinite(value) or not low <= value <= high:
            raise ValueError("Telefon joylashuvi noto‘g‘ri. Qayta urinib ko‘ring.")
        values.append(value)
    return values


def distance_metres(latitude, longitude, site):
    lat1, lat2 = math.radians(latitude), math.radians(site["latitude"])
    dlat = lat2 - lat1
    dlon = math.radians(site["longitude"] - longitude)
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    a = min(1.0, max(0.0, a))
    return 6_371_008.8 * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def verify_site_location(request, site):
    latitude, longitude, accuracy = location_values(request)
    distance = distance_metres(latitude, longitude, site)
    if accuracy > site["radius"]:
        raise ValueError(
            f"GPS aniqligi past ({accuracy:.0f} m). Aniqlik {site['radius']} m dan yaxshi bo‘lganda qayta urinib ko‘ring."
        )
    if distance > site["radius"]:
        raise ValueError(
            f"Siz loyiha hududidan tashqaridasiz: taxminan {distance:.0f} m. "
            f"Ruxsat etilgan masofa {site['radius']} m."
        )
    return latitude, longitude, accuracy


def handle(db, msg, owner, username, now):
    uid = msg["from"]["id"]
    name = " ".join(msg["from"].get(k, "") for k in ("first_name", "last_name")).strip()
    value = msg.get("text", "").strip()
    if uid == owner:
        db.execute("INSERT INTO members(id,name,role,rate) VALUES(?,?,'owner',0) ON CONFLICT(id) DO UPDATE SET role='owner',name=excluded.name", (uid, name))
    p = db.execute("SELECT * FROM members WHERE id=?", (uid,)).fetchone()
    if not p and value.startswith("/start "):
        invite = db.execute("SELECT * FROM invites WHERE token=? AND expires>?", (value[7:], now)).fetchone()
        if invite:
            db.execute("INSERT INTO members(id,name,role,rate) VALUES(?,?,?,?)", (uid, name, invite["role"], invite["rate"]))
            db.execute("DELETE FROM invites WHERE token=?", (invite["token"],))
            p = db.execute("SELECT * FROM members WHERE id=?", (uid,)).fetchone()
    if not p:
        return "Kirish uchun ownerdan yangi taklif havolasini oling.", None
    role = "owner" if uid == owner else ("admin" if p["role"] == "admin" else "employee")
    menu = panel(role)
    local = datetime.fromtimestamp(now, TZ)
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
    pending = db.execute("SELECT action FROM prompts WHERE member=?", (uid,)).fetchone()
    if value in [button for row in menu["keyboard"] for button in row] or value.startswith("/"):
        db.execute("DELETE FROM prompts WHERE member=?", (uid,))
        pending = None
    if value in (COME, GO):
        result = "Davomatni joylashuv tekshiruvi bilan Mini App orqali qayd eting."
    elif value == OWN or (value == REPORT and role == "owner"):
        result = local.strftime("%Y-%m") + " uchun hisob (hozirgacha)\n" + summary(db, int(midnight.replace(day=1).timestamp()), now, uid if value == OWN else None)
    elif value == PRESENT and role in ("admin", "owner"):
        lines = []
        for s in db.execute("""SELECT m.name,s.begin,s.finish,sites.name AS site_name,
            s.check_in_accuracy,s.check_out_accuracy FROM members m LEFT JOIN shifts s
            ON m.id=s.member AND (s.finish IS NULL OR s.finish>?) AND s.begin<=?
            LEFT JOIN sites ON sites.id=s.site_id ORDER BY m.name,m.id,s.begin""",
                            (int(midnight.timestamp()), now)):
            def stamp(t):
                return datetime.fromtimestamp(t,TZ).strftime("%d.%m %H:%M")
            state = "Kelish qaydi yo‘q" if s["begin"] is None else stamp(s["begin"]) + " → " + (stamp(s["finish"]) if s["finish"] is not None else "ishda")
            if s["site_name"]:
                state += f' · {s["site_name"]}'
            if s["check_in_accuracy"] is not None:
                state += f' · kelish GPS ±{s["check_in_accuracy"]:.0f} m'
            if s["check_out_accuracy"] is not None:
                state += f' · ketish GPS ±{s["check_out_accuracy"]:.0f} m'
            lines.append(f'{s["name"]} · {state}')
        result = "\n".join(lines)
    elif value in (INVITE, ADMIN, RATE) and role == "owner":
        db.execute("INSERT OR REPLACE INTO prompts VALUES(?,?)", (uid,value))
        result = ("Telegram ID va yangi soatlik stavkani bo‘sh joy bilan ajratib yozing. ID oylik hisobda ko‘rinadi."
                  if value == RATE else "Soatlik stavkani so‘mda kiriting. Faqat davomat uchun 0 kiriting.")
    elif pending and role == "owner":
        action = pending["action"]
        parts = value.split()
        if len(parts) != (2 if action == RATE else 1) or any(not x.isascii() or not x.isdigit() or len(x)>18 for x in parts) or int(parts[-1])>1_000_000_000:
            return "Butun son kiriting. Stavka 0 dan 1 000 000 000 so‘mgacha. Bekor qilish uchun /cancel.", menu
        rate = int(parts[-1])
        if action == RATE:
            if not db.execute("UPDATE members SET rate=? WHERE id=?", (rate,int(parts[0]))).rowcount:
                return "Bu ID topilmadi. Qayta kiriting yoki /cancel bosing.", menu
            result = "Yangi stavka keyingi smenadan qo‘llanadi."
        else:
            token = secrets.token_urlsafe(24)
            db.execute("INSERT INTO invites VALUES(?,?,?,?)", (token,"admin" if action == ADMIN else "employee",rate,now+86400))
            result = f"Shaxsiy taklifni tegishli kishiga yuboring. Bir marta, 24 soat amal qiladi.\nhttps://t.me/{username}?start={token}"
        db.execute("DELETE FROM prompts WHERE member=?", (uid,))
    else:
        result = {"owner":"Owner paneli", "admin":"Admin paneli", "employee":"Xodim paneli"}[role] + " · Amalni tanlang."
    return result, menu


def load_env(path):
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.partition("=")
            key = key.strip()
            if separator and key in {"BOT_TOKEN", "OWNER_TELEGRAM_ID", "DB_PATH", "MINI_APP_URL", "PORT"}:
                value = value.strip()
                if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
                    value = value[1:-1]
                os.environ.setdefault(key, value)


def mini_request(db, user, request, owner, username, now):
    uid = user["id"]
    if not isinstance(request, dict):
        raise ValueError("So‘rov noto‘g‘ri.")
    db.execute("BEGIN IMMEDIATE")
    member = db.execute("SELECT * FROM members WHERE id=?", (uid,)).fetchone()
    if uid != owner and not member:
        raise PermissionError
    if uid == owner and not member:
        name = " ".join(user.get(k, "") for k in ("first_name", "last_name")).strip()
        db.execute("INSERT INTO members(id,name,role,rate) VALUES(?,?,'owner',0)", (uid, name))
        member = db.execute("SELECT * FROM members WHERE id=?", (uid,)).fetchone()
    role = "owner" if uid == owner else ("admin" if member["role"] == "admin" else "employee")
    action = request.get("action", "home")
    if not isinstance(action, str):
        raise ValueError("Amal noto‘g‘ri.")
    commands = {"home": OWN, "come": COME, "go": GO}
    if role in ("owner", "admin"):
        commands["today"] = PRESENT
    if role == "owner":
        commands.update(report=REPORT, employee=INVITE, admin=ADMIN, rate=RATE,
                        site_add="site_add", assign_site="assign_site")
    if action not in commands:
        raise PermissionError

    if action == "site_add":
        name = request.get("name")
        radius = request.get("radius")
        if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80:
            raise ValueError("Loyiha nomini 1 dan 80 tagacha belgi bilan kiriting.")
        if type(radius) is not int or not 25 <= radius <= 5000:
            raise ValueError("Masofani 25 dan 5000 metrgacha kiriting.")
        latitude, longitude, accuracy = location_values(request)
        if accuracy > radius:
            raise ValueError(f"GPS aniqligi tanlangan {radius} m masofadan yaxshi bo‘lishi kerak.")
        db.execute(
            "INSERT INTO sites(name,latitude,longitude,radius) VALUES(?,?,?,?)",
            (name.strip(), latitude, longitude, radius),
        )
        result = f"“{name.strip()}” loyihasi saqlandi."
    elif action == "assign_site":
        target = request.get("member_id")
        site_id = request.get("site_id")
        if type(target) is not int or target <= 0 or (site_id is not None and type(site_id) is not int):
            raise ValueError("Xodim yoki loyiha tanlanmadi.")
        if not db.execute("SELECT 1 FROM members WHERE id=?", (target,)).fetchone():
            raise ValueError("Bu xodim topilmadi.")
        if site_id is not None and not db.execute("SELECT 1 FROM sites WHERE id=?", (site_id,)).fetchone():
            raise ValueError("Bu loyiha topilmadi.")
        if db.execute("SELECT 1 FROM shifts WHERE member=? AND finish IS NULL", (target,)).fetchone():
            raise ValueError("Xodimning smenasi ochiq. Loyiha tayinlashdan oldin smenani yoping.")
        db.execute("UPDATE members SET site_id=? WHERE id=?", (site_id, target))
        result = "Loyiha tayinlandi." if site_id is not None else "Loyiha tayinlovi olib tashlandi."
    elif action in ("come", "go"):
        if action == "come":
            if db.execute("SELECT 1 FROM shifts WHERE member=? AND finish IS NULL", (uid,)).fetchone():
                raise ValueError("Ochiq smenangiz bor. Avval uni yoping.")
            if member["site_id"] is None:
                raise ValueError("Sizga loyiha tayinlanmagan. Owner bilan bog‘laning.")
            site = db.execute("SELECT * FROM sites WHERE id=?", (member["site_id"],)).fetchone()
            latitude, longitude, accuracy = verify_site_location(request, site)
            db.execute(
                """INSERT INTO shifts(member,begin,rate,site_id,check_in_lat,check_in_lon,check_in_accuracy)
                VALUES(?,?,?,?,?,?,?)""",
                (uid, now, member["rate"], site["id"], latitude, longitude, accuracy),
            )
            result = f"Kelish qayd etildi · {site['name']}."
        else:
            shift = db.execute(
                "SELECT * FROM shifts WHERE member=? AND finish IS NULL", (uid,)
            ).fetchone()
            if not shift:
                raise ValueError("Ochiq smenangiz yo‘q.")
            site_id = shift["site_id"] or member["site_id"]
            if site_id is None:
                raise ValueError("Ochiq smenaga loyiha tayinlanmagan. Owner bilan bog‘laning.")
            site = db.execute("SELECT * FROM sites WHERE id=?", (site_id,)).fetchone()
            if not site:
                raise ValueError("Smena loyihasi topilmadi. Owner bilan bog‘laning.")
            latitude, longitude, accuracy = verify_site_location(request, site)
            db.execute(
                """UPDATE shifts SET finish=max(begin,?),site_id=?,
                check_out_lat=?,check_out_lon=?,check_out_accuracy=? WHERE id=?""",
                (now, site_id, latitude, longitude, accuracy, shift["id"]),
            )
            result = f"Ketish qayd etildi · {site['name']}."
    else:
        result = None

    def run(text):
        return handle(db, {"from": user, "text": text}, owner, username, now)[0]

    # Keep the owner's unfinished Telegram chat prompt independent of the app.
    pending = db.execute("SELECT action FROM prompts WHERE member=?", (uid,)).fetchone()
    if result is None:
        result = run(commands[action])
    if action in ("employee", "admin", "rate"):
        rate = request.get("rate")
        if type(rate) is not int or not 0 <= rate <= 1_000_000_000:
            raise ValueError
        target = str(request.get("target", ""))
        if action == "rate" and not (target.isascii() and target.isdigit() and len(target) <= 18):
            raise ValueError
        result = run(f"{target} {rate}" if action == "rate" else str(rate))
    db.execute("DELETE FROM prompts WHERE member=?", (uid,))
    if pending:
        db.execute("INSERT INTO prompts VALUES(?,?)", (uid, pending["action"]))
    shift = db.execute("SELECT begin FROM shifts WHERE member=? AND finish IS NULL", (uid,)).fetchone()
    assigned = db.execute(
        "SELECT id,name,radius FROM sites WHERE id=(SELECT site_id FROM members WHERE id=?)",
        (uid,),
    ).fetchone()
    sites = []
    members = []
    if role == "owner":
        sites = [dict(row) for row in db.execute(
            "SELECT id,name,latitude,longitude,radius FROM sites ORDER BY name,id"
        )]
        members = [dict(row) for row in db.execute(
            """SELECT m.id,m.name,m.role,m.site_id,sites.name AS site_name
            FROM members m LEFT JOIN sites ON sites.id=m.site_id ORDER BY m.name,m.id"""
        )]
    return dict(name=user.get("first_name", ""), role=role,
                started=shift[0] if shift else None, result=result,
                assigned_site=dict(assigned) if assigned else None,
                sites=sites, members=members)


def main():
    load_env(Path(__file__).resolve().with_name(".env"))
    token = os.environ["BOT_TOKEN"]
    owner = int(os.environ["OWNER_TELEGRAM_ID"])

    def api(method, **args):
        data = urlencode({k: json.dumps(v) if isinstance(v,(dict,list)) else v for k,v in args.items()}).encode()
        with urlopen(f"https://api.telegram.org/bot{token}/{method}", data, timeout=45) as res:
            return json.load(res)["result"]

    username = api("getMe")["username"]
    db_path = os.getenv("DB_PATH", "attendance.sqlite3")
    with closing(database(db_path)) as db:
        url = os.getenv("MINI_APP_URL", "").strip()
        if url:
            from miniapp import start_server

            def dispatch(user, request, now):
                with closing(sqlite3.connect(db_path)) as conn, conn:
                    conn.row_factory = sqlite3.Row
                    return mini_request(conn, user, request, owner, username, now)

            start_server(int(os.getenv("PORT", "8080")), token, dispatch)
            api("setChatMenuButton", menu_button={"type":"web_app", "text":"Davomat", "web_app":{"url":url}})
        while True:
            try:
                offset = db.execute("SELECT next FROM cursor").fetchone()[0]
                for update in api("getUpdates", offset=offset, timeout=30, allowed_updates=["message"]):
                    msg = update.get("message")
                    with db:
                        if msg and msg["chat"]["type"] == "private" and msg.get("text"):
                            if msg["text"].split("@")[0].strip() == "/xarajat":
                                reply = "Kunlik xarajatlar daftari"
                                menu = None
                                if url:
                                    menu = {"inline_keyboard": [[{"text": "Daftarni ochish", "web_app": {"url": url.rstrip("/") + "/expenses/"}}]]}
                                else:
                                    reply = "Daftarni ochish uchun bot sozlamasida MINI_APP_URL kerak."
                            else:
                                reply, menu = handle(db,msg,owner,username,int(msg["date"]))
                            try:
                                for i in range(0,len(reply),2000):
                                    api("sendMessage",chat_id=msg["chat"]["id"],text=reply[i:i+2000],**({"reply_markup":menu} if menu else {}))
                            except HTTPError as exc:
                                if exc.code != 403:
                                    raise
                        db.execute("UPDATE cursor SET next=?", (update["update_id"]+1,))
            except (OSError, ValueError) as exc:
                logging.warning("Telegram ulanish xatosi (%s)",type(exc).__name__)
                time.sleep(5)


if __name__ == "__main__":
    main()
