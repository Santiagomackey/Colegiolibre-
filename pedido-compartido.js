(() => {
  const token = new URLSearchParams(location.search).get("lista");
  const message = document.getElementById("share-state");
  const retry = document.getElementById("retry-share");
  const list = document.getElementById("shared-list");
  async function load() {
    retry.hidden = true;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token || "")) {
      message.textContent = "Este enlace de pedido no es válido.";
      return;
    }
    try {
      const {data, error} = await window.colegioLibreSupabase.rpc("read_wanted_share", {p_token:token});
      if (error) throw error;
      message.textContent = !data.length ? "Este pedido ya no está disponible." :
        data.some(item => item.pending) ? "¿Tenés alguno de estos materiales?" : "Ya consiguieron todos los materiales.";
      list.replaceChildren(...data.map(item => {
        const row = document.createElement("li");
        const title = document.createElement("strong");
        title.textContent = item.title;
        row.append(title);
        if (item.pending) {
          const link = document.createElement("a");
          link.href = "/mensajes?" + new URLSearchParams({wanted:item.id, share:token});
          link.textContent = item.category === "Libros" ? "Tengo este libro" : "Tengo este material";
          row.append(link);
        } else {
          const done = document.createElement("span");
          done.textContent = "Conseguido";
          row.append(done);
        }
        return row;
      }));
    } catch {
      list.replaceChildren();
      message.textContent = "No pudimos cargar el pedido.";
      retry.hidden = false;
    }
  }
  retry.onclick = load;
  window.addEventListener("pageshow", load);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
})();
