CREATE TABLE accounts (phone TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('admin','super')), salt TEXT NOT NULL, digest TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (token TEXT PRIMARY KEY, phone TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE entries (phone TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(phone,id));
--> statement-breakpoint
CREATE TABLE attempts (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL);
