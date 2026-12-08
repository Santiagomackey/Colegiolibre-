if (!window.colegoCookies && !document.querySelector('script[src="/cookie-preferences.js"]')) {
  const consentScript = document.createElement("script");
  consentScript.src = "/cookie-preferences.js";
  document.head.append(consentScript);
}
(() => {
"use strict";
const APP_VERSION = "1.0.23";
const supabase = window.colegioLibreSupabase;
let reportedErrors = 0;
async function reportClientError(kind, message, source) {
  if (!supabase || reportedErrors >= 10) return;
  reportedErrors += 1;
  try {
    const {data} = await supabase.auth.getUser();
    const user = data?.user;
    if (!user) return;
    const safe = String(message || "unknown")
      .replace(/https?:\/\/\S+/g, "[url]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/(?:Bearer\s+|sb_secret_|sb_publishable_)[^\s]+/gi, "[token]").slice(0,500);
    let sourcePath = location.pathname;
    try { sourcePath = new URL(source || location.href, location.href).pathname; } catch (_) {}
    await supabase.from("client_errors").insert({
      user_id:user.id, page_path:location.pathname,
      error_source:sourcePath.slice(0,180), error_message:`${kind}: ${safe}`,
      app_version:APP_VERSION
    });
  } catch (_) { /* Reporting must never interrupt the application. */ }
}

window.addEventListener("error", (e) => reportClientError("error", e.message, e.filename));
window.addEventListener("unhandledrejection", (e) => reportClientError("unhandledrejection", e.reason?.message || e.reason, location.pathname));

})();
