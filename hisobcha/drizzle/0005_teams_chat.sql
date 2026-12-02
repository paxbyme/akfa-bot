CREATE TABLE teams (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(phone), name TEXT NOT NULL);
--> statement-breakpoint
ALTER TABLE staff ADD COLUMN team TEXT REFERENCES teams(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE TABLE messages (id INTEGER PRIMARY KEY, admin TEXT NOT NULL REFERENCES accounts(phone), sender TEXT NOT NULL REFERENCES accounts(phone), day TEXT NOT NULL, sent INTEGER NOT NULL, text TEXT NOT NULL, object_key TEXT, filename TEXT, mime TEXT);
--> statement-breakpoint
CREATE INDEX messages_thread ON messages(admin,day,id);
