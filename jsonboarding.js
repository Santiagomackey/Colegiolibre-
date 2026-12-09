(() => {
  "use strict";

  const SEARCH_DELAY_MS = 320;
  const MIN_SEARCH_LENGTH = 2;
  const MAX_RESULTS = 18;
  const SAFE_DESTINATIONS = new Set([
    "/",
    "/perfil",
    "/publicar",
    "/mensajes",
    "/favoritos",
    "/colegio",
    "/mas"
  ]);

  let selectedOnboardingSchool = null;
  let onboardingUser = null;
  let onboardingProfile = null;
  let pendingDestination = "";
  let searchTimer = null;
  let searchRequestId = 0;
  let eventsBound = false;
  let paymentBusy = false;

  const byId = (id) => document.getElementById(id);

  function getSafeDestination(rawValue) {
    if (!rawValue) return "";

    try {
      const url = new URL(rawValue, window.location.href);
      const currentOrigin = window.location.origin;

      if (currentOrigin !== "null" && url.origin !== currentOrigin) return "";

      const page = url.pathname === "/" ? "/" : `/${url.pathname.split("/").filter(Boolean).pop()}`;
      if (!SAFE_DESTINATIONS.has(page)) return "";

      return `${page}${url.search}`;
    } catch (_error) {
      return "";
    }
  }

  function getRequestedDestination(options = {}) {
    const params = new URLSearchParams(window.location.search);
    return (
      getSafeDestination(options.next) ||
      getSafeDestination(params.get("next")) ||
      ""
    );
  }

  async function initOnboarding(options = {}) {
    const client = window.colegioLibreSupabase;
    const modal = byId("onboarding-modal");

    if (!client) {
      console.error("No se encontró el cliente de Supabase.");
      return { required: false, user: null };
    }

    if (!modal) {
      return { required: false, user: null };
    }

    const { data, error: userError } = await client.auth.getUser();
    const user = data?.user || null;

    const missingSession =
      userError?.name === "AuthSessionMissingError" ||
      String(userError?.message || "").toLowerCase().includes("session missing");

    if (userError && !missingSession) {
      console.error("No se pudo comprobar la sesión:", userError);
      return { required: false, user: null };
    }

    const requested = new URLSearchParams(location.search).get("onboarding") === "1";
    const destination = getRequestedDestination(options);
    const returnQuery = destination ? "next=" + encodeURIComponent(destination) : "";
    if (!user) {
      hideOnboarding();
      if (requested) location.replace("/login" + (returnQuery ? "?" + returnQuery : ""));
      return { required: false, user: null };
    }

    /* Defensa adicional: jamás mostrar la configuración del perfil si el
       proveedor todavía no confirmó el correo. */
    if (!user.email_confirmed_at && !user.confirmed_at) {
      await client.auth.signOut();
      hideOnboarding();
      window.location.replace("/login?verification=required" + (returnQuery ? "&" + returnQuery : ""));
      return { required: false, user: null };
    }

    const { data: profile, error: profileError } = await client
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      console.error("No se pudo comprobar el perfil:", profileError);
      return { required: false, user };
    }

    if (profile?.school_code && !options.force) {
      hideOnboarding();
      if (requested && destination && destination !== location.pathname + location.search) location.replace(destination);
      return { profile, required: false, user };
    }

    onboardingUser = user;
    onboardingProfile = profile || null;
    pendingDestination = getRequestedDestination(options);
    bindOnboardingEvents();
    prefillOnboardingForm();
    showOnboarding();

    return { profile, required: true, user };
  }

  function prefillOnboardingForm() {
    const nameInput = byId("onboarding-name");
    const levelSelect = byId("onboarding-school-level");
    const metadataLevel = onboardingUser?.user_metadata?.school_level || "";

    if (nameInput && !nameInput.value) {
      nameInput.value =
        onboardingProfile?.name ||
        onboardingUser?.user_metadata?.name ||
        "";
    }

    if (levelSelect && !levelSelect.value) {
      const savedLevel = onboardingProfile?.school_level || metadataLevel;
      const hasOption = [...levelSelect.options].some(
        (option) => option.value === savedLevel
      );
      levelSelect.value = hasOption ? savedLevel : "";
    }
  }

  function showOnboarding() {
    const modal = byId("onboarding-modal");
    const nameInput = byId("onboarding-name");

    byId("onboarding-profile-step").hidden = false;
    byId("onboarding-payment-step").hidden = true;
    modal.querySelector('[role="dialog"]').setAttribute("aria-labelledby", "onboarding-title");
    modal.hidden = false;
    document.body.classList.add("has-blocking-modal");
    window.setTimeout(() => nameInput?.focus(), 40);
  }

  function hideOnboarding() {
    const onboardingModal = byId("onboarding-modal");
    const schoolModal = byId("school-modal");

    if (onboardingModal) onboardingModal.hidden = true;
    if (schoolModal) schoolModal.hidden = true;
    document.body.classList.remove("has-blocking-modal");
  }

  function bindOnboardingEvents() {
    if (eventsBound) return;

    const form = byId("onboarding-form");
    const openSearch = byId("open-school-search");
    const closeSearch = byId("close-school-search");
    const schoolInput = byId("school-search-input");
    const schoolModal = byId("school-modal");
    const nameInput = byId("onboarding-name");
    const levelSelect = byId("onboarding-school-level");

    if (
      !form ||
      !openSearch ||
      !closeSearch ||
      !schoolInput ||
      !schoolModal ||
      !nameInput ||
      !levelSelect
    ) {
      console.error("Faltan elementos del onboarding en el HTML.");
      return;
    }

    eventsBound = true;

    openSearch.addEventListener("click", openSchoolSearch);
    closeSearch.addEventListener("click", closeSchoolSearch);

    nameInput.addEventListener("input", () => {
      nameInput.setAttribute("aria-invalid", "false");
      setOnboardingMessage("", "");
    });

    levelSelect.addEventListener("change", () => {
      levelSelect.setAttribute("aria-invalid", "false");
      setOnboardingMessage("", "");
    });

    schoolInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(
        () => searchSchools(schoolInput.value),
        SEARCH_DELAY_MS
      );
    });

    schoolInput.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      byId("school-results")?.querySelector(".school-result")?.focus();
    });

    schoolModal.addEventListener("click", (event) => {
      if (event.target === schoolModal) closeSchoolSearch();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !schoolModal.hidden) {
        closeSchoolSearch();
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (byId("onboarding-submit").disabled) return;
      try {
        await saveOnboardingProfile();
      } catch (_error) {
        setSubmitBusy(byId("onboarding-submit"), false);
        setOnboardingMessage("No se pudo guardar tu perfil. Probá nuevamente.", "error");
      }
    });
    byId("onboarding-payment-form").addEventListener("submit", connectOnboardingPayment);
    byId("onboarding-payment-skip").addEventListener("click", () => {
      if (!paymentBusy) finishOnboarding();
    });
  }

  function openSchoolSearch() {
    const schoolModal = byId("school-modal");
    const schoolInput = byId("school-search-input");

    schoolModal.hidden = false;
    schoolInput.value = selectedOnboardingSchool?.name || "";
    renderSearchHint(
      selectedOnboardingSchool
        ? "Podés elegir otro colegio o volver."
        : "Buscá por el nombre del colegio o sus siglas."
    );

    window.setTimeout(() => {
      schoolInput.focus();
      schoolInput.select();
    }, 40);
  }

  function closeSchoolSearch() {
    byId("school-modal").hidden = true;
    searchRequestId += 1;
    window.clearTimeout(searchTimer);
    byId("open-school-search")?.focus();
  }

  async function searchSchools(rawQuery) {
    const query = String(rawQuery || "").trim();
    const requestId = ++searchRequestId;

    if (query.length < MIN_SEARCH_LENGTH) {
      renderSearchHint("Escribí al menos 2 letras para buscar.");
      return;
    }

    setSchoolSearchState("loading", "Buscando en el padrón oficial…");

    try {
      const schools = await window.colegioLibreApi.searchSchools(query, MAX_RESULTS);

      if (requestId !== searchRequestId) return;
      renderSchoolResults(schools);
    } catch (error) {
      console.error("No se pudieron buscar colegios:", error);
      setSchoolSearchState(
        "error",
        "No pudimos buscar colegios en este momento. Probá nuevamente."
      );
    }
  }

  function renderSchoolResults(schools) {
    const results = byId("school-results");
    results.replaceChildren();

    const uniqueSchools = deduplicateSchools(schools);

    if (!uniqueSchools.length) {
      setSchoolSearchState(
        "empty",
        "No encontramos ese colegio. Probá con otra palabra del nombre."
      );
      return;
    }

    const fragment = document.createDocumentFragment();

    uniqueSchools.forEach((school) => {
      const button = document.createElement("button");
      const title = document.createElement("strong");
      const location = document.createElement("span");

      button.className = "school-result";
      button.type = "button";
      button.dataset.schoolId = school.school_id || "";

      title.textContent = preferredSchoolName(school);
      location.textContent = formatSchoolLocation(school);

      button.append(title, location);
      button.addEventListener("click", () => selectSchool(school));
      fragment.append(button);
    });

    results.append(fragment);
  }

  function deduplicateSchools(schools) {
    const seen = new Set();

    return (Array.isArray(schools) ? schools : []).filter((school) => {
      const key = school.community_code || school.code || school.school_id || school.id;

      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function normalizeSchoolKey(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("es")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function selectSchool(school) {
    selectedOnboardingSchool = {
      id: school.school_id || school.id,
      code: school.code,
      cue: school.cue || null,
      name: preferredSchoolName(school),
      official_name: school.official_name || school.name || "",
      province: school.province || "",
      city: school.city || "",
      zone_code: school.zone_code || school.city || school.province || "",
      address: school.address || "",
      education_levels: school.education_levels || []
    };

    const codeInput = byId("onboarding-school-code");
    const schoolButton = byId("open-school-search");
    if (codeInput) codeInput.value = selectedOnboardingSchool.code || "";
    schoolButton?.setAttribute("aria-invalid", "false");

    updateSelectedSchoolPreview(selectedOnboardingSchool);
    setOnboardingMessage("", "");
    closeSchoolSearch();
  }

  function validateOnboardingForm() {
    const nameInput = byId("onboarding-name");
    const levelSelect = byId("onboarding-school-level");
    const schoolButton = byId("open-school-search");
    const name = String(nameInput?.value || "").trim();
    const schoolLevel = String(levelSelect?.value || "").trim();

    nameInput?.setAttribute("aria-invalid", "false");
    levelSelect?.setAttribute("aria-invalid", "false");
    schoolButton?.setAttribute("aria-invalid", "false");

    if (name.length < 2) {
      nameInput?.setAttribute("aria-invalid", "true");
      setOnboardingMessage("Ingresá tu nombre.", "error");
      nameInput?.focus();
      return null;
    }

    if (!schoolLevel) {
      levelSelect?.setAttribute("aria-invalid", "true");
      setOnboardingMessage("Seleccioná tu nivel escolar.", "error");
      levelSelect?.focus();
      return null;
    }

    if (!selectedOnboardingSchool?.id || !selectedOnboardingSchool?.code) {
      schoolButton?.setAttribute("aria-invalid", "true");
      setOnboardingMessage("Buscá y seleccioná tu colegio.", "error");
      openSchoolSearch();
      return null;
    }

    return { name, schoolLevel };
  }

  async function saveProfileWithCompatibility(profile, schoolLevel) {
    const profileWithLevel = { ...profile, school_level: schoolLevel };
    let response = await window.colegioLibreSupabase
      .from("profiles")
      .upsert(profileWithLevel, { onConflict: "id" });

    if (
      response.error &&
      /school_level|column.*does not exist/i.test(response.error.message || "")
    ) {
      response = await window.colegioLibreSupabase
        .from("profiles")
        .upsert(profile, { onConflict: "id" });
    }

    return response;
  }

  async function saveOnboardingProfile() {
    const submitButton = byId("onboarding-submit");
    const formValues = validateOnboardingForm();

    if (!onboardingUser) {
      setOnboardingMessage("Tu sesión venció. Volvé a iniciar sesión.", "error");
      return;
    }

    if (!formValues) return;

    setSubmitBusy(submitButton, true);
    setOnboardingMessage("Comprobando el colegio…", "loading");

    const { data: school, error: schoolError } =
      await window.colegioLibreSupabase
        .from("schools")
        .select(
          "id, code, cue, name, display_name, community_code, province, city, zone_code, address, is_active"
        )
        .eq("id", selectedOnboardingSchool.id)
        .eq("is_active", true)
        .maybeSingle();

    if (schoolError || !school) {
      console.error("No se pudo verificar el colegio:", schoolError);
      selectedOnboardingSchool = null;
      updateSelectedSchoolPreview(null);
      setSubmitBusy(submitButton, false);
      setOnboardingMessage(
        "Ese colegio ya no está disponible. Seleccioná otro.",
        "error"
      );
      return;
    }

    setOnboardingMessage("Guardando tu perfil…", "loading");

    const profile = {
      id: onboardingUser.id,
      name: formValues.name,
      school_code: school.community_code || school.code,
      school_name: preferredSchoolName(school),
      zone_code: school.zone_code || school.city || school.province || null
    };

    const { error: saveError } = await saveProfileWithCompatibility(
      profile,
      formValues.schoolLevel
    );

    if (saveError) {
      console.error("No se pudo guardar el perfil:", saveError);
      setSubmitBusy(submitButton, false);
      setOnboardingMessage(
        "No se pudo guardar tu perfil. Probá nuevamente.",
        "error"
      );
      return;
    }

    try {
      const { error } = await window.colegioLibreSupabase.auth.updateUser({
        data: { name: formValues.name, school_level: formValues.schoolLevel }
      });
      if (error) console.warn("El perfil se guardó, pero no sus metadatos.");
    } catch (_error) {
      console.warn("El perfil se guardó, pero no sus metadatos.");
    }

    const firstSchool = !onboardingProfile?.school_code;
    onboardingProfile = { ...profile, account_status: "active" };
    if (!firstSchool) {
      finishOnboarding();
      return;
    }

    const checkout = window.colegioLibreMercadoPago;
    const payment = await checkout?.request('?seller=1').catch(() => null);
    if (payment?.linked) {
      finishOnboarding();
      return;
    }
    byId("onboarding-profile-step").hidden = true;
    byId("onboarding-payment-step").hidden = false;
    byId("onboarding-modal").querySelector('[role="dialog"]')
      .setAttribute("aria-labelledby", "onboarding-payment-title");
    byId("onboarding-payment-submit").focus();
  }

  async function connectOnboardingPayment(event) {
    event.preventDefault();
    if (paymentBusy) return;
    const connect = byId("onboarding-payment-submit");
    const skip = byId("onboarding-payment-skip");
    const message = byId("onboarding-payment-message");
    paymentBusy = connect.disabled = skip.disabled = true;
    message.textContent = "Abriendo Mercado Pago…";
    message.dataset.state = "loading";
    try {
      const { data } = await window.colegioLibreSupabase.auth.getUser();
      if (data?.user?.id !== onboardingUser?.id) throw Error("AUTH_REQUIRED");
      sessionStorage.setItem('colegiolibre-mp-onboarding-next',
        getPostOnboardingDestination(pendingDestination, onboardingProfile));
      await window.colegioLibreMercadoPago.connect();
    } catch (_) {
      sessionStorage.removeItem('colegiolibre-mp-onboarding-next');
      message.textContent = "No pudimos abrir Mercado Pago. Podés continuar y conectarlo desde Configuración.";
      message.dataset.state = "error";
    } finally {
      paymentBusy = connect.disabled = skip.disabled = false;
    }
  }

  function finishOnboarding() {
    byId("onboarding-payment-form").reset();
    window.dispatchEvent(new CustomEvent("colegiolibre:profile-ready", {
      detail: { destination: pendingDestination, profile: onboardingProfile }
    }));
    window.location.assign(getPostOnboardingDestination(pendingDestination, onboardingProfile));
  }

  function getPostOnboardingDestination(destination, profile) {
    const safeDestination = getSafeDestination(destination);
    if (safeDestination?.startsWith("/colegio")) {
      const schoolCode = String(profile?.school_code || "").trim();
      return schoolCode
        ? `/colegio?code=${encodeURIComponent(schoolCode)}`
        : "/";
    }

    return safeDestination || "/";
  }

  function updateSelectedSchoolPreview(school) {
    const preview = byId("selected-school-preview");
    const button = byId("open-school-search");
    const buttonText = byId("school-picker-text");

    if (!school) {
      preview.hidden = true;
      preview.replaceChildren();
      button?.classList.remove("has-selection");
      if (buttonText) buttonText.textContent = "Buscar y seleccionar mi colegio";
      return;
    }

    const name = document.createElement("strong");
    const location = document.createElement("span");

    name.textContent = school.name;
    location.textContent = formatSchoolLocation(school);

    preview.replaceChildren(name, location);
    preview.hidden = false;
    button?.classList.add("has-selection");
    if (buttonText) buttonText.textContent = "Cambiar colegio";
  }

  function renderSearchHint(text) {
    setSchoolSearchState("hint", text);
  }

  function setSchoolSearchState(kind, text) {
    const results = byId("school-results");
    const message = document.createElement("p");

    message.className = `school-empty school-empty--${kind}`;
    message.textContent = text;
    results.replaceChildren(message);
  }

  function setOnboardingMessage(text, kind) {
    const message = byId("onboarding-message");
    message.textContent = text;
    message.dataset.state = kind || "";
  }

  function setSubmitBusy(button, isBusy) {
    if (!button) return;
    button.disabled = isBusy;
    button.textContent = isBusy ? "Guardando…" : "Continuar";
  }

  function formatSchoolLocation(school) {
    const values = [school.city, school.province]
      .map((value) => String(value || "").trim())
      .filter(Boolean);

    return [...new Set(values)].join(" · ") || "Argentina";
  }

  function preferredSchoolName(school) {
    const searchable = [
      school?.display_name,
      school?.name,
      school?.official_name,
      school?.short_name,
      school?.aliases,
      school?.code,
      school?.address
    ].join(" ").toLocaleLowerCase("es");

    if (searchable.includes("eccleston")) return "Eccleston School";

    const locationNames = new Set(
      [school?.city, school?.province, school?.zone_code]
        .map((value) => String(value || "").trim().toLocaleLowerCase("es"))
        .filter(Boolean)
    );
    const candidates = [
      school?.display_name,
      school?.name,
      school?.official_name,
      school?.short_name
    ];
    return candidates.find((candidate) => {
      const value = String(candidate || "").trim();
      return value && !locationNames.has(value.toLocaleLowerCase("es"));
    }) || "Colegio sin nombre";
  }

  window.initOnboarding = initOnboarding;
})();
