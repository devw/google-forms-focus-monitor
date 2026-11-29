function setupGaze(root, { onSample = () => {}, onStop = () => {}, keepOnHide = false } = {}) {
  const byId = id => root.querySelector("#gaze-" + id);
  const start = byId("start"), stop = byId("stop"), status = byId("status"), target = byId("target");
  const video = root.querySelector("video");
  const base = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
  const model = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
  const points = [[50,50],[7,50],[93,50],[50,7],[50,93]];
  let generation = 0, stream, detector, interval, calibration = [], samples = [], lastTime = -1;

  function finish(message) {
    generation++;
    onStop();
    clearInterval(interval);
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    detector?.close();
    detector = null;
    target.hidden = stop.hidden = true;
    start.hidden = false;
    status.textContent = message;
  }

  function aim() {
    const [x,y] = points[calibration.length];
    target.style.left = x + "%";
    target.style.top = y + "%";
    target.hidden = false;
    target.disabled = true;
    samples = [];
    status.textContent = "Keep your head still. Look at the green dot, then click it (" + (calibration.length + 1) + "/5).";
  }

  function eye(p, iris, left, right, top, bottom) {
    const w = p[right].x - p[left].x, h = p[bottom].y - p[top].y;
    if (w < .005 || h < .0025) return null;
    return [(p[iris].x-p[left].x)/w, (p[iris].y-p[top].y)/h];
  }

  function median(values) {
    return values.sort((a,b) => a-b)[Math.floor(values.length / 2)];
  }

  function sample() {
    if (video.readyState < 2 || video.currentTime === lastTime) {
      status.textContent = "Waiting for camera frames.";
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
      status.textContent = "Estimate unavailable. Face the camera with both eyes visible.";
      samples = [];
      target.disabled = true;
      return;
    }
    samples.push([(a[0]+b[0])/2, (a[1]+b[1])/2]);
    if (samples.length > 5) samples.shift();
    if (samples.length < 5) return;
    if (!target.hidden) {
      target.disabled = false;
      status.textContent = "Look at the green dot and click it (" + (calibration.length + 1) + "/5).";
      return;
    }
    const outside = [0,1].some(axis => {
      const values = calibration.map(p => p[axis]);
      const low = Math.min(...values), high = Math.max(...values);
      const margin = (high-low)*.15;
      const value = median(samples.map(p => p[axis]));
      return value < low-margin || value > high+margin;
    });
    status.textContent = outside ? "Estimated gaze outside the calibrated range." : "Estimated gaze within the calibrated range.";
    return outside ? "outside" : "within";
  }

  target.onclick = () => {
    if (samples.length < 5) return;
    calibration.push([0,1].map(axis => median(samples.map(p => p[axis]))));
    if (calibration.length < points.length) return aim();
    target.hidden = true;
    if ([0,1].some(axis => {
      const mid = calibration[0][axis], first = calibration[1+2*axis][axis]-mid, second = calibration[2+2*axis][axis]-mid;
      return first*second >= 0 || Math.min(Math.abs(first),Math.abs(second)) < .015;
    })) finish("Estimate unavailable. Calibration did not distinguish the targets. You can retry or return to the quiz.");
  };

  function showFailure(stage, error) {
    console.error("[gaze-check]", stage, error);
    const hints = {
      NotAllowedError: "Allow camera access for this site and browser in your system settings.",
      NotFoundError: "Connect or enable a camera and retry.",
      NotReadableError: "Check whether another app is using the camera."
    };
    const hint = stage === "Camera access" && hints[error?.name];
    finish(stage + " failed (" + (error?.name || "Error") + "). " +
      (hint || "See the browser console for details."));
  }

  start.onclick = async () => {
    const run = ++generation;
    start.hidden = true;
    stop.hidden = false;
    status.textContent = "Allow camera access to begin.";
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      console.warn("[gaze-check] Camera API unavailable.");
      return finish("Camera API unavailable. Open the HTTPS quiz link or localhost in a camera-capable browser.");
    }
    let stage = "Camera access";
    try {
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
      status.textContent = "Camera active. Loading the gaze check…";
      const {FaceLandmarker, FilesetResolver} = await import(base + "/vision_bundle.mjs");
      const files = await FilesetResolver.forVisionTasks(base + "/wasm");
      if (run !== generation) return;
      const task = await FaceLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:model},runningMode:"VIDEO",numFaces:1});
      if (run !== generation) { task.close(); return; }
      detector = task;
      calibration = [];
      lastTime = -1;
      aim();
      interval = setInterval(() => {
        try { onSample(sample() || "unavailable"); } catch (error) { showFailure("Gaze estimation", error); }
      }, 200);
    } catch (error) { if (run === generation) showFailure(stage, error); }
  };
  stop.onclick = () => finish("Camera stopped.");
  document.addEventListener("visibilitychange", () => { if (document.hidden && !keepOnHide && !stop.hidden) finish("Camera stopped."); });
  window.addEventListener("pagehide", () => finish("Camera stopped."));
  return {
    ready: () => Boolean(detector && calibration.length === points.length),
    busy: () => !stop.hidden,
    stop: () => finish("Camera stopped.")
  };
}
