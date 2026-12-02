const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const dotenv = require("dotenv");
const express = require("express");

dotenv.config();

const adminPassword = process.env.ADMIN_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;
if (!adminPassword || !sessionSecret || sessionSecret.length < 32) {
  console.error("Set ADMIN_PASSWORD and a SESSION_SECRET of at least 32 characters in .env.");
  process.exit(1);
}

const app = express();
const port = Number(process.env.PORT) || 3000;
const sessionCookie = "portfolio_admin";
const sessionLifetime = 8 * 60 * 60;
const requestWindows = new Map();
const databasePath = process.env.DATABASE_PATH || path.join(__dirname, "data", "submissions.sqlite");
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const database = new Database(databasePath);
database.pragma("journal_mode = WAL");
database.exec(`
  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0
  )
`);

app.disable("x-powered-by");
app.use(express.json({ limit: "12kb" }));

function rateLimit(bucket, key, limit, windowMs) {
  const now = Date.now();
  const mapKey = `${bucket}:${key}`;
  const recent = (requestWindows.get(mapKey) || []).filter(time => now - time < windowMs);
  if (recent.length >= limit) {
    requestWindows.set(mapKey, recent);
    return false;
  }
  recent.push(now);
  requestWindows.set(mapKey, recent);
  if (requestWindows.size > 2000) {
    for (const [storedKey, timestamps] of requestWindows) {
      if (!timestamps.some(time => now - time < windowMs)) requestWindows.delete(storedKey);
    }
  }
  return true;
}

function createSessionToken() {
  const payload = Buffer.from(String(Date.now() + sessionLifetime * 1000)).toString("base64url");
  const signature = crypto.createHmac("sha256", sessionSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function validSession(req) {
  const cookie = (req.headers.cookie || "").split(";").map(part => part.trim())
    .find(part => part.startsWith(`${sessionCookie}=`));
  if (!cookie) return false;
  const token = cookie.slice(sessionCookie.length + 1);
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = crypto.createHmac("sha256", sessionSecret).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return false;
  const expiresAt = Number(Buffer.from(payload, "base64url").toString());
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

function requireAdmin(req, res, next) {
  if (!validSession(req)) return res.status(401).json({ error: "Please sign in to continue." });
  next();
}

function safeEqual(left, right) {
  const leftHash = crypto.createHash("sha256").update(left).digest();
  const rightHash = crypto.createHash("sha256").update(right).digest();
  return crypto.timingSafeEqual(leftHash, rightHash);
}

app.post("/api/contact", (req, res) => {
  if (!rateLimit("contact", req.ip, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ error: "Too many messages. Please try again later." });
  }

  const { name, email, message, website } = req.body || {};
  if (typeof website === "string" && website.trim()) return res.status(201).json({ ok: true });
  if (typeof name !== "string" || typeof email !== "string" || typeof message !== "string") {
    return res.status(400).json({ error: "Please complete all fields." });
  }

  const cleanName = name.trim();
  const cleanEmail = email.trim();
  const cleanMessage = message.trim();
  if (!cleanName || cleanName.length > 100 || !cleanEmail || cleanEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !cleanMessage || cleanMessage.length > 5000) {
    return res.status(400).json({ error: "Check the name, email, and message fields and try again." });
  }

  const result = database.prepare(`
    INSERT INTO submissions (name, email, message, submitted_at)
    VALUES (?, ?, ?, ?)
  `).run(cleanName, cleanEmail, cleanMessage, new Date().toISOString());
  res.status(201).json({ ok: true, id: result.lastInsertRowid });
});

app.post("/api/admin/login", (req, res) => {
  if (!rateLimit("login", req.ip, 10, 15 * 60 * 1000)) {
    return res.status(429).json({ error: "Too many sign-in attempts. Try again later." });
  }
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!safeEqual(password, adminPassword)) return res.status(401).json({ error: "Incorrect password." });

  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${sessionCookie}=${createSessionToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime}${secure}`);
  res.json({ ok: true });
});

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  res.setHeader("Set-Cookie", `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

app.get("/api/admin/session", (req, res) => {
  res.json({ authenticated: validSession(req) });
});

app.get("/api/admin/submissions", requireAdmin, (req, res) => {
  const submissions = database.prepare(`
    SELECT id, name, email, message, submitted_at AS submittedAt, is_read AS isRead
    FROM submissions
    ORDER BY id DESC
  `).all();
  res.json({ submissions });
});

app.patch("/api/admin/submissions/:id", requireAdmin, (req, res) => {
  if (typeof req.body?.isRead !== "boolean") return res.status(400).json({ error: "Invalid read status." });
  const result = database.prepare("UPDATE submissions SET is_read = ? WHERE id = ?")
    .run(req.body.isRead ? 1 : 0, Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: "Submission not found." });
  res.json({ ok: true });
});

app.delete("/api/admin/submissions/:id", requireAdmin, (req, res) => {
  const result = database.prepare("DELETE FROM submissions WHERE id = ?").run(Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: "Submission not found." });
  res.json({ ok: true });
});

const publicFiles = {
  "/": "index.html",
  "/index.html": "index.html",
  "/style.css": "style.css",
  "/script.js": "script.js",
  "/admin.html": "admin.html",
  "/admin.css": "admin.css",
  "/admin.js": "admin.js"
};
app.get(Object.keys(publicFiles), (req, res) => {
  res.sendFile(path.join(__dirname, publicFiles[req.path]));
});

app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && "body" in error) {
    return res.status(400).json({ error: "Invalid request." });
  }
  console.error(error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

app.listen(port, () => console.log(`Portfolio server listening at http://localhost:${port}`));