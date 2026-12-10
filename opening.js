(() => {
  const splash = document.getElementById("cl-opening");
  if (!splash) return;
  const close = () => {
    splash.remove();
    document.body.classList.remove("cl-opening-active");
  };
  try {
    if (sessionStorage.getItem("cl-opened") === "1") { close(); return; }
    sessionStorage.setItem("cl-opened", "1");
  } catch {}
  // Allow the first frame to paint even on a cached launch.
  const shownAt = performance.now();
  function ready() { setTimeout(close, Math.max(0, 280 - (performance.now() - shownAt))); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready, {once:true});
  else ready();
  window.addEventListener("pagehide", close, {once:true});
  setTimeout(close, 1500);
})();
