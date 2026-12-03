# Google Forms Focus Monitor

Run a Google Forms quiz in fullscreen and see when each student's quiz page was hidden. Students use their usual browser. Google Forms handles answers and submission. This project records browser events around the embedded form.

## Self-host a class session

### First-time setup

Students only need a browser. On the teacher's computer, install:

- Git to clone the repository and download updates.
- Node.js **24 or later** with the built-in SQLite module.
- **cloudflared**, the Cloudflare Tunnel client, to generate the public HTTPS quiz link. Local and LAN sessions can use `--local`.

For macOS with Homebrew, install Node 24 and select it in the terminal where you will start the quiz:

```sh
brew install node@24
export PATH="$(brew --prefix node@24)/bin:$PATH"
```

The export applies to the current shell. If you use nvm on macOS or Linux, you can run `nvm install 24` and `nvm use 24` instead. Installers for other systems are available from [Node.js](https://nodejs.org/en/download).

Verify the active runtime in that same terminal:

```sh
node --version
node -e "require('node:sqlite'); console.log('SQLite OK')"
```

If Node 20 reports `ERR_UNKNOWN_BUILTIN_MODULE` for `node:sqlite`, switch to Node 24 or later and repeat the checks. The server uses built-in modules and requires no npm install step.

For public sessions on macOS, install and verify the tunnel client in the same terminal:

```sh
brew install cloudflared
cloudflared --version
```

If startup reports `spawn cloudflared ENOENT`, check `command -v cloudflared`. Once the executable is on your PATH and the version command succeeds, rerun the quiz command. The server starts the tunnel automatically. For other platforms, see the [Cloudflare downloads](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/).

### Configure the quiz

On a fresh checkout, create the local configuration:

```sh
git clone https://github.com/devw/google-forms-focus-monitor.git
cd google-forms-focus-monitor
cp .env.example .env
```

Open `.env` in a text editor. Set `FORM_URL` to the full respondent link ending in `/viewform`. Set `QUIZ_TITLE="DBMS Final Exam"` to customize the welcome heading and browser tab title (default `Fullscreen Exam`). For a local trial, leave `HOST=127.0.0.1`. For a classroom on your network, set `HOST=0.0.0.0`. Set `PORT` to an available port (default 8000). Then run:

```sh
node --env-file=.env server.mjs
```

Set `QUIZ_WELCOME_MESSAGE` in `.env` to replace the entire hosted welcome message, including the monitoring notice. Use `<br>` for a line break or `<br><br>` for a blank line. Restart the server after editing the file.

Set `ENABLE_WEBCAM=false` to remove camera controls, calibration and the practice page. If your custom `QUIZ_WELCOME_MESSAGE` mentions the camera, edit that text too. Set `ENABLE_CLOUDFLARE_TUNNEL=false` to skip Cloudflare. Use `HOST=127.0.0.1` for access only from this computer or `HOST=0.0.0.0` for LAN access. Both feature flags default to true and take effect after a server restart. The `--local` option always skips the tunnel.

### Countdown and command-line options

For a 30-minute exam, start the server with this command:

```sh
node --env-file=.env server.mjs --minutes 30
```

Replace `30` with a positive whole number of minutes. Omitting `--minutes` gives each student 15 minutes. The countdown starts when the student selects **Start quiz**. At zero, the clock displays **Time is up** and the student can still submit the form.

| Option | Example command | Effect |
| --- | --- | --- |
| `--minutes N` | `node --env-file=.env server.mjs --minutes 25` | Start a public quiz with a 25-minute countdown. |
| `--local` | `node --env-file=.env server.mjs --local --minutes 25` | Run the quiz on the configured host and port without starting Cloudflare. |
| `--report` | `node server.mjs --report` | Print the local event report and exit. |
| `--clear-report` | `node server.mjs --clear-report` | Permanently clear the local report and exit. |

### Running a class session

The server starts a Cloudflare Quick Tunnel and prints **Public quiz** when the tunnel connects. Share that HTTPS URL with students. Keep the computer awake and the terminal open. Ctrl+C stops the server and tunnel. A new run creates a new public URL. Anyone with that URL can start a quiz attempt.

For a local or LAN session, run `node --env-file=.env server.mjs --local`. Share the printed local URL with devices that can reach the configured host and port.

1. Students open the class link, enter their given names in **First Name** and their family name in **Last Name**, and select **Start quiz**. The teacher report shows this self-reported name under `nome_completo` as soon as the start event reaches the server.
2. The session continues after a fullscreen exit. Students can return to fullscreen without reloading the quiz.
3. Students submit their answers inside Google Forms, then select **Finish session** to end monitoring. By default students see their event timeline and a **Start another session** button. In `.env`, set `SHOW_SESSION_LOG=false` to hide the timeline or `SHOW_RESTART_BUTTON=false` to hide the button. Both settings apply independently to the hosted finish screen. The teacher can still view all recorded events.
4. The teacher can read all received events at any time in a second terminal on the host:

```sh
node server.mjs --report
```

The report is local to the teacher's machine. It groups events by student and attempt and includes UTC timestamps and hidden durations in milliseconds. Rerun the command to refresh it. The attempt column distinguishes reloads or repeated attempts by the same identifier.

To start with an empty local report, finish any active attempts and close their tabs, then run:

```sh
node server.mjs --clear-report
```

This permanently clears all local events, participant details and imported email addresses. The class link and quiz configuration can be reused. Responses submitted to Google Forms are managed separately.

## Student language and webcam feedback

Set `QUIZ_LANGUAGE=it`, `fr` or `en` (default) in `.env` and restart the server. The welcome page, calibration, exam toolbar, session log and standalone camera check use this language. Write custom titles and instructions in the chosen language, or omit those settings for translated defaults. Google Forms receives a language preference. Authored questions keep their original language.

Successful calibration shows a confirmation before the quiz. During the quiz, a toolbar warning appears after about 1.5 seconds outside the calibrated range or without an estimate. It clears when the estimate returns within range. This delay only affects the display. The practice page shows live feedback.

## Prefill the student name in Google Forms

In the Google Forms editor, choose **Pre-fill form**. Type `FIRST_NAME` into the First Name answer and `LAST_NAME` into Last Name. Copy the generated full link to `FORM_URL` in your local `.env`, restart the server, and distribute the printed class URL. The monitor substitutes the student's name before opening the embedded form. The student can review both answers. Each input fills its corresponding answer, preserving compound given and family names.

For Student ID, use `STUDENT_ID` as the sample answer. For a short-answer email question, enter `student@example.com`. For Google's built-in responder-entered email, if the generated link omits the email field, append `&emailAddress=student@example.com` to the existing prefilled URL. Check this behavior on your form; verified Google accounts require sign-in. The hosted welcome page always offers an email input. It is required when the URL configures an email field and optional otherwise. When a student enters an email without a configured short-answer email question, the monitor passes it as `emailAddress` for forms using responder-entered email. Name and Student ID prefill need the corresponding `entry` parameters even when the webcam is disabled. The local report includes the entered email and student ID immediately.

## Match names from submitted Google Forms responses

Add a short-answer question titled `Monitor attempt` and generate a prefilled respondent URL with `MONITOR_ATTEMPT` as its sample answer. Keep the two name markers if desired and leave other answers blank. Put the complete link in `FORM_URL`, restart the server, and use the newly printed class link. A plain URL supports the live named report. Use the prefilled attempt code for exact matching with submitted answers.

The monitor prefills the attempt code. Students review their prefilled names and enter their Student ID in Google Forms. After submission, download the response CSV, unzip it, and run:

```sh
python3 import_responses.py ~/Downloads/responses.csv
node server.mjs --report
```

The importer matches the exact attempt code and reads available identity columns. Email is optional. Override headers with `--first-name-column`, `--last-name-column`, `--student-id-column`, `--email-column` or `--attempt-column` if they differ. Before import, new hosted attempts show the name entered on the welcome screen alongside the generated attempt code. Duplicate or unknown codes are skipped. Keep the CSV outside the repository.

## Static demo

Publish the repository on GitHub Pages or serve just the two frontend files locally:

```sh
demo_dir=$(mktemp -d)
cp index.html monitor.js "$demo_dir/"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$demo_dir"
```

Open `http://localhost:8080` and paste a Google Forms respondent URL. To prefill a shared static link, append `#form=` followed by the URL-encoded respondent URL. Events stay in the tab until reload. The static demo makes no event POSTs.

## Optional camera gaze check

For smaller eye movements, set `GAZE_CALIBRATION_SENSITIVITY=high` in `.env` and restart Node. Look directly at each dot until it becomes clickable. High sensitivity uses nine samples per target and a smaller minimum separation adjusted for measured variation. The default `standard` uses five samples. Both modes report which directions could not be distinguished.

In the hosted welcome screen, choose **Enable camera and calibrate** to opt in. The calibration button enters fullscreen before the first target. Stay in fullscreen through all five targets and press **Start quiz** in the same tab. The camera stays active until **Stop camera**, **Finish session**, or page exit. Students can also start without enabling the camera. HTTPS or localhost is required.

MediaPipe runs on the student device. The report receives camera start/stop events and up to two accumulated durations every 30 seconds and when monitoring stops. Sum `duration_ms` for each event type per attempt. Outside-range and unavailable estimates are separate. Hidden tabs, gaps in sampling and lost eye landmarks can produce unavailable time. Results depend on lighting, head position and calibration. The server receives no images or coordinates. The standalone `/gaze-check` remains available for local practice.

## How monitoring works

| Signal | What it records |
| --- | --- |
| Fullscreen change | Entry or exit, including when a student chooses to return |
| Desktop configuration | Reports an extended desktop, no extension reported, or unavailable. Records changes during the session. |
| Window focus | Records observed focus losses and returns, with the interval in milliseconds on return. This can overlap with hidden-tab time. The destination window and monitor are unknown. |
| Page visibility | The time the page becomes hidden and the interval until it becomes visible again |
| Session lifecycle | Start, explicit finish, and a best-effort page-close event |

A hidden page may mean that the student switched tabs or minimized the browser. It doesn't identify another website or prove misconduct. Clicking a question inside the form doesn't count as leaving. Opening the original Google Forms URL directly bypasses the surrounding page. Browser crashes or a closed offline tab can leave gaps.

In hosted mode the browser POSTs events to a same-origin endpoint. Each visit receives its own signed write token. Events carry sequence numbers so retries do not duplicate records. Pending events retry while the tab is open and can survive a reload in the same tab when session storage is available. Treat the class link as an invitation: anyone who receives it can start an attempt. The form URL and event endpoint are necessarily visible in the participant's browser.

Local configuration lives in `.env`. The SQLite database and signing key live in `data/`. Git ignores both locations. The server exposes only the class page, frontend script and event intake. The register has no HTTP read endpoint. Keep local files private.

## Contributing

Test with a sample form and fictitious identifiers. Try answering a question, switching tabs, pressing Escape and returning to fullscreen. Verify the event sequence in the local report and confirm that submissions reach Google Forms. For sign-in-required quizzes, check the embedded Google sign-in flow using your students' browser and account settings. Include browser and operating system details when [reporting an issue](https://github.com/devw/google-forms-focus-monitor/issues).

## Local gaze demonstration for adult volunteers

Run `node --env-file=.env gaze-demo.mjs` and open http://127.0.0.1:8001 on the same computer. This standalone demo uses the quiz calibration, language and sensitivity settings. Camera activation is explicit. It runs independently of the hosted quiz and its webcam toggle. It needs internet access to load the model.

Each direction beyond the calibrated margin for at least two continuous seconds creates an episode. Directions are relative to the participant. Diagonals may produce overlapping episodes. Returning, losing the estimate or stopping the camera ends an episode. Timing is approximate (200 ms sampling and a rolling median). The screen shows current directions and the terminal prints duration updates. Stop the camera before closing the server to allow final updates.

Run `node gaze-demo.mjs --report` to see UTC start/end times, duration and random session IDs. The separate file `data/gaze-demo.sqlite` persists across restarts until manually removed with the demo stopped. No names, video or eye coordinates are stored. A direction estimate cannot identify what someone looked at.
