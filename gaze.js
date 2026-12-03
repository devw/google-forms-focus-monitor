function setupGaze(root, { onSample = () => {}, onStop = () => {}, keepOnHide = false, examActive = () => false } = {}) {
  const byId = id => root.querySelector("#gaze-" + id);
  const start = byId("start"), stop = byId("stop"), status = byId("status"), target = byId("target");
  const begin = byId("begin");
  const video = root.querySelector("video");
  const base = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
  const model = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
  const points = [[50,50],[7,50],[93,50],[50,7],[50,93]];
  const highSensitivity = root.dataset.gazeSensitivity === "high";
  const calibrationSamples = highSensitivity ? 9 : 5;
  let spreads = [];
  let generation = 0, stream, detector, interval, calibration = [], samples = [], lastTime = -1;

  function showStatus(message, tone = "instruction") {
    message = translate(message);
    if (status.dataset.tone !== tone) status.dataset.tone = tone;
    if (status.textContent !== message) status.textContent = message;
  }

  function calibrationPrompt(ready) {
    const position = ["in the centre", "on the left", "on the right", "at the top", "at the bottom"][calibration.length];
    return translate("Step {step} of 5. Look at the green dot {position}.")
      .replace("{step}", calibration.length + 1).replace("{position}", translate(position)) +
      " " + translate(ready ? "Click the dot." : "Hold your head still.");
  }

  function finish(message, tone = "warning") {
    generation++;
    onStop(translate(message));
    clearInterval(interval);
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.hidden = begin.hidden = true;
    video.classList.remove("tracking");
    video.srcObject = null;
    detector?.close();
    detector = null;
    target.hidden = stop.hidden = true;
    start.hidden = false;
    showStatus(message, tone);
  }

  function aim() {
    const [x,y] = points[calibration.length];
    target.style.left = x + "%";
    target.style.top = y + "%";
    target.hidden = false;
    target.disabled = true;
    samples = [];
    showStatus(calibrationPrompt(false));
  }

  function eye(p, iris, left, right, top, bottom) {
    const w = p[right].x - p[left].x, h = p[bottom].y - p[top].y;
    if (w < .005 || h < .0025) return null;
    return [(p[iris].x-p[left].x)/w, (p[iris].y-p[top].y)/h];
  }

  function median(values) {
    return values.sort((a,b) => a-b)[Math.floor(values.length / 2)];
  }

  function inQuizFullscreen() {
    return document.fullscreenElement === document.documentElement;
  }

  function sample(directions) {
    if (!inQuizFullscreen()) {
      samples = [];
      return "unavailable";
    }
    if (video.readyState < 2 || video.currentTime === lastTime) {
      if (!keepOnHide || !target.hidden) showStatus("Waiting for camera frames.", "warning");
      samples = [];
      target.disabled = true;
      return "unavailable";
    }
    lastTime = video.currentTime;
    if (document.hidden) { samples = []; return "unavailable"; }
    const face = detector.detectForVideo(video, performance.now()).faceLandmarks[0];
    const a = face && eye(face,468,33,133,159,145);
    const b = face && eye(face,473,362,263,386,374);
    if (!a || !b) {
      if (!keepOnHide || !target.hidden) showStatus("Estimate unavailable. Face the camera so both eyes are visible.", "warning");
      samples = [];
      target.disabled = true;
      return;
    }
    samples.push([(a[0]+b[0])/2, (a[1]+b[1])/2]);
    const needed = target.hidden ? 5 : calibrationSamples;
    while (samples.length > needed) samples.shift();
    if (samples.length < needed) return;
    if (!target.hidden) {
      target.disabled = false;
      showStatus(calibrationPrompt(true));
      return;
    }
    for (const axis of [0, 1]) {
      const values = calibration.map(p => p[axis]);
      const low = Math.min(...values), high = Math.max(...values);
      const margin = (high-low)*.15;
      const value = median(samples.map(p => p[axis]));
      if (value >= low - margin && value <= high + margin) continue;
      // Use the participant's calibration to account for mirrored camera axes.
      const first = values[1 + 2 * axis];
      const second = values[2 + 2 * axis];
      const nearerFirst = Math.abs(value - first) < Math.abs(value - second);
      const labels = axis === 0 ? ["left", "right"] : ["up", "down"];
      directions.push(labels[nearerFirst ? 0 : 1]);
    }
    const outside = directions.length > 0;
    if (!keepOnHide || !target.hidden) showStatus(outside ? "Estimated gaze outside the calibrated range." : "Estimated gaze within the calibrated range.");
    return outside ? "outside" : "within";
  }

  target.onclick = () => {
    if (!inQuizFullscreen() || samples.length < calibrationSamples) return;
    const centre = [0,1].map(axis => median(samples.map(p => p[axis])));
    spreads.push([0,1].map(axis => median(samples.map(p => Math.abs(p[axis] - centre[axis])))));
    calibration.push(centre);
    if (calibration.length < points.length) return aim();
    target.hidden = video.hidden = true;
    const failedAxes = [0,1].filter(axis => {
      const mid = calibration[0][axis], first = calibration[1+2*axis][axis]-mid, second = calibration[2+2*axis][axis]-mid;
      const noise = Math.max(spreads[0][axis], spreads[1+2*axis][axis], spreads[2+2*axis][axis]);
      const minimum = highSensitivity ? Math.max(.006, 2 * noise) : .015;
      return first*second >= 0 || Math.min(Math.abs(first),Math.abs(second)) < minimum;
    });
    if (failedAxes.length) {
      const directions = failedAxes.map(axis => translate(axis === 0 ? "left and right" : "up and down")).join(", ");
      finish(translate("Calibration could not distinguish {directions}. Try again. Look directly at each dot and hold still until you can click it.")
        .replace("{directions}", directions));
      return;
    }
    samples = [];
    showStatus("Calibration complete.");
  };

  function showFailure(stage, error) {
    console.error("[gaze-check]", stage, error);
    const hints = {
      NotAllowedError: "Allow camera access for this site and browser in your system settings.",
      NotFoundError: "Connect or enable a camera and retry.",
      NotReadableError: "Check whether another app is using the camera."
    };
    const hint = stage === "Fullscreen" ? "Enable fullscreen in your browser and retry calibration." : stage === "Camera access" && hints[error?.name];
    finish(translate("Failed") + " – " + translate(stage) + " (" + (error?.name || "Error") + "). " +
      translate(hint || "See the browser console for details."));
  }

  start.onclick = async () => {
    const run = ++generation;
    start.hidden = true;
    stop.hidden = false;
    showStatus("Entering fullscreen for calibration…");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      console.warn("[gaze-check] Camera API unavailable.");
      return finish("Camera API unavailable. Open the HTTPS quiz link or localhost in a camera-capable browser.");
    }
    let stage = "Fullscreen";
    try {
      if (!inQuizFullscreen()) await document.documentElement.requestFullscreen();
      if (run !== generation) return;
      if (!inQuizFullscreen()) return finish("Fullscreen is required for calibration. Please try again.");
      stage = "Camera access";
      showStatus("Allow camera access to begin.");
      const camera = await navigator.mediaDevices.getUserMedia({audio:false, video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:10}}});
      if (run !== generation) { camera.getTracks().forEach(track => track.stop()); return; }
      stream = camera;
      camera.getVideoTracks()[0].addEventListener("ended", () => {
        if (generation === run) finish("Camera disconnected.");
      });
      video.srcObject = stream;
      stage = "Camera playback";
      await video.play();
      if (run !== generation) return;
      stage = "Model loading";
      video.hidden = false;
      showStatus("Centre your face in the oval with both eyes visible. Loading the gaze check…");
      video.scrollIntoView({ block: "nearest" });
      const {FaceLandmarker, FilesetResolver} = await import(base + "/vision_bundle.mjs");
      const files = await FilesetResolver.forVisionTasks(base + "/wasm");
      if (run !== generation) return;
      const task = await FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:model},runningMode:"VIDEO",numFaces:1});
      if (run !== generation) { task.close(); return; }
      if (!inQuizFullscreen()) {
        task.close();
        return finish("Fullscreen ended. Restart calibration to use the quiz screen size.");
      }
      detector = task;
      calibration = [];
      spreads = [];
      lastTime = -1;
      showStatus("Centre your face in the oval with both eyes visible. Select Start calibration, then look at each green dot and keep your head still.");
      begin.hidden = false;
      begin.scrollIntoView({ block: "nearest" });
    } catch (error) { if (run === generation) showFailure(stage, error); }
  };
  begin.onclick = () => {
    if (begin.hidden || !detector || !inQuizFullscreen()) return;
    begin.hidden = true;
    video.classList.add("tracking");
    aim();
    status.scrollIntoView({ block: "nearest" });
    interval = setInterval(() => {
      const directions = [];
      try { onSample(sample(directions) || "unavailable", directions); } catch (error) { showFailure("Gaze estimation", error); }
    }, 200);
  };
  document.addEventListener("fullscreenchange", () => {
    if (!inQuizFullscreen() && !stop.hidden && !examActive()) {
      finish("Fullscreen ended before the quiz. Restart calibration to use the quiz screen size.");
    }
  });
  stop.onclick = () => finish("Camera stopped.", "instruction");
  document.addEventListener("visibilitychange", () => { if (document.hidden && !keepOnHide && !stop.hidden) finish("Camera stopped.", "instruction"); });
  window.addEventListener("pagehide", () => finish("Camera stopped.", "instruction"));
  return {
    ready: () => Boolean(inQuizFullscreen() && detector && calibration.length === points.length),
    busy: () => !stop.hidden,
    stop: () => finish("Camera stopped.", "instruction")
  };
}
