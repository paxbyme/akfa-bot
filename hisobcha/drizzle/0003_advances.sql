CREATE TABLE advances (
  id TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES staff(id),
  day TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0),
  salary INTEGER NOT NULL CHECK(salary >= amount)
);
--> statement-breakpoint
CREATE INDEX advances_worker_day ON advances(staff_id,day);
