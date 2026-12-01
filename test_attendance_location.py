import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from bot import COME, database, handle, mini_request


class AttendanceLocationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp_dir.name) / "attendance.sqlite3"
        self.db = database(self.db_path)
        self.db.execute(
            "INSERT INTO sites(name,latitude,longitude,radius) VALUES(?,?,?,?)",
            ("Namangan loyiha", 41.0, 71.0, 150),
        )
        self.db.execute(
            "INSERT INTO members(id,name,role,rate,site_id) VALUES(2,'Ali','employee',10000,1)"
        )
        self.db.commit()
        self.user = {"id": 2, "first_name": "Ali"}

    def tearDown(self):
        self.db.close()
        self.temp_dir.cleanup()

    def test_check_in_and_out_save_location_at_each_tap(self):
        check_in = mini_request(
            self.db,
            self.user,
            {"action": "come", "latitude": 41.0, "longitude": 71.0, "accuracy": 8},
            owner=1,
            username="test_bot",
            now=1_800_000_000,
        )
        self.db.commit()
        self.assertIn("Kelish qayd etildi", check_in["result"])
        self.assertEqual(check_in["started"], 1_800_000_000)

        check_out = mini_request(
            self.db,
            self.user,
            {"action": "go", "latitude": 41.0001, "longitude": 71.0, "accuracy": 12},
            owner=1,
            username="test_bot",
            now=1_800_003_600,
        )
        self.db.commit()
        shift = self.db.execute("SELECT * FROM shifts").fetchone()
        self.assertEqual(shift["finish"], 1_800_003_600)
        self.assertEqual(shift["site_id"], 1)
        self.assertEqual(shift["check_in_accuracy"], 8)
        self.assertEqual(shift["check_out_accuracy"], 12)
        self.assertIsNone(check_out["started"])

    def test_check_in_outside_site_is_rejected_without_recording_shift(self):
        with self.assertRaisesRegex(ValueError, "150 m"):
            mini_request(
                self.db,
                self.user,
                {"action": "come", "latitude": 41.02, "longitude": 71.0, "accuracy": 8},
                owner=1,
                username="test_bot",
                now=1_800_000_000,
            )
        self.db.rollback()
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM shifts").fetchone()[0], 0)

    def test_check_in_requires_location(self):
        with self.assertRaisesRegex(ValueError, "joylashuv"):
            mini_request(
                self.db,
                self.user,
                {"action": "come"},
                owner=1,
                username="test_bot",
                now=1_800_000_000,
            )
        self.db.rollback()
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM shifts").fetchone()[0], 0)

    def test_owner_can_add_site_and_assign_it_to_staff(self):
        owner = {"id": 1, "first_name": "Owner"}
        added = mini_request(
            self.db,
            owner,
            {
                "action": "site_add",
                "name": "Yangi loyiha",
                "radius": 150,
                "latitude": 41.1,
                "longitude": 71.1,
                "accuracy": 5,
            },
            owner=1,
            username="test_bot",
            now=1_800_000_000,
        )
        self.db.commit()
        self.assertEqual(added["sites"][-1]["name"], "Yangi loyiha")

        assigned = mini_request(
            self.db,
            owner,
            {"action": "assign_site", "member_id": 2, "site_id": 2},
            owner=1,
            username="test_bot",
            now=1_800_000_001,
        )
        self.db.commit()
        self.assertIn("tayinlandi", assigned["result"])
        self.assertEqual(
            self.db.execute("SELECT site_id FROM members WHERE id=2").fetchone()[0],
            2,
        )

    def test_chat_button_cannot_bypass_location_check(self):
        with self.db:
            result, _ = handle(
                self.db,
                {"from": self.user, "text": COME},
                owner=1,
                username="test_bot",
                now=1_800_000_000,
            )
        self.assertIn("Mini App", result)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM shifts").fetchone()[0], 0)

    def test_existing_database_gets_location_columns_without_losing_shifts(self):
        legacy_path = Path(self.temp_dir.name) / "legacy.sqlite3"
        with closing(sqlite3.connect(legacy_path)) as legacy:
            legacy.executescript("""
                CREATE TABLE members(id INTEGER PRIMARY KEY,name TEXT NOT NULL,role TEXT NOT NULL,rate INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE shifts(id INTEGER PRIMARY KEY,member INTEGER,begin INTEGER NOT NULL,finish INTEGER,rate INTEGER NOT NULL);
                INSERT INTO members VALUES(9,'Old worker','employee',0);
                INSERT INTO shifts VALUES(1,9,100,200,0);
            """)
        with closing(database(legacy_path)) as migrated:
            shift = migrated.execute("SELECT * FROM shifts WHERE id=1").fetchone()
            self.assertEqual((shift["begin"], shift["finish"]), (100, 200))
            self.assertIn("check_in_lat", shift.keys())
            self.assertIn("site_id", {row["name"] for row in migrated.execute("PRAGMA table_info(members)")})


if __name__ == "__main__":
    unittest.main()
