(() => {
  const client = window.colegioLibreSupabase;
  const api = window.colegioLibreApi;
  const list = document.getElementById("materials-requests");
  const results = document.getElementById("materials-matches");
  const feedback = document.getElementById("materials-feedback");
  const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
  let lastSelection = 0;
  const more = document.getElementById("materials-show-more");
  const entries = [];
  const pageSize = 4;
  let visibleCount = pageSize;
  let selectedButton;

  function refreshList() {
    const pending = entries.filter(entry => !entry.item.match_paused);
    const visible = pending.slice(0, visibleCount);
    const visibleRows = new Set(visible.map(entry => entry.row));
    for (const entry of entries) entry.row.hidden = !visibleRows.has(entry.row);
    more.hidden = pending.length <= pageSize;
    const remaining = pending.length - visible.length;
    more.textContent = remaining ? "Ver más (" + remaining + ")" : "Ver menos";
    if (!pending.length) {
      ++lastSelection;
      selectedButton = null;
      results.textContent = "Cuando agregues otro material, vas a ver sus coincidencias acá.";
      empty.hidden = false;
    } else {
      empty.hidden = true;
      if (!visible.some(entry => entry.button === selectedButton)) {
        void showMatches(visible[0].item, visible[0].button);
      }
    }
  }
  const empty = element("p", "No tenés materiales pendientes.");
  more.addEventListener("click", () => {
    const count = entries.filter(entry => !entry.item.match_paused).length;
    visibleCount = visibleCount < count ? visibleCount + pageSize : pageSize;
    refreshList();
  });

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function budgetText(item) {
    if (item.min_price != null && item.max_price != null) return money.format(item.min_price) + " a " + money.format(item.max_price);
    if (item.max_price != null) return "Hasta " + money.format(item.max_price);
    if (item.min_price != null) return "Desde " + money.format(item.min_price);
    return "Sin límite de precio";
  }

  async function showMatches(item, button) {
    selectedButton = button;
    const selection = ++lastSelection;
    list.querySelectorAll("button").forEach(control => control.setAttribute("aria-pressed", String(control === button)));
    results.textContent = "Buscando coincidencias para " + item.title + "…";
    try {
      const { data, error } = await client.rpc("colego_match_results", { p_wanted: item.id });
      if (selection !== lastSelection) return;
      if (error) throw error;
      if (!data?.length) {
        results.textContent = "Todavía no hay publicaciones compatibles con este pedido. ColeGo sigue buscando.";
        return;
      }
      results.replaceChildren(element("p", item.title, "materials-match-note"));
      for (const product of data.slice(0, 6)) {
        const link = element("a", "", "materials-row");
        link.href = "/producto?id=" + encodeURIComponent(product.id);
        const copy = element("span");
        const details = [product.condition, product.exact_isbn ? "ISBN exacto" : ""].filter(Boolean).join(" · ");
        copy.append(element("strong", product.title), element("span", details), element("small", "Ver publicación"));
        const amount = element("strong", money.format(product.price), "materials-price");
        const label = item.min_price != null && product.price < item.min_price
          ? "Por debajo del rango"
          : item.min_price != null || item.max_price != null ? "Dentro del presupuesto" : "";
        if (label) amount.append(element("small", label));
        link.append(copy, amount);
        results.append(link);
      }
    } catch (_) {
      if (selection === lastSelection) results.textContent = "No pudimos cargar las coincidencias. Elegí el pedido para volver a intentar.";
    }
  }

  function addRequest(item, userId) {
    const row = element("div", "", "materials-request");
    const checkbox = element("input");
    checkbox.type = "checkbox";
    checkbox.checked = item.match_paused;
    checkbox.setAttribute("aria-label", "Marcar como conseguido: " + item.title);
    const button = element("button");
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.append(element("strong", item.title), element("small", budgetText(item)));
    button.addEventListener("click", () => void showMatches(item, button));
    checkbox.addEventListener("change", async () => {
      item.match_paused = true;
      checkbox.disabled = true;
      feedback.textContent = "";
      refreshList();
      try {
        const {data,error} = await client.from("wanted_posts").update({match_paused:true})
          .eq("id", item.id).eq("user_id", userId).eq("status", "active").select("match_paused").single();
        if (error || !data?.match_paused) throw Error();
        feedback.textContent = "Conseguido: " + item.title + ".";
      } catch {
        checkbox.checked = item.match_paused = false;
        refreshList();
        feedback.textContent = "No pudimos guardar el cambio de " + item.title + ". Volvé a intentar.";
      } finally { checkbox.disabled = false; }
    });
    row.append(checkbox, button);
    list.append(row);
    entries.push({item, row, button});
  }

  async function loadRequests(user) {
    if (!user) {
      const login = element("a", "Iniciá sesión para ver tu lista", "materials-link");
      login.href = "/login?next=%2F";
      list.replaceChildren(login);
      return;
    }
    const items = [];
    const batchSize = 500;
    for (let offset = 0; ; offset += batchSize) {
      const {data,error} = await client.from("wanted_posts").select("id,title,min_price,max_price,match_paused")
        .eq("user_id",user.id).eq("status","active").or("match_paused.is.null,match_paused.eq.false")
        .order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+batchSize-1);
      if (error) throw error;
      items.push(...data);
      if (data.length < batchSize) break;
    }
    list.replaceChildren(empty);
    for (const item of items) addRequest(item,user.id);
    refreshList();
  }

  async function loadSchool() {
    const profile = await api.getCurrentProfile();
    if (!profile?.school_code) return;
    const path = await window.colegoPrivateSchoolPath(profile.school_code);
    if (!path) return;
    const link = document.getElementById("materials-school-link");
    link.href = path;
    link.hidden = false;
    document.getElementById("materials-school-status").textContent = "Tu comunidad está habilitada.";
  }

  Promise.resolve().then(() => api.getCurrentUser()).then(user => {
    if (user) void client.from("school_admins").select("school_code").eq("user_id",user.id).eq("is_active",true).then(({data}) => {
      const panel = document.getElementById("school-panel");
      for (const {school_code} of data || []) {
        const link = element("a", "Personalizar colegio · " + school_code, "materials-link");
        link.href = "/portal-colegio?" + new URLSearchParams({code:school_code,edit:"1"});
        panel.append(link);
      }
    });
    if (user) void loadSchool().catch(() => {});
    return loadRequests(user);
  }).catch(() => { list.textContent = "No pudimos cargar tu lista."; });
})();
