import http from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const file = name => fileURLToPath(new URL(name, import.meta.url));
process.umask(0o077);
mkdirSync(file("data"), { recursive: true });
const db = new DatabaseSync(file("data/gaze-demo.sqlite"));
db.exec(`CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY, session TEXT NOT NULL, direction TEXT NOT NULL,
  started INTEGER NOT NULL, duration_ms INTEGER NOT NULL CHECK(duration_ms >= 2000)
)`);

if (process.argv.includes("--report")) {
  console.table(db.prepare("SELECT * FROM episodes ORDER BY started, direction").all().map(row => ({
    session: row.session, start: new Date(row.started).toISOString(),
    end: new Date(row.started + row.duration_ms).toISOString(),
    direction: row.direction, seconds: row.duration_ms / 1000
  })));
  db.close();
  process.exit(0);
}

const language = (process.env.QUIZ_LANGUAGE ?? "en").trim().toLowerCase();
if (!["en", "it", "fr"].includes(language)) throw Error("QUIZ_LANGUAGE must be en, it or fr.");
const sensitivity = process.env.GAZE_CALIBRATION_SENSITIVITY === "high" ? "high" : "standard";
const page = readFileSync(file("gaze-check.html"), "utf8")
  .replace('lang="en"', 'lang="' + language + '"')
  .replace("<main>", '<main data-gaze-sensitivity="' + sensitivity + '">')
  .replaceAll("Optional gaze check", "Gaze demo")
  .replace(/<p>Try this.*?<\/p>/, "<p>Adult demo. Starting the camera enables permanent local storage of estimated directions lasting at least two seconds, timestamps and durations. Images stay in this browser. Stop the camera to end the demo.</p>")
  .replace('<a href="/">Return to quiz</a>', '<h2 id="directions" role="status"></h2><p id="save-error" role="alert"></p>')
  .replace('<script>setupGaze(document.querySelector("main"));</script>', '<script src="/gaze-demo.js"></script>');
const scripts = new Map(["i18n.js", "gaze.js", "gaze-demo.js"].map(name => ["/" + name, readFileSync(file(name))]));
const upsert = db.prepare(`INSERT INTO episodes VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET duration_ms = max(duration_ms, excluded.duration_ms)`);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const host = "127.0.0.1:8001";
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  if (req.headers.host !== host) return res.writeHead(403).end();
  if (req.method === "GET" && req.url === "/") {
    return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
  }
  if (req.method === "GET" && scripts.has(req.url)) {
    return res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }).end(scripts.get(req.url));
  }
  if (req.method !== "POST" || req.url !== "/episode") return res.writeHead(404).end();
  if (req.headers.origin !== "http://" + host) return res.writeHead(403).end();
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 512) return res.writeHead(413).end();
    }
    const { id, session, direction, started, duration } = JSON.parse(body);
    if (!uuid.test(id) || !uuid.test(session) || !["left", "right", "up", "down"].includes(direction)
        || !Number.isSafeInteger(started) || started < 0 || !Number.isSafeInteger(duration)
        || duration < 2000 || started + duration > 8.64e15) return res.writeHead(400).end();
    upsert.run(id, session, direction, started, duration);
    console.log(new Date(started).toISOString(), direction, duration / 1000, "s");
    res.writeHead(204).end();
  } catch (error) {
    console.error("Episode save failed:", error.message);
    res.writeHead(400).end();
  }
});
server.listen(8001, "127.0.0.1", () => console.log("Local gaze demo: http://" + host));
