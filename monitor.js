const el = id => document.getElementById(id);
let session;
let hiddenAt;
const hosted = el("welcome").dataset;
const storageKey = "focus-monitor:pending:" + location.pathname;
let pending = [];
let sending = false;
let storageAvailable = true;
let gaze;
let gazePeriod;
const gazeTotals = { outside: 0, unavailable: 0 };

let warningState;
let warningSince;

function showGazeWarning(message) {
  const warning = el("gaze-warning");
  if (warning.textContent === message) return;
  warning.hidden = !message;
  warning.textContent = message;
}

function updateGazeWarning(state, now) {
  if (state !== warningState) {
    warningState = state;
    warningSince = now;
    showGazeWarning("");
  }
  // Ignore brief blinks and transient estimates in the UI only.
  if (state === "paused" || state === "within" || now - warningSince < 1500) return;
  if (state === "outside") {
    showGazeWarning(translate("Estimated gaze outside the calibrated range.") + " " + translate("Check your position."));
  } else {
    showGazeWarning(translate("Gaze estimate unavailable") + ". " + translate("Keep both eyes visible."));
  }
}

function collectGaze(state) {
  if (!gazePeriod) return;
  const now = performance.now();
  updateGazeWarning(document.hidden || !document.fullscreenElement ? "paused" : state, now);
  const elapsed = now - gazePeriod.time;
  // A suspended tab provides no observations during the sampling gap.
  const observed = Math.min(elapsed, 500);
  if (gazePeriod.state in gazeTotals) gazeTotals[gazePeriod.state] += observed;
  gazeTotals.unavailable += elapsed - observed;
  gazePeriod.time = now;
  gazePeriod.state = state;
  if (now - gazePeriod.flushed >= 30000) flushGaze();
}

function flushGaze() {
  for (const [key, type] of [["outside", "Gaze outside calibrated range"], ["unavailable", "Gaze estimate unavailable"]]) {
    const ms = Math.round(gazeTotals[key]);
    if (ms > 0) recordEvent(type, ms);
    gazeTotals[key] = 0;
  }
  gazePeriod.flushed = performance.now();
}

if (hosted.ticket && el("gaze-options")) {
  el("gaze-options").hidden = false;
  gaze = setupGaze(el("gaze-options"), {
    keepOnHide: true,
    examActive: () => Boolean(session),
    onSample: collectGaze,
    onStop(message) {
      if (!gazePeriod) return;
      collectGaze("unavailable");
      flushGaze();
      gazePeriod = null;
      showGazeWarning(message);
      el("exam-camera-stop").hidden = true;
      recordEvent("Camera monitoring stopped");
    }
  });
  el("exam-camera-stop").onclick = gaze.stop;
}
if (hosted.ticket) {
  el("fullscreen-reminder").hidden = false;
  if (hosted.title) {
    document.title = hosted.title === "Fullscreen Exam" ? translate(hosted.title) : hosted.title;
    el("welcome").querySelector("h1").textContent = document.title;
  }
  const notice = el("notice");
  notice.style.whiteSpace = "pre-line";
  notice.textContent = translate(hosted.message).replace(/<br\s*\/?\s*>/gi, "\n");
  notice.hidden = !notice.textContent.trim();
  el("name-field").hidden = false;
  el("first-name").disabled = false;
  el("last-name").disabled = false;
  const params = new URL(hosted.form).searchParams;
  const templateValues = [...params].filter(([key]) => /^entry\.\d+$/.test(key)).map(([, value]) => value);
  const emailConfigured = templateValues.includes("student@example.com") || params.has("emailAddress");
  el("email").disabled = false;
  el("email").required = emailConfigured;
  el("email-field").hidden = false;
  const studentIdConfigured = templateValues.includes("STUDENT_ID");
  el("student-id").disabled = !studentIdConfigured;
  el("student-id-field").hidden = !studentIdConfigured;
  el("form-choice").hidden = true;
  el("url").disabled = true;
  try {
    pending = JSON.parse(sessionStorage.getItem(storageKey) || "[]");
    if (!Array.isArray(pending)) pending = [];
  } catch { pending = []; }
  window.addEventListener("online", flush);
  setInterval(flush, 4000);
  flush();
}
function persist() {
  try {
    if (pending.length) sessionStorage.setItem(storageKey, JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey);
  } catch { storageAvailable = false; }
}
async function flush() {
  if (sending || !pending.length) return;
  sending = true;
  try {
    while (pending.length) {
      const { ticket, event } = pending[0];
      const response = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + ticket },
        body: JSON.stringify(event),
        keepalive: true
      });
      if (!response.ok) throw new Error(String(response.status));
      pending.shift();
      persist();
    }
    el("delivery").hidden = true;
  } catch {
    el("delivery").textContent = storageAvailable
      ? translate("Events awaiting delivery. Keep this tab open to retry.")
      : translate("Events awaiting delivery in memory. Keep this page open to retry.");
    el("delivery").hidden = false;
  } finally { sending = false; }
}
const sharedForm = new URLSearchParams(location.hash.slice(1)).get("form");
if (sharedForm) el("url").value = sharedForm;

function recordEvent(type, durationMs) {
  const event = { type, timestamp: new Date().toISOString() };
  if (durationMs !== undefined) event.durationMs = durationMs;
  if (type === "Session started" && hosted.ticket) Object.assign(event, session.details);
  session.events.push(event);
  if (hosted.ticket) {
    pending.push({ ticket: hosted.ticket, event: { ...event, student: session.student, seq: session.events.length } });
    persist();
    flush();
  }
}

let observationInterval;
let focusLostAt = null;
let lastDisplayState;

function observeFocus() {
  if (!session) return;
  // hasFocus includes a focused descendant frame, including the embedded quiz.
  if (document.hasFocus()) {
    if (focusLostAt !== null) {
      recordEvent("Window focus returned", Math.round(performance.now() - focusLostAt));
      focusLostAt = null;
    }
  } else if (focusLostAt === null) {
    focusLostAt = performance.now();
    recordEvent("Window focus lost");
  }
}

function observeDisplay() {
  if (!session) return;
  let state = "Display status unavailable";
  try {
    const policy = document.permissionsPolicy || document.featurePolicy;
    const extended = window.screen.isExtended;
    if (typeof extended === "boolean" && (!policy || policy.allowsFeature("window-management"))) {
      state = extended ? "Extended desktop detected" : "Extended desktop not reported";
    }
  } catch { /* Some browsers restrict access to screen information. */ }
  if (state !== lastDisplayState) {
    lastDisplayState = state;
    recordEvent(state);
  }
}

// Let the browser finish moving focus between the wrapper and the iframe.
for (const type of ["focus", "blur"]) window.addEventListener(type, () => setTimeout(observeFocus, 0));
window.screen?.addEventListener?.("change", observeDisplay);

let timerInterval;
function updateCountdown() {
  const seconds = Math.max(0, Math.ceil((session.deadline - Date.now()) / 1000));
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  el("countdown").textContent = seconds ? `${translate("Time left")}: ${minutes}:${remainder}` : translate("Time is up: 00:00");
  el("minute-hand").style.transform = `rotate(${(seconds % 3600) / 10}deg)`;
  el("second-hand").style.transform = `rotate(${(seconds % 60) * 6}deg)`;
  if (!seconds) clearInterval(timerInterval);
}

async function enterFullscreen() {
  try {
    await document.documentElement.requestFullscreen();
  } catch {
    el("status").textContent = translate("Fullscreen unavailable. The quiz can continue.");
    if (!session) return;
    if (el("exit-warning").hidden) {
      el("exit-message").textContent = translate("Fullscreen is unavailable. You can try again.");
      el("exit-warning").hidden = false;
    }
  }
}

function prefillStudentFields(url, { firstName, lastName, email, studentId }, attempt) {
  const values = new Map([
    ["FIRST_NAME", firstName],
    ["LAST_NAME", lastName],
    ["STUDENT_ID", studentId],
    ["student@example.com", email],
    ["MONITOR_ATTEMPT", attempt]
  ]);
  const hasEmailQuestion = [...url.searchParams].some(([key, marker]) => /^entry\.\d+$/.test(key) && marker === "student@example.com");
  if (email && (url.searchParams.has("emailAddress") || !hasEmailQuestion)) {
    url.searchParams.set("emailAddress", email);
  }
  for (const [key, marker] of [...url.searchParams]) {
    if (!/^entry\.\d+$/.test(key)) continue;
    if (values.has(marker)) url.searchParams.set(key, values.get(marker));
    else url.searchParams.delete(key);
  }
}

el("setup").addEventListener("submit", event => {
  event.preventDefault();
  const url = new URL(hosted.form || el("url").value);
  if (url.origin !== "https://docs.google.com" || !/^\/forms\/d\/(?:e\/)?[\w-]+\/viewform\/?$/.test(url.pathname)) {
    el("error").textContent = translate("Paste the full docs.google.com respondent link ending in /viewform.");
    return;
  }
  const student = hosted.ticket?.split(".")[0];
  const details = {};
  if (hosted.ticket) {
    for (const id of ["first-name", "last-name"]) {
      const input = el(id);
      const value = input.value.trim();
      if (!value || /[\x00-\x1f\x7f-\x9f]/u.test(value)) {
        el("error").textContent = translate("Enter your first and last name.");
        input.focus();
        return;
      }
      details[input.name] = value;
    }
    details.fullName = details.firstName + " " + details.lastName;
  }
  if (hosted.ticket && el("email").value.trim()) details.email = el("email").value.trim();
  if (!el("student-id").disabled) {
    details.studentId = el("student-id").value.trim();
    if (!details.studentId || /[\x00-\x1f\x7f-\x9f]/u.test(details.studentId)) {
      el("error").textContent = translate("Enter your student ID.");
      el("student-id").focus();
      return;
    }
  }
  if (gaze?.busy() && !gaze.ready()) {
    el("error").textContent = translate("Finish calibration or select Stop camera to begin without it.");
    return;
  }
  if (student) prefillStudentFields(url, details, student);
  session = { events: [], student, details, deadline: Date.now() + Number(hosted.minutes || 15) * 60000 };
  updateCountdown();
  timerInterval = setInterval(updateCountdown, 1000);
  hiddenAt = null;
  recordEvent("Session started");
  if (gaze?.ready()) {
    const now = performance.now();
    gazePeriod = {time: now, flushed: now, state: "unavailable"};
    el("exam-camera-stop").hidden = false;
    recordEvent("Camera monitoring started");
  }
  lastDisplayState = undefined;
  focusLostAt = null;
  observeDisplay();
  observationInterval = setInterval(() => {
    observeFocus();
    observeDisplay();
  }, 500);
  if (hosted.ticket) url.searchParams.set("hl", document.documentElement.lang);
  url.searchParams.set("embedded", "true");
  el("quiz").src = url.href;
  el("welcome").hidden = true;
  el("exam").hidden = false;
  if (document.fullscreenElement === document.documentElement) updateFullscreenStatus();
  else enterFullscreen();
});

function updateFullscreenStatus() {
  if (!session) return;
  const full = Boolean(document.fullscreenElement);
  el("status").textContent = full ? translate("Fullscreen active") : translate("Fullscreen exited");
  recordEvent(full ? "Entered fullscreen" : "Exited fullscreen");
  const warning = el("exit-warning");
  warning.hidden = full;
  if (!full) {
    el("exit-message").textContent = hosted.ticket
      ? translate("You have left fullscreen. Your instructor can review this event and may take it into account when grading.")
      : translate("You have left fullscreen. This event is recorded in your session log.");
  }
}
document.addEventListener("fullscreenchange", updateFullscreenStatus);

document.addEventListener("visibilitychange", () => {
  if (!session) return;
  if (document.hidden) collectGaze("unavailable");
  if (!document.hidden) updateCountdown();
  if (document.hidden && hiddenAt === null) {
    hiddenAt = performance.now();
    recordEvent("Page hidden");
  } else if (!document.hidden && hiddenAt !== null) {
    recordEvent("Page visible again", Math.round(performance.now() - hiddenAt));
    hiddenAt = null;
  }
});

el("resume").addEventListener("click", enterFullscreen);
el("finish").addEventListener("click", () => {
  if (!confirm(translate("Finish monitoring? Submit your answers inside Google Forms first."))) return;
  clearInterval(timerInterval);
  clearInterval(observationInterval);
  observeFocus();
  if (gazePeriod) gaze.stop();
  recordEvent("Session finished");
  const events = session.events;
  session = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  el("log")?.replaceChildren(...events.map(event => {
    const item = document.createElement("li");
    const duration = event.durationMs === undefined ? "" : " (" + (event.durationMs / 1000).toFixed(1) + " s)";
    item.textContent = event.timestamp + " — " + translate(event.type) + duration;
    return item;
  }));
  el("exam").hidden = true;
  el("quiz").removeAttribute("src");
  el("summary").hidden = false;
});
el("again")?.addEventListener("click", () => location.reload());

window.addEventListener("pagehide", event => {
  if (hosted.ticket && session && !event.persisted) recordEvent("Page closed");
});
