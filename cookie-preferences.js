(() => {
  "use strict";
  if (window.colegoCookies) return;
  const key = "colego_cookie_choice";
  const measurement = "G-Z4KWLEPTV4";
  const disable = "ga-disable-" + measurement;
  function choice() {
    return document.cookie.match(/(?:^|; )colego_cookie_choice=(yes|no)(?:;|$)/)?.[1];
  }
  let started = false;
  let banner;
  function ga() { window.colegoMeasurement.push(arguments); }
  function track(event) {
    if (choice() !== "yes" || !["publication_started", "publication_completed"].includes(event)) return;
    window[disable] = false;
    if (!started) {
      started = true;
      window.colegoMeasurement = [];
      ga("consent", "default", {analytics_storage:"granted", ad_storage:"denied", ad_user_data:"denied", ad_personalization:"denied"});
      ga("js", new Date());
      ga("config", measurement, {send_page_view:false, allow_google_signals:false, allow_ad_personalization_signals:false, cookie_domain:"none", page_location:location.origin + "/publicar", page_referrer:""});
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + measurement + "&l=colegoMeasurement";
      document.head.append(script);
    }
    ga("event", event, {send_to:measurement});
    return true;
  }
  function save(value) {
    document.cookie = key + "=" + value + "; Path=/; Max-Age=15552000; SameSite=Lax; Secure";
    window[disable] = value !== "yes";
    if (value === "no") {
      for (const entry of document.cookie.split(/;\s*/)) {
        const name = entry.split("=")[0];
        if (/^_ga(?:_|$)/.test(name)) {
          document.cookie = name + "=; Path=/; Max-Age=0";
        }
      }
    }
    banner?.remove();
    banner = null;
    if (started && value === "no") location.reload();
  }
  function open() {
    if (banner?.isConnected) { banner.querySelector("button").focus(); return; }
    banner = document.createElement("section");
    banner.className = "colego-cookie-banner";
    banner.setAttribute("aria-label", "Preferencias de cookies");
    banner.innerHTML = '<div><strong>Cookies en ColeGo</strong><p>Usamos cookies necesarias para que el sitio funcione. Si aceptás, Google Analytics nos ayuda a medir cuántas publicaciones se empiezan y se completan. <a href="/privacidad#cookies">Más información</a></p></div><div class="cookie-actions"><button type="button" data-choice="no">Solo necesarias</button><button type="button" data-choice="yes">Aceptar</button></div>';
    banner.addEventListener("click", e => { const button = e.target.closest("button[data-choice]"); if (button) save(button.dataset.choice); });
    document.body.append(banner);
  }
  window[disable] = choice() !== "yes";
  window.addEventListener("pageshow", () => { window[disable] = choice() !== "yes"; });
  document.addEventListener("visibilitychange", () => { window[disable] = choice() !== "yes"; });
  window.colegoCookies = {open, track};
  const style = document.createElement("style");
  style.textContent = '.colego-cookie-banner{position:fixed;box-sizing:border-box;z-index:9999;bottom:18px;left:50%;transform:translateX(-50%);width:min(760px,calc(100% - 24px));display:flex;align-items:center;gap:18px;padding:16px 20px;background:#fffdf8;color:#392820;border:1px solid #dfd6c9;border-radius:18px;box-shadow:0 4px 22px #35231b24;font:15px/1.45 system-ui,sans-serif}.colego-cookie-banner p{margin:4px 0 0;font-size:14px}.colego-cookie-banner a{color:inherit;text-decoration:underline}.cookie-actions{display:flex;gap:8px}.colego-cookie-banner button{flex:1;white-space:nowrap;padding:9px 15px;border-radius:24px;border:1px solid #c8b69c;background:#fff4d6;color:#382820;font:600 14px/1.3 system-ui;cursor:pointer}@media(max-width:700px){.colego-cookie-banner{bottom:calc(80px + env(safe-area-inset-bottom));flex-direction:column;align-items:stretch;gap:10px;padding:14px;max-height:65dvh;overflow:auto}}';
  document.head.append(style);
  function init() {
    document.querySelector("[data-cookie-settings]")?.addEventListener("click", open);
    if (!choice()) open();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, {once:true});
  else init();
})();