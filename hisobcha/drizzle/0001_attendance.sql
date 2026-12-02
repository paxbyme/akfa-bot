CREATE TABLE staff (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX staff_owner_name ON staff(owner,name);
--> statement-breakpoint
CREATE TABLE attendance (staff_id TEXT NOT NULL REFERENCES staff(id), day TEXT NOT NULL, status TEXT NOT NULL, arrival TEXT, PRIMARY KEY(staff_id,day), CHECK ((status='present' AND arrival IS NOT NULL) OR (status='absent' AND arrival IS NULL)));
