(function () {
  "use strict";

  var api = window.colegioLibreApi;
  var client = window.colegioLibreSupabase;
  var content = document.getElementById("admin-content");
  var blocked = document.getElementById("admin-blocked");
  var list = document.getElementById("schools-list");
  var requestsList = document.getElementById("requests-list");
  var requestStatus = document.getElementById("request-status");
  var activeCount = document.getElementById("active-count");

  const selector = document.getElementById("role-school");
  const roles = document.getElementById("role-list");
  const roleStatus = document.getElementById("role-status");
  const form = document.getElementById("role-form");
  selector.addEventListener("change", () => manageRoles("list"));
  form.addEventListener("submit", event => {
    event.preventDefault();
    void manageRoles("grant", {p_email:form.elements.email.value.trim()});
  });

  async function manageRoles(action, args = {}) {
    const school = selector.value;
    if (!school) return;
    roles.replaceChildren();
    selector.disabled = form.querySelector("button").disabled = true;
    roleStatus.textContent = "Consultando permisos…";
    try {
      const {data,error} = await client.rpc("manage_school_administrators", {p_school:school,p_action:action,...args});
      if (error) throw error;
      for (const account of data) {
        const row = document.createElement("li");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Quitar permiso";
        remove.onclick = () => {
          if (window.confirm("¿Quitar a " + account.email + " el permiso de administrar este colegio?")) {
            void manageRoles("revoke", {p_user:account.account_id});
          }
        };
        row.append(document.createTextNode(account.email), remove);
        roles.append(row);
      }
      if (action === "grant") form.reset();
      roleStatus.textContent = action === "grant" ? "Permiso asignado." : action === "revoke" ? "Permiso quitado." : data.length ? "" : "Todavía no hay administradores asignados.";
    } catch (error) {
      roleStatus.textContent = error.message || "No se pudieron consultar los permisos.";
    } finally {
      selector.disabled = form.querySelector("button").disabled = false;
    }
  }

  const panels = Array.from(content.querySelectorAll('[data-view]'));
  const viewLinks = Array.from(content.querySelectorAll('[data-view-link]'));
  const search = document.getElementById('filter-institutions');
  const refresh = document.getElementById('refresh-institutions');
  const lists = {revision:requestsList,pagos:document.getElementById('approved-unpaid'),asignacion:document.getElementById('paid-assignments'),portales:list};
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  let view;
  function applyFilter() {
    const records = lists[view];
    const query = normalize(search.value.trim());
    let matches = 0;
    if (records) for (const row of records.querySelectorAll('article,[data-record]')) {
      row.hidden = !normalize(row.textContent).includes(query);
      if (!row.hidden) matches++;
    }
    document.getElementById('no-results').hidden = !records || !query || matches>0 || !records.querySelector('article,[data-record]');
  }
  function showView() {
    const link=viewLinks.find(item=>item.hash===location.hash) || viewLinks[0];
    view=link.dataset.viewLink;
    for (const item of viewLinks) {
      if (item===link) item.setAttribute('aria-current','page'); else item.removeAttribute('aria-current');
    }
    for (const panel of panels) panel.hidden=panel.dataset.view!==view;
    document.getElementById('view-title').textContent=link.firstChild.textContent.trim();
    document.getElementById('filter-label').hidden=!lists[view];
    search.value=''; applyFilter();
  }
  function updateCounts() {
    for (const [name,container] of Object.entries(lists)) {
      if (container.dataset.loaded) document.getElementById('count-'+name).textContent=container.dataset.loaded==='error'?'—':container.querySelectorAll('article,[data-record]').length;
    }
    applyFilter();
  }
  for (const container of Object.values(lists)) new MutationObserver(updateCounts).observe(container,{childList:true,attributes:true,attributeFilter:['data-loaded']});
  window.addEventListener('hashchange',showView);
  search.addEventListener('input',applyFilter);
  refresh.onclick=async()=>{
    refresh.disabled=true;
    try {await Promise.all([renderRequests(),renderApproved(),renderAssignments(),renderSchools()]);}
    finally {refresh.disabled=false;}
  };
  showView();
  init();

  async function init() {
    if (!api || !client || !(await api.isAdminUser())) return;
    blocked.hidden = true;
    content.hidden = false;
    await Promise.all([renderRequests(),renderApproved(),renderAssignments(),renderSchools()]);
  }

  const correctionFields = {
  "submitted_cue": "CUE",
  "neighborhood": "Barrio",
  "representative_name": "Nombre del representante",
  "representative_position": "Cargo del representante",
  "contact_email": "Correo institucional",
  "institutional_domain": "Dominio del correo institucional"
};
  function addCorrectionForm(item, request) {
    const details = document.createElement("details");
    details.innerHTML = '<summary>Pedir corrección</summary><form><label>Campo a corregir<select name="field"></select></label><label>Nota para el directivo<textarea name="note" required maxlength="500" rows="2"></textarea></label><button>Enviar pedido de corrección</button><p role="status"></p></form>';
    const form = details.querySelector("form");
    for (const [key, label] of Object.entries(correctionFields)) {
      if ((key === "contact_email" || key === "institutional_domain") && !request[key]) continue;
      form.elements.field.add(new Option(label,key));
    }
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector("button");
      button.disabled = true;
      try {
        const {error} = await client.rpc("request_institution_correction", {p_id:request.id,p_field:form.elements.field.value,p_note:form.elements.note.value.trim()});
        if (error) throw error;
        requestStatus.textContent = "Corrección solicitada. El directivo puede verla en Mis solicitudes.";
        await renderRequests();
      } catch (error) {
        form.querySelector("p").textContent = error.message;
      } finally { button.disabled = false; }
    };
    item.append(details);
  }

  async function renderRequests() {
    var response = await client.from("institution_requests")
      .select("*").eq("status", "pending")
      .order("created_at", { ascending: true });
    requestsList.dataset.loaded=response.error?'error':'ok';
    requestsList.replaceChildren();
    if (response.error) { requestStatus.textContent="No pudimos cargar las solicitudes."; return; }
    (response.data || []).forEach(function (request) {
      var item = document.createElement("article");
      item.className = "ia-request";
      item.innerHTML =
        "<span><strong></strong><small></small><em></em></span>" +
        '<div><button type="button" data-action="approve">Aprobar</button>' +
        '<button type="button" data-action="reject">Rechazar</button></div>';
      item.querySelector("strong").textContent = request.official_school_name;
      item.querySelector("small").textContent =
        [request.representative_name,request.representative_position,request.institutional_domain && "@"+request.institutional_domain,request.contact_email,request.neighborhood && "Barrio " + request.neighborhood,request.submitted_cue && "CUE " + request.submitted_cue].filter(Boolean).join(" · ");
      item.querySelector("em").textContent =
        "Nombre corto: " + request.short_name +
        " · Plan: " + (request.requested_plan || "Comunidad") +
        (request.requested_plan && request.requested_plan !== "Comunidad"
          ? " (" + (request.billing_cycle === "annual" ? "anual" : "mensual") + ")"
          : "");
      item.querySelector('[data-action="approve"]').addEventListener("click", function () {
        if (window.confirm("¿Verificaste que esta persona representa al colegio? Aprobar habilita el pago.")) void reviewRequest(request.id, "approve");
      });
      item.querySelector('[data-action="reject"]').addEventListener("click", function () {
        void reviewRequest(request.id, "reject");
      });
      addCorrectionForm(item, request);
      requestsList.appendChild(item);
    });
    if (!requestsList.children.length) {
      requestsList.innerHTML = "<p>No hay solicitudes pendientes.</p>";
    }
  }

  async function reviewRequest(id, action) {
    if (
      action === "reject" &&
      !window.confirm("¿Seguro que querés rechazar esta solicitud?")
    ) return;
    var buttons = requestsList.querySelectorAll("button");
    buttons.forEach(function (button) { button.disabled = true; });
    requestStatus.textContent =
      action === "approve" ? "Aprobando solicitud…" : "Rechazando solicitud…";
    var rpcName = action === "approve"
      ? "approve_institution_request"
      : "reject_institution_request";
    var result = await client.rpc(rpcName, { p_request_id: id });
    if (result.error) {
      requestStatus.textContent = "No se pudo completar: " + result.error.message;
      buttons.forEach(function (button) { button.disabled = false; });
      return;
    }
    requestStatus.textContent =
      action === "approve"
        ? "Solicitud aprobada. El representante puede consultar el estado y continuar con su suscripción."
        : "Solicitud rechazada.";
    await Promise.all([renderRequests(),renderApproved(),renderAssignments(),renderSchools()]);
  }

  async function renderApproved() {
    const container=document.getElementById('approved-unpaid');
    const {data,error}=await client.from('institution_requests').select('official_school_name,representative_name,contact_email,institutional_domain')
      .eq('status','approved').is('activated_at',null).order('reviewed_at',{ascending:false});
    container.dataset.loaded=error?'error':'ok';
    container.replaceChildren();
    if (error || !data.length) container.textContent=error?'No pudimos consultar las aprobaciones.':'No hay aprobaciones pendientes de pago.';
    for (const row of data || []) {
      const line=document.createElement('p');
      line.dataset.record='';
      line.textContent=[row.official_school_name,row.representative_name,row.institutional_domain && "@"+row.institutional_domain,row.contact_email].filter(Boolean).join(' · ');
      container.append(line);
    }
  }
  async function renderAssignments() {
    const list=document.getElementById('paid-assignments');
    const feedback=document.getElementById('assignment-feedback');
    const {data,error}=await client.rpc('pending_paid_school_admins');
    list.dataset.loaded=error?'error':'ok';
    list.replaceChildren();
    if (error || !data.length) list.textContent=error?'No pudimos consultar los pagos.':'No hay pagos pendientes de asignación.';
    for (const row of data || []) {
      const card=document.createElement('article');
      card.className='ia-request';
      const details=document.createElement('span');
      const title=document.createElement('strong');
      title.textContent=row.school_name;
      const email=document.createElement('small');
      email.textContent='Cuenta registrada: '+row.account_email;
      const contact=document.createElement('em');
      contact.textContent=[row.representative,row.contact_email && 'Contacto institucional: '+row.contact_email].filter(Boolean).join(' · ');
      details.append(title,email,contact);
      const grant=document.createElement('button');
      grant.textContent=row.email_confirmed?'Asignar admin del colegio':'Correo pendiente de confirmación';
      grant.disabled=!row.email_confirmed;
      grant.onclick=async()=>{
        if (!confirm('¿Asignar a '+row.account_email+' como administrador de '+row.school_name+'?')) return;
        grant.disabled=true;
        try {
          const result=await client.rpc('assign_paid_school_admin',{p_request:row.request_id,p_email:row.account_email});
          if (result.error) throw result.error;
          feedback.textContent='Administrador asignado a '+row.school_name+'.';
          await Promise.all([renderAssignments(),renderSchools()]);
        } catch(err){feedback.textContent=err.message;grant.disabled=false;}
      };
      card.append(details,grant);list.append(card);
    }
  }
  async function renderSchools() {
    var result = await client
      .from("schools")
      .select("*").eq("portal_enabled",true).eq("membership_status","active")
      .order("name", { ascending: true });
    var schools = result.data || [];
    var active = schools.filter(function (school) {
      return school.portal_enabled && school.membership_status === "active";
    });
    const selected = selector.value;
    selector.replaceChildren(...active.map(school => new Option((school.display_name || school.name) + " · " + (school.community_code || school.code), school.id)));
    if (active.some(school => school.id === selected)) selector.value = selected;
    form.hidden = selector.disabled = !active.length;
    if (active.length) await manageRoles("list");
    else {
      roles.replaceChildren();
      roleStatus.textContent = result.error ? "No se pudieron cargar los colegios." : "Todavía no hay portales activos.";
    }
    list.dataset.loaded=result.error?'error':'ok';
    activeCount.textContent = result.error?'—':String(active.length);
    list.replaceChildren();

    active.forEach(function (school) {
      var code = String(school.community_code || school.code || "");
      var name = school.display_name || school.name || code;
      var item = document.createElement("article");
      item.className = "ia-school";
      item.innerHTML =
        '<span class="ia-school__mark"></span>' +
        '<span><strong></strong><small></small></span>' +
        '<a target="_blank" rel="noopener">Abrir portal ↗</a>';
      item.querySelector(".ia-school__mark").style.background =
        school.primary_color || "#0B2E6B";
      item.querySelector(".ia-school__mark").textContent =
        name.split(/\s+/).slice(0, 2).map(function (part) { return part[0]; }).join("").toUpperCase();
      item.querySelector("strong").textContent = name;
      item.querySelector("small").textContent =
        code + " · " + (school.membership_status || "sin membresía");
      item.querySelector("a").href =
        "/colegio/" + encodeURIComponent(code.toLowerCase());
      list.appendChild(item);
    });
    if (!active.length) {
      list.textContent=result.error?"No pudimos cargar los portales.":"No hay portales institucionales activos todavía.";
    }
  }
})();
