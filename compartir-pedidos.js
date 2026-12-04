(() => {
  const byId = id => document.getElementById(id);
  const picker = byId("share-picker");
  const launch = byId("share-requests");
  const materials = byId("share-materials");
  const create = byId("share-create");
  const result = byId("share-result");
  const status = byId("share-status");
  let items = [];
  let revision = 0;

  window.setShareableRequests = requests => {
    items = requests;
    launch.hidden = !items.length;
    if (picker.open) picker.close();
  };
  const selected = () => Array.from(materials.querySelectorAll("input:checked"), el => el.value);
  function resetLink() {
    revision++;
    result.hidden = true;
    status.textContent = "";
    create.disabled = selected().length === 0;
  }
  launch.onclick = () => {
    materials.replaceChildren(...items.map(item => {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.value = item.id;
      label.append(check, document.createTextNode(item.title));
      return label;
    }));
    resetLink();
    picker.showModal();
  };
  byId("share-close").onclick = () => picker.close();
  materials.onchange = resetLink;
  create.onclick = async () => {
    const request = ++revision;
    create.disabled = true;
    status.textContent = "Creando enlace…";
    try {
      const {data, error} = await window.colegioLibreSupabase.rpc("create_wanted_share", {p_materials:selected()});
      if (error || !data) throw Error();
      if (request !== revision) return;
      const url = new URL("/pedido-compartido.html", location.origin);
      url.searchParams.set("lista", data);
      byId("share-url").value = url.href;
      byId("share-whatsapp").href = "https://wa.me/?text=" + encodeURIComponent("Estos son los materiales que estoy buscando para el cole. " + url.href);
      result.hidden = false;
      status.textContent = "Enlace listo para compartir.";
    } catch {
      if (request !== revision) return;
      status.textContent = "No pudimos crear el enlace. Volvé a intentar.";
      create.disabled = false;
    }
  };
  byId("share-copy").onclick = async () => {
    const input = byId("share-url");
    try {
      await navigator.clipboard.writeText(input.value);
      status.textContent = "Enlace copiado.";
    } catch {
      input.select();
      status.textContent = "Seleccionamos el enlace para que puedas copiarlo.";
    }
  };
})();
