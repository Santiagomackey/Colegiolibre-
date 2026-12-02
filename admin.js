(function () {
  "use strict";

  const api = window.colegioLibreApi || {};
  const client = window.colegioLibreSupabase;

  const {
    escapeHtml = (value) => String(value || ""),
    getCurrentUser = async () => null,
    getInitials = (value) => String(value || "?").slice(0, 2).toUpperCase(),
    isAdminUser = async () => false
  } = api;

  const elements = {
    accentColor: document.querySelector("#school-accent-color"),
    active: document.querySelector("#school-active"),
    adminDashboard: document.querySelector("#admin-dashboard"),
    adminEmail: document.querySelector("#admin-email"),
    adminGate: document.querySelector("#admin-gate"),
    adminGateAction: document.querySelector("#admin-gate-action"),
    adminGateMessage: document.querySelector("#admin-gate-message"),
    adminGateTitle: document.querySelector("#admin-gate-title"),
    cancelEdit: document.querySelector("#cancel-edit"),
    city: document.querySelector("#school-city"),
    clearErrorView: document.querySelector("#clear-error-view"),
    codePreview: document.querySelector("#school-code-preview"),
    form: document.querySelector("#school-form"),
    editor: document.querySelector(".school-editor"),
    id: document.querySelector("#school-id"),
    logo: document.querySelector("#school-logo"),
    logout: document.querySelector("#admin-logout"),
    metricActive: document.querySelector("#metric-active"),
    metricErrors: document.querySelector("#metric-errors"),
    metricProducts: document.querySelector("#metric-products"),
    metricSchools: document.querySelector("#metric-schools"),
    metricStudents: document.querySelector("#metric-students"),
    name: document.querySelector("#school-name"),
    primaryColor: document.querySelector("#school-primary-color"),
    province: document.querySelector("#school-province"),
    refresh: document.querySelector("#refresh-dashboard"),
    saveButton: document.querySelector("#save-school"),
    search: document.querySelector("#school-search"),
    secondaryColor: document.querySelector("#school-secondary-color"),
    statusFilter: document.querySelector("#school-status-filter"),
    tableBody: document.querySelector("#schools-table-body"),
    tableEmpty: document.querySelector("#schools-empty"),
    technicalErrorsEmpty: document.querySelector("#technical-errors-empty"),
    technicalErrorsList: document.querySelector("#technical-errors-list"),
    toast: document.querySelector("#admin-toast"),
    zone: document.querySelector("#school-zone")
  };

  const state = {
    countsBySchool: new Map(),
    currentUser: null,
    editingSchoolId: null,
    formBusy: false,
    loading: false,
    schools: [],
    technicalErrors: []
  };

  let searchVersion = 0;
  let searchTimer;

  init();

  async function init() {
    bindEvents();

    if (!client || !api.getCurrentUser) {
      denyAccess(
        "No se pudo iniciar el administrador",
        "Falta cargar supabase.js o el cliente de datos."
      );
      return;
    }

    state.currentUser = await getCurrentUser(true);

    if (!state.currentUser) {
      window.location.href = "/login?next=/admin";
      return;
    }

    const hasAdminAccess = await isAdminUser();

    if (!hasAdminAccess) {
      denyAccess(
        "Acceso restringido",
        "Tu cuenta inició sesión, pero todavía no tiene el rol de administrador."
      );
      return;
    }

    elements.adminGate.hidden = true;
    elements.adminDashboard.hidden = false;
    elements.adminEmail.textContent = state.currentUser.email || "Administrador";
    await loadDashboard();
  }

  function bindEvents() {
    elements.form.addEventListener("submit", handleSchoolSubmit);
    elements.cancelEdit.addEventListener("click", resetSchoolForm);
    elements.refresh.addEventListener("click", loadDashboard);
    elements.search.addEventListener("input", scheduleSchoolSearch);
    elements.statusFilter.addEventListener("change", scheduleSchoolSearch);
    elements.tableBody.addEventListener("click", handleTableAction);
    elements.logout.addEventListener("click", handleLogout);
    elements.clearErrorView?.addEventListener("click", () => {
      const isHidden = elements.technicalErrorsList.hidden;
      elements.technicalErrorsList.hidden = !isHidden;
      elements.technicalErrorsEmpty.hidden = !isHidden || state.technicalErrors.length > 0;
      elements.clearErrorView.textContent = isHidden ? "Ocultar lista" : "Mostrar lista";
      elements.clearErrorView.setAttribute("aria-expanded", String(isHidden));
    });
  }

  function denyAccess(title, message) {
    const loader = elements.adminGate.querySelector(".access-card__loader");
    if (loader) loader.hidden = true;
    elements.adminGateTitle.textContent = title;
    elements.adminGateMessage.textContent = message;
    elements.adminGateAction.hidden = false;
  }

  async function refreshInstitutionCounts() {
    const label = document.getElementById("institution-counts");
    const [pending, assignments] = await Promise.all([
      client.from("institution_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      client.rpc("pending_paid_school_admins", {}, { count: "exact", head: true })
    ]);
    label.textContent = pending.error || assignments.error
      ? "Conteo no disponible"
      : `${pending.count} por revisar · ${assignments.count} por asignar`;
    label.hidden = false;
  }

  async function loadClaims(offset=0) {
    const list=document.getElementById("claims-list");
    const {data,error}=await client.rpc("admin_purchase_claims",{p_offset:offset});
    list.replaceChildren();
    const line=(parent,tag,text)=>{
      const node=document.createElement(tag);
      node.textContent=text;parent.append(node);return node;
    };
    if(error){line(list,"p","No pudimos cargar los reclamos.");line(list,"button","Reintentar").onclick=()=>loadClaims(offset);return;}
    if(!data.length)line(list,"p",offset?"No hay más reclamos.":"Todavía no hay reclamos de compras.");
    const reasons={delivery:"No recibió el producto",item:"El producto no coincide",payment:"Problema con el pago"};
    for(const row of data){
      const item=line(list,"article","");
      item.className="technical-error";
      const info=line(item,"div","");
      line(info,"h3",row.product);
      line(info,"small","Pedido "+row.order_id+" · "+({pickup:"Retiro acordado",mercado_pago:"Mercado Pago",transfer:"Transferencia"}[row.payment] || "Pago del pedido"));
      line(info,"small","Vendedor: "+row.seller_id);
      line(info,"strong",reasons[row.reason]);
      line(info,"p",row.description);
      if(row.reply){line(info,"strong","Respuesta de ColeGo");line(info,"p",row.reply);continue;}
      const form=line(info,"form","");
      const input=line(line(form,"label","Respuesta al comprador "),"textarea","");
      input.required=true;input.maxLength=2000;
      const send=line(form,"button","Enviar respuesta");
      const feedback=line(form,"p","");feedback.setAttribute("role","status");
      form.onsubmit=async event=>{
        event.preventDefault();send.disabled=true;
        try {
          const result=await client.rpc("reply_purchase_claim",{p_order:row.order_id,p_reply:input.value.trim()});
          if(result.error)throw result.error;
          await loadClaims();
        }catch(err){feedback.textContent=err.message;send.disabled=false;}
      };
    }
    if(offset)line(list,"button","Anterior").onclick=()=>loadClaims(offset-25);
    if(data.length===25)line(list,"button","Siguiente").onclick=()=>loadClaims(offset+25);
  }

  async function loadDashboard() {
    if (state.loading) return;

    state.loading = true;
    elements.refresh.disabled = true;
    elements.refresh.textContent = "Actualizando...";

    try {
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const [allSchools, activeSchools, statsResult, errorsResult] = await Promise.all([
        client.from("schools").select("id", { count: "exact", head: true }),
        client.from("schools").select("id", { count: "exact", head: true }).eq("is_active", true),
        client.rpc("admin_school_stats"),
        client
          .from("client_errors")
          .select("id,page_path,error_source,error_message,app_version,created_at")
          .gte("created_at", weekAgo)
          .order("created_at", { ascending: false })
          .limit(50)
      ]);

      if (allSchools.error || activeSchools.error) throw allSchools.error || activeSchools.error;
      state.countsBySchool = buildSchoolCounts(statsResult.data || []);
      state.technicalErrors = errorsResult.error ? [] : errorsResult.data || [];

      if (statsResult.error) {
        console.warn("No se pudieron cargar las métricas por colegio:", statsResult.error);
      }
      if (errorsResult.error && !String(errorsResult.error.message || "").includes("client_errors")) {
        console.warn("No se pudieron cargar los errores técnicos:", errorsResult.error);
      }

      renderMetrics(allSchools.count, activeSchools.count);
      await Promise.all([loadSchoolResults(), refreshInstitutionCounts(), loadClaims()]);
      renderTechnicalErrors(errorsResult.error);
    } catch (error) {
      console.error("Error cargando el administrador:", error);
      showToast("No se pudieron cargar los datos administrativos.");
    } finally {
      state.loading = false;
      elements.refresh.disabled = false;
      elements.refresh.textContent = "Actualizar datos";
    }
  }

  function buildSchoolCounts(rows) {
    return new Map(
      rows.map((row) => [
        normalizeCode(row.school_code),
        {
          products: Number(row.products_count || 0),
          students: Number(row.students_count || 0)
        }
      ])
    );
  }

  function renderMetrics(totalSchools, activeSchools) {
    const totals = Array.from(state.countsBySchool.values()).reduce(
      (accumulator, item) => {
        accumulator.products += item.products;
        accumulator.students += item.students;
        return accumulator;
      },
      { products: 0, students: 0 }
    );

    elements.metricSchools.textContent = String(totalSchools);
    elements.metricActive.textContent = String(activeSchools);
    elements.metricStudents.textContent = String(totals.students);
    elements.metricProducts.textContent = String(totals.products);
    if (elements.metricErrors) {
      elements.metricErrors.textContent = String(state.technicalErrors.length);
    }
  }

  function renderTechnicalErrors(loadError = null) {
    if (!elements.technicalErrorsList || !elements.technicalErrorsEmpty) return;

    if (loadError) {
      elements.technicalErrorsList.innerHTML = `
        <article class="technical-error technical-error--setup">
          <strong>Monitoreo todavía no configurado</strong>
          <p>Ejecutá el archivo <code>sql/10_CONFIGURAR_MONITOREO_ERRORES.sql</code> en Supabase.</p>
        </article>
      `;
      elements.technicalErrorsEmpty.hidden = true;
      return;
    }

    elements.technicalErrorsEmpty.hidden = state.technicalErrors.length > 0;
    elements.technicalErrorsList.innerHTML = state.technicalErrors
      .map((item) => `
        <article class="technical-error">
          <div>
            <strong>${escapeHtml(item.error_message || "Error sin descripción")}</strong>
            <p>${escapeHtml(item.page_path || "/")} · ${escapeHtml(formatTechnicalDate(item.created_at))}</p>
          </div>
          <span>${escapeHtml(item.app_version || "web")}</span>
        </article>
      `)
      .join("");
  }

  function formatTechnicalDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Fecha desconocida";
    return new Intl.DateTimeFormat("es-AR", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(date);
  }

  function scheduleSchoolSearch() {
    ++searchVersion;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadSchoolResults, 180);
  }

  async function loadSchoolResults() {
    const version = ++searchVersion;
    const terms = normalizeSearch(elements.search.value).match(/[a-z0-9]+/g) || [];
    let query = client.from("schools").select("*");
    for (const term of new Set(terms)) {
      query = query.like("directory_names", "% " + term + "%");
    }
    const status = elements.statusFilter.value;
    if (status) query = query.eq("is_active", status === "active");
    const { data, error } = await query.order("name").order("id").limit(terms.length ? 100 : 1000);
    if (version !== searchVersion) return;
    if (error) {
      state.schools = [];
      elements.tableBody.replaceChildren();
      elements.tableEmpty.hidden = false;
      elements.tableEmpty.textContent = "No pudimos cargar los colegios. Volvé a intentar.";
      return;
    }
    state.schools = data.map(row => ({
      ...api.safeSchoolRecord(row),
      directoryGroup: row.directory_group || row.id
    }));
    elements.tableEmpty.textContent = "No encontramos colegios para estos filtros.";
    renderSchools();
  }

  function renderSchools() {
    const schools = state.schools;
    elements.tableEmpty.hidden = schools.length > 0;

    const groups = new Map();
    for (const school of schools) {
      const group = groups.get(school.directoryGroup) || [];
      group.push(school);
      groups.set(school.directoryGroup, group);
    }

    elements.tableBody.innerHTML = [...groups.values()].flat()
      .map((school) => {
        const group = groups.get(school.directoryGroup);
        const parent = group[0];
        const groupedRow = school.id !== parent.id;
        const recordsButton = !groupedRow && group.length > 1
          ? `<button type="button" class="text-button" data-action="records" aria-expanded="false">Ver registros (${group.length})</button>`
          : "";
        const counts = state.countsBySchool.get(normalizeCode(school.code)) || {
          products: 0,
          students: 0
        };
        const location = [school.zone_code, school.city, school.province]
          .filter(Boolean)
          .join(" · ");
        const logo = school.logo_url
          ? `<img src="${escapeHtml(school.logo_url)}" alt="">`
          : escapeHtml(getInitials(school.name));

        return `
          <tr data-school-id="${escapeHtml(school.id)}" ${groupedRow ? `data-parent="${escapeHtml(parent.id)}" hidden` : ""}>
            <td>
              <div class="school-cell">
                <span
                  class="school-cell__logo"
                  style="--school-primary:${escapeHtml(school.primary_color)}"
                >
                  ${logo}
                </span>
                <span>
                  <strong>${escapeHtml(school.name)}</strong>
                  <small>${escapeHtml([location, school.address].filter(Boolean).join(" · ") || "Ubicación no especificada")}</small>
                  ${recordsButton}
                </span>
              </div>
            </td>
            <td>
              <div class="code-cell">
                <code>${escapeHtml(school.code)}</code>
                <button
                  class="copy-code"
                  type="button"
                  data-action="copy"
                  data-code="${escapeHtml(school.code)}"
                >
                  Copiar
                </button>
              </div>
            </td>
            <td>
              <div class="community-counts">
                <strong>${counts.students} estudiante${counts.students === 1 ? "" : "s"}</strong>
                <small>${counts.products} publicación${counts.products === 1 ? "" : "es"}</small>
              </div>
            </td>
            <td>
              <span class="status-badge${school.is_active ? "" : " is-inactive"}">
                ${school.is_active ? "Activo" : "Inactivo"}
              </span>
            </td>
            <td>
              <div class="row-actions">
                <button type="button" data-action="edit">Editar</button>
                <button
                  type="button"
                  data-action="toggle"
                  data-next-active="${String(!school.is_active)}"
                >
                  ${school.is_active ? "Desactivar" : "Activar"}
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    elements.tableBody.querySelectorAll(".school-cell__logo img").forEach((image) => {
      image.addEventListener("error", () => image.remove());
    });
  }

  async function handleSchoolSubmit(event) {
    event.preventDefault();
    if (state.formBusy || !state.editingSchoolId) return;

    const values = readFormValues();

    if (!values.name) {
      showToast("Escribí el nombre del colegio.");
      elements.name.focus();
      return;
    }

    setFormBusy(true);

    try {
      const { error } = await client.rpc("admin_update_school", {
        p_accent_color: values.accentColor,
        p_city: values.city,
        p_is_active: values.isActive,
        p_logo_url: values.logoUrl,
        p_name: values.name,
        p_primary_color: values.primaryColor,
        p_province: values.province,
        p_school_id: state.editingSchoolId,
        p_secondary_color: values.secondaryColor,
        p_zone_code: values.zoneCode
      });
      if (error) throw error;
      showToast("Colegio actualizado correctamente.");
      resetSchoolForm();
      await loadDashboard();
    } catch (error) {
      console.error("Error guardando colegio:", error);
      showToast(getReadableError(error));
    } finally {
      setFormBusy(false);
    }
  }

  async function handleTableAction(event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const action = button.dataset.action;

    if (action === "copy") {
      await copyCode(button.dataset.code || "");
      return;
    }

    const row = button.closest("[data-school-id]");
    const school = state.schools.find((item) => item.id === row?.dataset.schoolId);
    if (!school) return;

    if (action === "records") {
      const open = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(open));
      const rows = elements.tableBody.querySelectorAll(`[data-parent="${CSS.escape(school.id)}"]`);
      rows.forEach(item => { item.hidden = !open; });
      button.textContent = open ? "Ocultar registros" : `Ver registros (${rows.length + 1})`;
      return;
    }

    if (action === "edit") {
      startEditingSchool(school);
      return;
    }

    if (action === "toggle") {
      const nextActive = button.dataset.nextActive === "true";
      const confirmed = window.confirm(
        nextActive
          ? `¿Activar ${school.name}?`
          : `¿Desactivar ${school.name}? Dejará de aparecer para nuevos estudiantes.`
      );

      if (!confirmed) return;

      button.disabled = true;
      const { error } = await client.rpc("admin_set_school_active", {
        p_is_active: nextActive,
        p_school_id: school.id
      });

      if (error) {
        console.error("Error cambiando estado:", error);
        showToast(getReadableError(error));
        button.disabled = false;
        return;
      }

      showToast(nextActive ? "Colegio activado." : "Colegio desactivado.");
      await loadDashboard();
    }
  }

  function startEditingSchool(school) {
    state.editingSchoolId = school.id;
    elements.id.value = school.id;
    elements.name.value = school.name;
    elements.province.value = school.province || "Buenos Aires";
    elements.city.value = school.city || "";
    elements.zone.value = school.zone_code || "";
    elements.logo.value = school.logo_url || "";
    elements.primaryColor.value = normalizeColor(school.primary_color, "#0B2E6B");
    elements.secondaryColor.value = normalizeColor(school.secondary_color, "#67C23A");
    elements.accentColor.value = normalizeColor(school.accent_color, "#FFC72C");
    elements.active.checked = school.is_active;
    elements.codePreview.textContent = school.code;
    elements.editor.hidden = false;
    elements.name.focus();
    elements.form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetSchoolForm() {
    state.editingSchoolId = null;
    elements.form.reset();
    elements.editor.hidden = true;
  }

  function readFormValues() {
    return {
      accentColor: elements.accentColor.value,
      city: elements.city.value.trim(),
      isActive: elements.active.checked,
      logoUrl: elements.logo.value.trim(),
      name: elements.name.value.trim(),
      primaryColor: elements.primaryColor.value,
      province: elements.province.value.trim() || "Buenos Aires",
      secondaryColor: elements.secondaryColor.value,
      zoneCode: elements.zone.value.trim()
    };
  }

  function setFormBusy(isBusy) {
    state.formBusy = isBusy;
    elements.form.querySelectorAll("input, button").forEach((control) => {
      if (control === elements.cancelEdit && elements.cancelEdit.hidden) return;
      control.disabled = isBusy;
    });
    elements.saveButton.textContent = isBusy ? "Guardando..." : "Guardar cambios";
  }

  async function copyCode(code) {
    if (!code) return;

    try {
      await navigator.clipboard.writeText(code);
    } catch (_error) {
      const temporaryInput = document.createElement("textarea");
      temporaryInput.value = code;
      temporaryInput.setAttribute("readonly", "");
      temporaryInput.style.position = "fixed";
      temporaryInput.style.opacity = "0";
      document.body.appendChild(temporaryInput);
      temporaryInput.select();
      document.execCommand("copy");
      temporaryInput.remove();
    }

    showToast(`Código ${code} copiado.`);
  }

  async function handleLogout() {
    await client.auth.signOut();
    window.location.href = "/login";
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.hidden = false;
    window.clearTimeout(showToast.timeoutId);
    showToast.timeoutId = window.setTimeout(() => {
      elements.toast.hidden = true;
    }, 2800);
  }

  function normalizeCode(value) {
    return String(value || "").trim().toUpperCase();
  }

  function normalizeSearch(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function normalizeColor(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : fallback;
  }

  function getReadableError(error) {
    const message = String(error?.message || "");

    if (/admin_update_school|admin_set_school_active/i.test(message)) {
      return "Primero ejecutá supabase_admin.sql en Supabase.";
    }

    if (/duplicate|unique|already exists/i.test(message)) {
      return "Ya existe un colegio con ese nombre o código.";
    }

    if (/permission|policy|not authorized|administrador/i.test(message)) {
      return "Tu cuenta no tiene permisos para realizar esta acción.";
    }

    return "No se pudo guardar el colegio. Revisá la consola para más información.";
  }
})();
