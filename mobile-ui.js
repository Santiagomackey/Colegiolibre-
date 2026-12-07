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
    const items = Array.from(nav.querySelectorAll("a[data-mobile-nav-key]"));
    const index = items.indexOf(active);
    const marker = document.createElement("i");
    marker.className = "tab-selection";
    marker.setAttribute("aria-hidden", "true");
    function move(position) {
      marker.style.transform = "translateX(" + position * 100 + "%)";
    }
    move(index);
    nav.prepend(marker);
    nav.classList.add("has-tab-selection");

    function select(event) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey ||
          event.shiftKey || event.defaultPrevented || event.isPrimary === false) return;
      const target = event.target.closest("a[data-mobile-nav-key]");
      if (target) move(items.indexOf(target));
    }
    nav.addEventListener("pointerdown", select, {passive:true});
    nav.addEventListener("click", select);
    nav.addEventListener("pointercancel", () => move(index));
    window.addEventListener("pointerup", event => {
      if (!nav.contains(document.elementFromPoint(event.clientX,event.clientY))) move(index);
    }, {passive:true});
    window.addEventListener("pageshow", event => { if (event.persisted) move(index); });
  }

  function createNavigation() {
    if (document.querySelector(".cl-mobile-nav")) return;

    const labels = getNavigationLabels();
    const nav = document.createElement("nav");
    if (appMode || mobileHome || document.querySelector("link[data-app-tab-style]")) {
      nav.id = "app-tab-bar";
      if (!document.querySelector("link[data-app-tab-style]")) {
        const sheet = document.createElement("link");
        sheet.rel = "stylesheet";
        sheet.href = "/app-tab-bar.css?v=fluid-tabs-2";
        document.head.appendChild(sheet);
      }
      document.body.classList.add("has-app-tabs");
      if (!appMode) document.body.classList.add("browser-home-tabs");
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
    if (nav.id === "app-tab-bar") animateTabSelection(nav);
  }

  if (!document.body) {
    document.addEventListener("DOMContentLoaded", createNavigation, { once: true });
  } else {
    createNavigation();
  }
})();
