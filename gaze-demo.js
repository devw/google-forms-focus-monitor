// One episode per direction. A diagonal can cross two limits concurrently.
const active = new Map();
const live = document.getElementById("directions");
const failure = document.getElementById("save-error");
let session;
let previous;

async function save(event, duration) {
  const body = JSON.stringify({ ...event, duration });
  for (let retry = 0; retry < 2; retry++) {
    try {
      const response = await fetch("/episode", { method: "POST", body, keepalive: true });
      if (response.ok) return;
    } catch { /* Retry the same episode ID. */ }
  }
  failure.textContent = translate("Saving failed. Check the local report.");
}

function updateEpisodes(directions, now) {
  const gap = previous !== undefined && now - previous > 500;
  for (const [direction, record] of active) {
    const ended = gap || !directions.includes(direction);
    const duration = Math.floor((gap ? previous : now) - record.start);
    if (duration >= 2000 && (ended || duration - record.saved >= 1000)) {
      save(record.event, duration);
      record.saved = duration;
    }
    if (ended) active.delete(direction);
  }
  for (const direction of directions) {
    if (active.has(direction)) continue;
    const event = { session, id: crypto.randomUUID(), direction, started: Date.now() };
    active.set(direction, { event, start: now, saved: 0 });
  }
  previous = now;
  const labels = [...active.values()].filter(record => record.saved)
    .map(record => translate(record.event.direction));
  const message = labels.length ? translate("Estimated direction") + " · " + labels.join(" + ") : "";
  if (live.textContent !== message) live.textContent = message;
}

setupGaze(document.querySelector("main"), {
  onSample(state, directions) {
    session ??= crypto.randomUUID();
    updateEpisodes(directions, performance.now());
  },
  onStop() {
    updateEpisodes([], performance.now());
    session = undefined;
  }
});
