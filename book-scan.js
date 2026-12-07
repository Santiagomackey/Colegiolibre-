import { detectCover, validCorners } from "./book-scan-geometry.js";

function scaledCanvas(image, longestSide) {
  const scale = Math.min(1, longestSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function scanCover(file) {
  const dialog = document.querySelector("#cover-scanner");
  if (dialog.open) return null;
  const stage = dialog.querySelector(".scan-stage");
  const canvas = stage.querySelector("canvas");
  const overlay = stage.querySelector("svg");
  const lens = stage.querySelector(".scan-lens");
  const handles = stage.querySelector(".scan-handles");
  const hint = dialog.querySelector("#scan-hint");
  const next = dialog.querySelector('[data-action="next"]');
  const back = dialog.querySelector('[data-action="back"]');
  const listeners = new AbortController();
  const on = (el, event, fn) => el.addEventListener(event, fn, { signal: listeners.signal });
  const url = URL.createObjectURL(file);
  let source, corners, worker, result = null, preview = false, failed = false;
  let detected = false;
  function draw(image) {
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
  }
  function drawHandles() {
    overlay.querySelector("polygon").setAttribute("points", corners.map(p => p.x + "," + p.y).join(" "));
    corners.forEach((p,i) => {
      handles.children[i].style.left = 100*p.x + "%";
      handles.children[i].style.top = 100*p.y + "%";
    });
  }
  function magnify(i) {
    const point = corners[i];
    const rect = canvas.getBoundingClientRect();
    const size = Math.min(96, rect.width * .4);
    const sourceSpan = size * source.width / rect.width / 3;
    const ctx = lens.getContext("2d");
    ctx.fillStyle = "#302d2a";
    ctx.fillRect(0,0,lens.width,lens.height);
    ctx.drawImage(source, point.x*source.width-sourceSpan/2, point.y*source.height-sourceSpan/2,
      sourceSpan,sourceSpan,0,0,lens.width,lens.height);
    const mid = lens.width / 2;
    ctx.beginPath();
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      ctx.moveTo(mid+dx*5,mid+dy*5);
      ctx.lineTo(mid+dx*23,mid+dy*23);
    }
    ctx.strokeStyle = "#37271f"; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = "white"; ctx.lineWidth = 2; ctx.stroke();
    lens.style.width = size + "px";
    lens.style.right = point.x < .5 ? "4px" : "auto";
    lens.style.left = point.x < .5 ? "auto" : "4px";
    lens.hidden = false;
  }
  function move(i,x,y) {
    const candidate = corners.slice();
    candidate[i] = { x:Math.max(0,Math.min(1,x)), y:Math.max(0,Math.min(1,y)) };
    if (validCorners(candidate)) { corners = candidate; drawHandles(); }
  }
  function edit() {
    lens.hidden = true;
    preview = false;
    overlay.hidden = false;
    overlay.style.display = "";
    handles.hidden = false;
    back.hidden = true;
    next.disabled = false;
    next.textContent = "Ver recorte";
    hint.textContent = detected ? "Revisá las cuatro esquinas. Podés arrastrarlas para ajustar el borde." :
      "Ubicá cada esquina sobre la tapa para dejar el fondo afuera.";
    draw(source);
    drawHandles();
  }
  function fail() {
    failed = true;
    worker?.terminate();
    worker = null;
    next.disabled = true;
    hint.textContent = "No pudimos procesar esta foto. Podés usar la original o sacar otra.";
  }
  function showPreview() {
    lens.hidden = true;
    const distance = (a,b) => Math.hypot((a.x-b.x)*source.width,(a.y-b.y)*source.height);
    const [a,b,c,d] = corners;
    const width = Math.max(2, Math.round(Math.max(distance(a,b),distance(d,c))));
    const height = Math.max(2, Math.round(Math.max(distance(a,d),distance(b,c))));
    const pixels = source.getContext("2d").getImageData(0,0,source.width,source.height);
    worker = new Worker(new URL("./book-scan-worker.js", import.meta.url), { type:"module" });
    worker.onerror = fail;
    worker.onmessage = ({data}) => {
      worker.terminate();
      worker = null;
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").putImageData(new ImageData(data,width,height),0,0);
      overlay.style.display = "none";
      handles.hidden = true;
      preview = true;
      back.hidden = false;
      next.disabled = false;
      next.textContent = "Usar escaneo";
      hint.textContent = "Así se verá la foto en tu publicación.";
    };
    next.disabled = true;
    hint.textContent = "Enderezando la tapa…";
    worker.postMessage({ source:pixels, corners, width, height }, [pixels.data.buffer]);
  }
  const closed = new Promise(resolve => dialog.addEventListener("close", resolve, { once:true }));
  stage.hidden = true;
  handles.replaceChildren();
  next.disabled = true;
  next.textContent = "Ver recorte";
  back.hidden = true;
  hint.textContent = "Buscando los bordes de la tapa…";
  dialog.showModal();
  on(dialog, "click", async event => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "original") { result = file; dialog.close(); }
    if (action === "cancel") dialog.close();
    if (action === "back") edit();
    if (action !== "next" || failed || next.disabled) return;
    try {
      if (!preview) { showPreview(); return; }
      next.disabled = true;
      back.disabled = true;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.93));
      if (listeners.signal.aborted || !dialog.open) return;
      if (!blob || blob.size > 6*1024*1024) throw new Error("JPEG");
      result = new File([blob],"tapa-escaneada.jpg",{type:"image/jpeg"});
      dialog.close();
    } catch { fail(); }
  });
  async function load() {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!dialog.open || listeners.signal.aborted) return;
    source = scaledCanvas(image,2000);
    const thumb = scaledCanvas(source,180);
    corners = detectCover(thumb.getContext("2d").getImageData(0,0,thumb.width,thumb.height));
    detected = Boolean(corners);
    corners ??= [{x:.08,y:.08},{x:.92,y:.08},{x:.92,y:.92},{x:.08,y:.92}];
    const names = ["superior izquierda","superior derecha","inferior derecha","inferior izquierda"];
    corners.forEach((p,i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "scan-handle";
      button.setAttribute("aria-label","Esquina " + names[i] + ". Usá las flechas para moverla.");
      on(button,"pointerdown", e => { if (worker) return; button.setPointerCapture(e.pointerId); magnify(i); });
      for (const event of ["pointerup","pointercancel","lostpointercapture","blur","keyup"]) {
        on(button,event,() => { lens.hidden = true; });
      }
      on(button,"pointermove", e => {
        if (!button.hasPointerCapture(e.pointerId) || worker) return;
        const r=canvas.getBoundingClientRect();
        move(i,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
        magnify(i);
      });
      on(button,"keydown", e => {
        const step = e.shiftKey ? .03 : .005;
        const delta = {ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
        if (!delta || worker) return;
        e.preventDefault();
        move(i,corners[i].x+delta[0],corners[i].y+delta[1]);
        magnify(i);
      });
      handles.append(button);
    });
    stage.hidden = false;
    edit();
  }
  load().catch(() => { if (!listeners.signal.aborted) fail(); });
  try { await closed; return result; }
  finally {
    lens.hidden = true;
    listeners.abort();
    worker?.terminate();
    URL.revokeObjectURL(url);
    back.disabled = false;
    handles.replaceChildren();
    canvas.width = canvas.height = 1;
  }
}
