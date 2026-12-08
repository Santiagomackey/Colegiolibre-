(function () {
  "use strict";

  var api = window.colegioLibreApi;
  var client = window.colegioLibreSupabase;
  var form = document.getElementById("institution-request-form");
  var loginRequired = document.getElementById("login-required");
  var search = document.getElementById("school-search");
  var results = document.getElementById("school-results");
  var selected = document.getElementById("selected-school");
  var officialCode = document.getElementById("official-code");
  var officialName = document.getElementById("official-name");
  var status = document.getElementById("request-status");
  const query = new URLSearchParams(location.search);
  const returning = query.get("payment") === "return";
  const management = document.getElementById("subscription-management");
  if (management && (returning || query.get("gestion") === "1" || location.hash === "#solicitudes")) {
    document.getElementById("planes").remove();
    management.replaceWith(management.content.cloneNode(true));
  }
  var requestList = document.getElementById("my-requests");
  const paymentReturn = document.getElementById("payment-return");
  const returnedRequest = returning ? query.get("request_id") : null;
  const currency = new Intl.NumberFormat("es-AR", {style:"currency", currency:"ARS", currencyDisplay:"code", maximumFractionDigits:0});
  let confirmationTimer;
  let confirmationChecks = 0;
  var timer = null;
  var searchSequence = 0;
  var sending = false;
  var currentUser = null;
  var requestedCodeEdited = false;
  var selectedPlan = "Institucional";
  var selectedBilling = form && query.get("cycle") === "annual" ? "annual" : "monthly";

  if (form || requestList) init();

  bindPricing();

  function bindPricing() {
    var viewPlansButton = document.getElementById("view-plans-button");
    var pricingSection = document.getElementById("planes");
    var billingButtons = document.querySelectorAll("[data-billing]");
    var prices = document.querySelectorAll(".ib-price[data-monthly]");
    if (viewPlansButton && pricingSection) {
      viewPlansButton.addEventListener("click", function (event) {
        event.preventDefault();
        var top = pricingSection.getBoundingClientRect().top + window.scrollY - 86;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        window.setTimeout(function () { pricingSection.querySelector("h2")?.focus?.(); }, 450);
      });
    }
    billingButtons.forEach(function (button) {
      button.addEventListener("click", function () {
        var billing = button.dataset.billing;
        selectedBilling = billing;
        var billingInput = document.getElementById("billing-cycle");
        if (billingInput) billingInput.value = billing;
        billingButtons.forEach(function (item) { item.classList.toggle("is-active", item === button); });
        prices.forEach(function (price) {
          price.querySelector("strong").textContent = "$" + price.dataset[billing];
          price.querySelector(".ib-price-period").textContent = billing === "annual" ? "/año" : "/mes";
          var note = price.parentElement.querySelector(".ib-price-note");
          if (note) note.textContent = note.dataset[billing + "Note"];
        });
        document.querySelectorAll("[data-select-plan]").forEach(function (link) {
          const url = new URL(link.href);
          url.searchParams.set("cycle", billing);
          link.href = url.href;
        });
      });
    });
  }

  function renderSelectedPlan() {
    const annual = selectedBilling === "annual";
    const selector = document.getElementById("checkout-period");
    selector.value = selectedBilling;
    form.elements.billing_cycle.value = selectedBilling;
    document.getElementById("checkout-amount").textContent = annual ? "$199.000 ARS" : "$19.900 ARS";
    document.getElementById("checkout-renewal").textContent = annual
      ? "Precio anual: $199.000 · Ahorrás $39.800 (2 meses)."
      : "Precio mensual: $19.900";
    const url = new URL(location.href);
    url.searchParams.set("cycle", selectedBilling);
    loginRequired.querySelector("a").href = "/login?next=" + encodeURIComponent(url.pathname + url.search);

  }

  async function init() {
    if (form) {
      renderSelectedPlan();
      document.getElementById("checkout-period").addEventListener("change", event => {
        selectedBilling = event.target.value;
        renderSelectedPlan();
      });
    }
    currentUser = await api.getCurrentUser(true);
    if (form) {
      form.elements.requested_plan.value = selectedPlan;
      form.elements.billing_cycle.value = selectedBilling;
      document.getElementById("payment-controls").hidden = !currentUser;
      loginRequired.hidden = Boolean(currentUser);
      form.hidden = !currentUser;
      updateAddress();
      if (currentUser) {
        bind();
        form.elements.account_email.value = currentUser.email || '';

      }
      return;
    }
    if (!currentUser) {
      if (returning || requestList) {
        const login = document.createElement("a");
        login.href = "/login?next=" + encodeURIComponent(location.pathname + location.search);
        login.textContent = "Iniciar sesión para consultar el pago";
        showPaymentReturn("Consultá tu suscripción", "Entrá con la cuenta que solicitó el portal.", login);
      }
      requestList.textContent = "";
      return;
    }
    await renderRequests();
  }

  function slugify(value) {
    return String(value || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "").slice(0, 45);
  }

  function bind() {
    form.elements.institutional_domain.addEventListener("input", event => event.target.setCustomValidity(""));
    search.addEventListener("input", function () {
      window.clearTimeout(timer);
      var request = ++searchSequence;
      clearSchool();
      results.replaceChildren();
      search.setCustomValidity("");
      var query = search.value.trim();
      if (query.length < 2) {
        results.replaceChildren();
        return;
      }
      timer = window.setTimeout(function () { void findSchools(query, request); }, 260);
    });
    document.getElementById("change-school").addEventListener("click", function () {
      clearSchool();
      search.value = "";
      search.focus();
    });
    form.elements.requested_code.addEventListener("input", function () {
      requestedCodeEdited = true;
      updateAddress();
    });
    form.elements.short_name.addEventListener("input", function () {
      if (!requestedCodeEdited) {
        form.elements.requested_code.value = slugify(form.elements.short_name.value);
        updateAddress();
      }
    });
    const options = document.getElementById("portal-options");
    options.addEventListener("invalid", () => { options.open = true; }, true);
    form.addEventListener("submit", submit);
  }

  function clearSchool() {
    form.elements.submitted_cue.value = "";
    officialCode.value = "";
    officialName.value = "";
    selected.hidden = true;
    document.getElementById("portal-options").hidden = true;
    document.getElementById("school-consent").hidden = true;
    form.elements.authority_confirmed.disabled = true;
    form.elements.authority_confirmed.checked = false;
    form.elements.short_name.disabled = form.elements.requested_code.disabled = true;
    search.required = true;
    search.hidden = false;
    search.labels[0].hidden = false;
  }

  function updateAddress() {
    const slug = slugify(form.elements.requested_code.value) || "nombre-del-colegio";
    document.getElementById("request-address").textContent =
      "colego.com.ar/" + (slug.endsWith("-school") ? "" : "colegio-") + slug;
  }

  async function findSchools(query, request) {
    results.innerHTML = '<div class="ib-result">Buscando…</div>';
    var schools;
    try {
      schools = await api.searchSchools(query, 8);
    } catch (_) {
      if (request === searchSequence) results.textContent = "No pudimos buscar colegios. Volvé a intentar.";
      return;
    }
    if (request !== searchSequence) return;
    results.replaceChildren();
    schools.forEach(function (school) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "ib-result";
      button.innerHTML = "<strong></strong><small></small><small class='school-cue'></small>";
      button.querySelector("strong").textContent = school.official_name || school.name;
      button.querySelector("small").textContent = [school.city, school.province, school.address]
        .filter(Boolean).join(" · ");
      button.querySelector(".school-cue").textContent = school.cue ? "CUE " + school.cue : "";
      button.addEventListener("click", function () { chooseSchool(school); });
      results.appendChild(button);
    });
    if (!schools.length) {
      results.innerHTML = '<div class="ib-result">No encontramos coincidencias. Probá con otra palabra del nombre.</div>';
    }
  }

  function chooseSchool(school) {
    var name = school.official_name || school.name;
    officialCode.value = school.database_code || school.code;
    officialName.value = name;
    form.elements.submitted_cue.value = school.cue || '';
    selected.hidden = false;
    document.getElementById("portal-options").hidden = false;
    document.getElementById("school-consent").hidden = false;
    form.elements.authority_confirmed.disabled = false;
    form.elements.authority_confirmed.checked = false;
    form.elements.short_name.disabled = form.elements.requested_code.disabled = false;
    search.setCustomValidity("");
    search.required = false;
    search.hidden = true;
    search.labels[0].hidden = true;
    selected.querySelector("strong").textContent = name;
    selected.querySelector("small").textContent =
      [school.address, school.city, school.province].filter(Boolean).join(" · ");
    form.elements.short_name.value = name.replace(/^(instituto|colegio|escuela)\s+/i, "").slice(0, 50);
    form.elements.requested_code.value = slugify(form.elements.short_name.value);
    requestedCodeEdited = false;
    updateAddress();
    results.replaceChildren();
    document.getElementById("change-school").focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    if (!officialCode.value) {
      search.setCustomValidity("Seleccioná un colegio de los resultados.");
      search.reportValidity();
      return;
    }
    var data = new FormData(form);
    const domainField = form.elements.institutional_domain;
    const domain = domainField.value.trim().replace(/^@/, '').toLowerCase();
    domainField.value = domain;
    if (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
      domainField.setCustomValidity("Ingresá solo el dominio, por ejemplo ecclestonschool.edu.ar.");
      domainField.reportValidity();
      return;
    }
    var record = {
      applicant_user_id: currentUser.id,
      official_school_code: officialCode.value,
      official_school_name: officialName.value,
      requested_code: slugify(data.get("requested_code")),
      short_name: String(data.get("short_name") || "").trim(),
      neighborhood: String(data.get("neighborhood") || "").trim(),
      submitted_cue: String(data.get("submitted_cue") || "").trim(),
      representative_name: String(data.get("representative_name") || "").trim(),
      representative_position: String(data.get("representative_position") || "").trim(),
      institutional_domain: domain,
      primary_color: "#0B2E6B",
      secondary_color: "#67C23A",
      accent_color: "#FFC72C",
      requested_plan: String(data.get("requested_plan") || selectedPlan),
      billing_cycle: String(data.get("billing_cycle") || selectedBilling),
      status: "pending"
    };
    if (!record.requested_code || !record.short_name) {
      status.textContent = "Completá el nombre visible y la dirección del portal.";
      status.focus();
      return;
    }
    sending = true;
    document.getElementById("checkout-period").disabled = true;
    var button = document.getElementById("request-submit-label");
    button.disabled = true;
    status.textContent = "Enviando solicitud…";
    try {
      var result = await client.from("institution_requests").insert(record).select("id").single();
      let requestId = result.data?.id;
      if (result.error?.code === "23505") {
        const existing = await client.from("institution_requests").select("id,billing_cycle")
          .eq("applicant_user_id",currentUser.id).eq("official_school_code",officialCode.value)
          .eq("requested_plan",selectedPlan).eq("status","pending").maybeSingle();
        if (!existing.data) throw Error("Este colegio ya tiene una inscripción en curso.");
        requestId = existing.data.id;
        const saved = await client.rpc("complete_pending_school_domain", {p_id:requestId,p_barrio:record.neighborhood,p_cue:record.submitted_cue,p_name:record.representative_name,p_position:record.representative_position,p_domain:record.institutional_domain});
        if (saved.error) throw Error(saved.error.message);
      }
      if (!requestId) throw Error("No pudimos guardar los datos del colegio. Volvé a intentar.");
      window.location.assign("/instituciones?gestion=1#solicitudes");
    } catch (error) {
      status.textContent = error.message || "No pudimos enviar la solicitud.";
    } finally {
      sending = false;
      document.getElementById("checkout-period").disabled = false;
      button.disabled = false;
      status.focus();
    }
  }

  const correctionFields = {
  "submitted_cue": "CUE",
  "neighborhood": "Barrio",
  "representative_name": "Nombre del representante",
  "representative_position": "Cargo del representante",
  "contact_email": "Correo institucional",
  "institutional_domain": "Dominio del correo institucional"
};
  function addCorrectionEditor(item, request) {
    const field = request.correction_field;
    if (!Object.hasOwn(correctionFields, field)) return;
    const details = document.createElement("details");
    details.innerHTML = '<summary>Corregir datos</summary><form><fieldset><legend>Datos de la solicitud</legend></fieldset><button class="ib-pay-button">Reenviar para verificar</button><p role="status"></p></form>';
    const editor = details.querySelector("form");
    for (const [key, title] of Object.entries(correctionFields)) {
      const label = document.createElement("label");
      if (key !== field && (key === "contact_email" || key === "institutional_domain") && !request[key]) continue;
      label.textContent = title;
      const input = document.createElement("input");
      input.name = key;
      input.value = request[key] || "";
      input.disabled = key !== field;
      input.required = key === field;
      input.type = key === "contact_email" ? "email" : "text";
      if (key === "submitted_cue") { input.inputMode = "numeric"; input.pattern = "([0-9]{7}|[0-9]{9})"; }
      label.append(input);
      editor.querySelector("fieldset").append(label);
    }
    editor.onsubmit = async event => {
      event.preventDefault();
      const button = editor.querySelector("button");
      button.disabled = true;
      try {
        const {error} = await client.rpc("resubmit_institution_correction",{p_id:request.id,p_version:request.correction_version,p_value:editor.elements[field].value});
        if (error) throw error;
        await renderRequests();
      } catch (error) { editor.querySelector("p").textContent = error.message; }
      finally { button.disabled = false; }
    };
    item.append(details);
  }

  function requestProgress(request, plan) {
    if (request.status === "needs_correction") return ["Necesita corrección", (correctionFields[request.correction_field] || "Dato a corregir") + " · " + request.correction_note];
    if (request.status === "withdrawn") return ["Cancelada", "La solicitud fue cancelada."];
    if (request.status === "rejected") return ["Rechazada", "La solicitud no fue aprobada."];
    if (plan?.active) {
      if (plan.portalPath && editorLink(plan.portalPath)) return ["Portal habilitado", "Ya podés personalizar el portal de tu colegio."];
      return ["Pago acreditado", request.status === "pending" ? "Recibimos tu pago. Estamos verificando que representes al colegio." : "Recibimos tu pago. ColeGo tiene que habilitar tu acceso de administrador. Podés consultar el estado acá."];
    }
    if (request.status === "pending") return ["En revisión", "Recibimos tu solicitud. Estamos verificando que representes al colegio."];
    if (plan?.paidThrough) return ["Período pago vencido", "Terminó el período de acceso de tu colegio."];
    if (plan?.status === "authorized") return ["Esperando el primer cobro", "Mercado Pago todavía tiene que confirmar el primer pago."];
    if (plan?.status === "pending") return ["Pago pendiente", "Podés consultar el estado del pago o continuar en Mercado Pago."];
    if (plan?.status === "cancelled") return ["Renovación cancelada", "La renovación automática está cancelada."];
    if (plan?.status === "paused") return ["Renovación pausada", "La renovación automática está pausada."];
    return ["Aprobada", request.requested_plan === "Comunidad" ? "Tu comunidad ya está disponible." : "Verificamos tu solicitud. Ya podés pagar la suscripción."];
  }

  async function renderRequests() {
    var response = await client.from("institution_requests")
      .select("*").eq("applicant_user_id", currentUser.id)
      .order("created_at", { ascending: false });
    requestList.replaceChildren();
    if (response.error) {
      requestList.textContent = "No pudimos cargar tus solicitudes.";
      addBillingButton(requestList,"Volver a consultar",renderRequests);
      return;
    }
    const requests = response.data || [];
    const returnTarget = returning && (returnedRequest
      ? requests.find(request => request.id === returnedRequest)
      : requests.find(request => request.status === "approved" && request.requested_plan !== "Comunidad"));
    if (returning && (!returnTarget || returnTarget.status === "rejected" || returnTarget.requested_plan === "Comunidad")) {
      showPaymentReturn("Suscripción institucional", "Entrá con la cuenta que realizó la compra para consultar el estado del pago.");
    }
    requests.forEach(function (request) {
      var item = document.createElement("article");
      item.className = "ib-request";
      item.dataset.status = request.status;
      item.innerHTML = "<span><strong></strong><small></small></span><span class=\"ib-request__state\"><b></b></span>";
      item.querySelector("strong").textContent = request.official_school_name;
      const [stage, description] = requestProgress(request);
      item.querySelector("small").textContent = description;
      item.querySelector("b").textContent = stage;
      if (request.status === "withdrawn" && request === returnTarget) {
        showPaymentReturn("Pago cancelado", "Podés iniciar una nueva contratación desde la página del plan.");
      } else if (request.status === "approved" || (request === returnTarget && request.status === "pending")) {
        const controls = item.querySelector(".ib-request__state");
        if (request.requested_plan === "Comunidad") {
          const link = document.createElement("a");
          link.href = "/colegio?code=" + encodeURIComponent(request.official_school_code);
          link.textContent = "Ver comunidad";
          controls.append(link);
        } else {
          void renderBilling(request, item, request === returnTarget);
        }
      }
      if (request.status === "pending" && !request.submitted_cue) {
        const complete = document.createElement("a");
        complete.href="/solicitar-portal";
        complete.textContent="Completar datos de identificación";
        item.append(complete);
      }
      if (request.status === "needs_correction") addCorrectionEditor(item, request);
      requestList.appendChild(item);
    });
    if (!requestList.children.length) requestList.textContent = "Todavía no enviaste solicitudes para tu colegio.";
  }

  async function billing(requestId, options) {
    const session = await client.auth.getSession();
    const token = session.data?.session?.access_token;
    if (!token) throw Error("Iniciá sesión para continuar.");
    const params = new URLSearchParams({ request_id:requestId, refresh:"1" });
    const response = await fetch("/api/mercadopago-subscription" + (options ? "" : "?" + params), {
      method:options?"POST":"GET",
      headers:{ "Content-Type":"application/json", Authorization:"Bearer " + token },
      body:options?JSON.stringify({ request_id:requestId,...options }):undefined
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "No pudimos consultar el plan.");
    return result;
  }

  function showPaymentReturn(title, description, action) {
    if (!paymentReturn) return;
    const heading = document.createElement("h3");
    heading.textContent = title;
    const copy = document.createElement("p");
    copy.textContent = description;
    paymentReturn.replaceChildren(heading,copy);
    if (action) paymentReturn.append(action);
    paymentReturn.hidden = false;
  }

  function editorLink(path) {
    if (!/^\/(?:comunidad\/[a-z0-9_-]{1,80}|[a-z0-9_-]+-school|colegio-[a-z0-9_-]+)$/.test(path || "")) return null;
    const link = document.createElement("a");
    link.href = path + "/editor";
    link.textContent = "Personalizar mi colegio";
    link.className = "ib-editor-link";
    return link;
  }

  function updatePaymentReturn(plan, request, item) {
    const editor = plan.active && editorLink(plan.portalPath);
    if (editor) {
      showPaymentReturn("Portal habilitado", "Tu plan está activo. Ya podés personalizar y publicar el portal privado de tu colegio.", editor);
      return;
    }
    if (plan.active && !editor) {
      showPaymentReturn("Pago acreditado", request.status === "pending"
        ? "Estamos verificando tu representación del colegio. Cuando esté confirmada podrás abrir el editor desde esta página."
        : "ColeGo debe asignar el permiso de administrador a tu cuenta registrada.");
      return;
    }
    const waiting = plan.enabled && ["pending","authorized"].includes(plan.status);
    showPaymentReturn(
      waiting ? "Estamos verificando el pago" : "Suscripción institucional",
      waiting ? "Una vez acreditado el pago, ColeGo podrá asignar el administrador."
        : "Revisá el estado de tu solicitud para continuar."
    );
    if (!waiting) return;
    const refresh = document.createElement("div");
    paymentReturn.append(refresh);
    addBillingButton(refresh,"Consultar estado",async () => {
      clearTimeout(confirmationTimer);
      await renderBilling(request,item,true);
    });
    if (confirmationChecks < 8) {
      confirmationChecks++;
      confirmationTimer = setTimeout(() => {
        if (item.isConnected && !document.hidden) void renderBilling(request,item,true);
      }, 5000);
    }
  }

  async function renderBilling(request, item, fromReturn = false) {
    if (item.dataset.billingLoading) return;
    item.dataset.billingLoading = "true";
    const controls = item.querySelector(".ib-request__state");
    const label = item.querySelector("b");
    if (fromReturn) clearTimeout(confirmationTimer);
    controls.replaceChildren(label);
    label.textContent = "Consultando plan…";
    try {
      const plan = await billing(request.id);
      if (!item.isConnected) return;
      if (fromReturn) updatePaymentReturn(plan,request,item);
      const [stage, description] = requestProgress(request, plan);
      label.textContent = stage;
      item.querySelector("span > small").textContent = description;
      if (plan.active && ["paused","cancelled"].includes(plan.status)) {
        const renewal = document.createElement("small");
        renewal.textContent = plan.status === "paused" ? "Renovación pausada" : "Renovación cancelada";
        controls.append(renewal);
      }
      if (plan.paidThrough) {
        const until = document.createElement("small");
        until.textContent = "Pago hasta el " + new Date(plan.paidThrough).toLocaleDateString("es-AR");
        controls.append(until);
      }
      if (plan.nextPaymentDate && plan.status === "authorized") {
        const next = document.createElement("small");
        next.textContent = "Próximo cobro: " + new Date(plan.nextPaymentDate).toLocaleDateString("es-AR", {timeZone:"America/Argentina/Buenos_Aires"}) + " · " + currency.format(plan.amount);
        controls.append(next);
      }
      if (plan.renewalFailed) {
        const warning = document.createElement("p");
        warning.textContent = "El último cobro fue rechazado. Revisá el medio de pago de la suscripción en Mercado Pago.";
        controls.append(warning);
      }
      const editor = plan.active && editorLink(plan.portalPath);
      if (editor) controls.append(editor);

      if (!plan.enabled) {
        const help = document.createElement("small");
        help.textContent = "La contratación a través de Mercado Pago todavía no está disponible.";
        controls.append(help);
        return;
      }
      if (request.status === "approved" && !plan.active && ["none","pending"].includes(plan.status) && plan.prices) {
        const checkout = document.createElement("div");
        checkout.className = "ib-checkout";
        const cycle = document.createElement("select");
        cycle.setAttribute("aria-label","Frecuencia de facturación");
        for (const [value,title] of [["monthly","Mensual"],["annual","Anual"]]) {
          const amount = plan.cycle === value && plan.amount ? plan.amount : plan.prices[value];
          const option = document.createElement("option");
          option.value = value;
          option.textContent = title + " · " + currency.format(amount);
          cycle.append(option);
        }
        cycle.value = plan.cycle || request.billing_cycle || "monthly";
        cycle.disabled = Boolean(plan.cycle);
        const recipient = document.createElement("small");
        recipient.textContent = "Mercado Pago cobrará automáticamente con la frecuencia elegida hasta que canceles.";
        checkout.append(cycle,recipient);
        controls.append(checkout);
        addBillingButton(checkout,plan.checkoutReady ? "Continuar en Mercado Pago" : "Pagar suscripción", async () => {
          const result = await billing(request.id,{cycle:cycle.value});
          if (!result.init_point) throw Error("No pudimos abrir el checkout. Consultá el estado del plan.");
          window.location.assign(result.init_point);
        });
      }
      if (plan.refreshUnavailable) {
        const message = document.createElement("small");
        message.textContent = "Mercado Pago no respondió. Mostramos el último estado confirmado.";
        controls.append(message);
      }
      if ((plan.active && !editor) || ["pending","authorized","paused"].includes(plan.status) || plan.refreshUnavailable) {
        addBillingButton(controls,"Consultar estado",() => renderBilling(request,item,fromReturn));
      }
      if (plan.canCancel) {
        addBillingButton(controls,plan.status === "pending" ? "Cancelar pago pendiente" : "Cancelar renovación",async () => {
          const confirmation = plan.status === "pending" ? "¿Cancelar esta contratación pendiente?"
            : "¿Cancelar la renovación de este plan? El acceso continúa hasta el fin del período pagado.";
          if (!window.confirm(confirmation)) return;
          await billing(request.id,{action:"cancel"});
          await renderRequests();
        });
      }
    } catch (error) {
      label.textContent = "Estado sin actualizar";
      item.querySelector("span > small").textContent = error.message;
      addBillingButton(controls,"Volver a consultar",() => renderBilling(request,item,fromReturn));
    } finally {
      delete item.dataset.billingLoading;
    }
  }

  function addBillingButton(container, title, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ib-pay-button";
    button.textContent = title;
    let message;
    button.addEventListener("click",async () => {
      message?.remove();
      button.disabled = true;
      try { await handler(); }
      catch (error) {
        message = document.createElement("small");
        message.setAttribute("role","status");
        message.textContent = error.message;
        button.after(message);
      } finally { button.disabled = false; }
    });
    container.append(button);
  }
})();
