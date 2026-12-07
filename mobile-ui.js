(() => {
  "use strict";

  const appMode = Boolean(
    document.documentElement.hasAttribute("data-native-app") ||
    window.Capacitor?.isNativePlatform?.() ||
    navigator.standalone ||
    window.matchMedia("(display-mode: standalone), (display-mode: minimal-ui)").matches
  );
  const mobileHome = document.currentScript?.hasAttribute("data-home-tabs");
  if (document.currentScript?.hasAttribute("data-app-only") && !appMode) return;

  const NAV_PAGES = new Set([
    "/",
    "/producto",
    "/publicar",
    "/perfil",
    "/favoritos",
    "/mensajes",
    "/colegio",
    "/instituciones",
    "/solicitar-portal",
    "/perfil-publico",
    "/busco",
    "/explorar",
    "/apuntes",
    "/materia",
    "/curso", "/compra", "/pedidos", "/mas", "/ayuda", "/seguridad",
    "/terminos", "/privacidad", "/productos-prohibidos"
  ]);

  const icons = {
    home: '<path d="m3.5 10 8.5-7 8.5 7"/><path d="M5.5 9.5V21h13V9.5"/><path d="M9.5 21v-7h5v7"/>',
    explore: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    message: '<path d="M20 15a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2Z"/><path d="M8 9h8M8 13h5"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
  };

  const lastSegment = window.location.pathname.split("/").filter(Boolean).pop() || "";
  const currentFile = !lastSegment || ["index", "index.html", "inicio-materiales.html"].includes(lastSegment)
    ? "/"
    : `/${lastSegment.replace(/\.html$/i, "")}`;
  if (!NAV_PAGES.has(currentFile)) return;

  function getNavigationLabels() {
    return document.documentElement.dataset.language === "en"
    ? {
        home: "Home",
        explore: "Explore",
        publish: "Sell",
        messages: "Messages",
        more: "More",
        nav: "Main navigation"
      }
    : {
        home: "Inicio",
        explore: "Explorar",
        publish: "Publicar",
        messages: "Mensajes",
        more: "Más",
        nav: "Navegación principal"
      };
  }

  const activeByPage = {
    "/": "home",
    "/explorar": "explore",
    "/producto": "explore",
    "/publicar": "publish",
    "/mensajes": "messages",
    "/perfil": "more",
    "/mas": "more",
    "/instituciones": "more",
    "/solicitar-portal": "more",
    "/ayuda": "more",
    "/seguridad": "more",
    "/terminos": "more",
    "/privacidad": "more",
    "/productos-prohibidos": "more",
    "/busco": "home", "/compra": "more", "/pedidos": "more"
  };

  const links = [
    { href: "/", icon: "home", key: "home" },
    { href: "/explorar", icon: "explore", key: "explore" },
    { href: "/publicar", icon: "plus", key: "publish", primary: true, requiresAuth: true },
    { href: "/mensajes", icon: "message", key: "messages", requiresAuth: true },
    { href: "/mas", icon: "menu", key: "more" }
  ];

  function updateNavigationLabels() {
    const nav = document.querySelector(".cl-mobile-nav");
    if (!nav) return;
    const labels = getNavigationLabels();
    nav.setAttribute("aria-label", labels.nav);
    nav.querySelectorAll("[data-mobile-nav-key]").forEach(link => {
      const label = labels[link.dataset.mobileNavKey];
      link.querySelector("span").textContent = label;
      link.setAttribute("aria-label", label);
      if (link.dataset.mobileNavKey === "publish") link.setAttribute("title", label);
    });
  }

  window.addEventListener("colegiolibre:languagechange", updateNavigationLabels);

  function animateTabSelection(nav) {
    const active = nav.querySelector('[aria-current="page"]');
    if (!active) return;
    const marker = document.createElement("i");
    marker.setAttribute("aria-hidden", "true");
    marker.style.cssText = "position:absolute;inset:0;border-radius:inherit;background:#e2f1f4;pointer-events:none;z-index:-1";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (typeof marker.animate !== "function") return;
    const duration = 165;
    const storageKey = "colego-tab-slide";
    let started = 0;
    let selected = active;
    let animation;

    function reset() {
      animation?.cancel();
      marker.remove();
      active.style.removeProperty("background");
      selected = active;
      started = 0;
    }

    function slide(from, to, elapsed = 0) {
      if (reduced.matches || elapsed >= duration) return;
      const start = from.getBoundingClientRect();
      const end = to.getBoundingClientRect();
      if (!start.width || !end.width) return;
      const bounds = nav.getBoundingClientRect();
      const left = start.left - bounds.left - nav.clientLeft;
      const distance = end.left - start.left;
      marker.style.inset = "auto";
      marker.style.left = left + "px";
      marker.style.top = (start.top - bounds.top - nav.clientTop) + "px";
      marker.style.width = start.width + "px";
      marker.style.height = start.height + "px";
      marker.style.borderRadius = getComputedStyle(active).borderRadius;
      active.style.setProperty("background", "transparent", "important");
      nav.prepend(marker);
      animation?.cancel();
      animation = marker.animate([
        {transform:"translateX(0)", width:start.width+"px"},
        {transform:"translateX("+distance+"px)", width:end.width+"px"}
      ], {duration, easing:"cubic-bezier(.22,.75,.26,1)", fill:"both"});
      animation.currentTime = elapsed;
      if (to === active) animation.onfinish = reset;
    }

    function targetFor(event) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey ||
          event.shiftKey || event.defaultPrevented || event.isPrimary === false) return;
      return event.target.closest("a[data-mobile-nav-key]");
    }
    function begin(target) {
      if (!target || target === selected) return;
      reset();
      selected = target;
      started = Date.now();
      slide(active, target);
    }
    nav.addEventListener("pointerdown", event => begin(targetFor(event)), {passive:true});
    nav.addEventListener("click", event => {
      const target = targetFor(event);
      if (!target || target === active || reduced.matches) return;
      begin(target);
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({
          from: active.dataset.mobileNavKey, to: target.dataset.mobileNavKey, started
        }));
      } catch {}
    });
    try {
      const last = JSON.parse(sessionStorage.getItem(storageKey));
      sessionStorage.removeItem(storageKey);
      if (last?.to === active.dataset.mobileNavKey) {
        const from = Array.from(nav.querySelectorAll("a")).find(link => link.dataset.mobileNavKey === last.from);
        if (from) requestAnimationFrame(() => {
          if (selected === active) slide(from, active, Math.max(0, Date.now() - last.started));
        });
      }
    } catch {}
    nav.addEventListener("pointercancel", reset);
    window.addEventListener("pointerup", event => {
      if (selected !== active && !selected.contains(document.elementFromPoint(event.clientX,event.clientY))) reset();
    }, {passive:true});
    window.addEventListener("pageshow", event => { if (event.persisted) reset(); });
  }

  function createNavigation() {
    if (document.querySelector(".cl-mobile-nav")) return;

    const labels = getNavigationLabels();
    const nav = document.createElement("nav");
    if (appMode || mobileHome) {
      nav.id = "app-tab-bar";
      const sheet = document.createElement("link");
      sheet.rel = "stylesheet";
      sheet.href = "/app-tab-bar.css?v=5-tabs-slide";
      document.head.appendChild(sheet);
      document.body.classList.add("has-app-tabs");
      if (mobileHome && !appMode) document.body.classList.add("browser-home-tabs");
    }
    nav.className = "cl-mobile-nav";
    nav.setAttribute("data-no-translate", "");
    nav.setAttribute("aria-label", labels.nav);

    links.forEach((item) => {
      const link = document.createElement("a");
      link.className = `cl-mobile-nav__item${item.primary ? " cl-mobile-nav__item--publish" : ""}`;
      link.href = item.href;
      link.dataset.mobileNavKey = item.key;
      if (item.primary) link.setAttribute("title", labels[item.key]);
      link.setAttribute("aria-label", labels[item.key]);
      if (item.requiresAuth) link.dataset.requiresAuth = "";
      if (activeByPage[currentFile] === item.key) link.setAttribute("aria-current", "page");

      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = icons[item.icon];

      const text = document.createElement("span");
      text.textContent = labels[item.key];

      link.append(svg, text);
      nav.appendChild(link);
    });

    document.body.appendChild(nav);
    document.body.dataset.mobileNav = "true";
    animateTabSelection(nav);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", createNavigation, { once: true });
  } else {
    createNavigation();
  }
})();
