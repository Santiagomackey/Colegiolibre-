(() => {
  const client = window.colegioLibreSupabase;
  const formatter = new Intl.DateTimeFormat("es-AR", {dateStyle:"medium", timeStyle:"short", timeZone:"America/Argentina/Buenos_Aires"});
  function el(tag,text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  async function read(filters) {
    const {data,error} = await client.rpc("read_order_pickups",filters);
    if (error) throw error;
    return data || [];
  }
  function summary(pickup) {
    if (!pickup.meeting_at) return "Sin coordinar";
    return (pickup.confirmed ? "Retiro coordinado" : "Propuesta pendiente") + " · " +
      formatter.format(new Date(pickup.meeting_at)) + " · " + pickup.place;
  }
  function action(label,fn) {
    const button = el("button",label);
    button.type = "button"; button.className = "pickup-action"; button.onclick = fn;
    return button;
  }
  function mount(host,pickup,showTitle=false) {
    host.replaceChildren();
    const line = el("strong",summary(pickup));
    line.className = "pickup-summary";
    line.dataset.state = pickup.confirmed ? "confirmed" : pickup.meeting_at ? "pending" : "empty";
    if (showTitle) host.append(el("small",pickup.title));
    host.append(line,action(pickup.meeting_at ? "Ver propuesta" : "Coordinar retiro",()=>open(host,pickup,showTitle)));
  }
  function open(host,pickup,showTitle) {
    const dialog = el("dialog");
    dialog.className = "pickup-dialog";
    dialog.setAttribute("aria-label","Coordinar retiro");
    const form = el("form"), feedback = el("p");
    feedback.setAttribute("role","status");
    const when = el("input"), place = el("input");
    when.type="datetime-local"; when.required=true;
    place.required=true; place.maxLength=160; place.value=pickup.place || "";
    if(pickup.meeting_at) when.value=new Date(Date.parse(pickup.meeting_at)-3*3600000).toISOString().slice(0,16);
    const timeLabel=el("label","Día y hora (Argentina)"), placeLabel=el("label","Lugar de encuentro");
    timeLabel.append(when); placeLabel.append(place);
    const propose=el("button",pickup.meeting_at ? "Proponer otro horario" : "Enviar propuesta");
    propose.type="submit"; form.append(timeLabel,placeLabel,propose);
    const close=action("Cerrar",()=>dialog.close());
    dialog.append(el("h2",pickup.title || "Coordinar retiro"),el("p",summary(pickup)));
    if (pickup.can_confirm && Date.parse(pickup.meeting_at)>Date.now()) dialog.append(action("Confirmar retiro",()=>save("confirm")));
    if (pickup.meeting_at && !pickup.can_confirm && !pickup.confirmed) dialog.append(el("p","Falta que la otra persona confirme."));
    dialog.append(form,feedback,close);
    form.onsubmit=e=>{e.preventDefault();void save("propose");};
    async function save(mode) {
      const buttons=[...dialog.querySelectorAll("button")];
      buttons.forEach(b=>b.disabled=true);
      let saved=false;
      try {
        const params={p_order:pickup.order_id,p_revision:pickup.revision,p_action:mode};
        if(mode==="propose") {
          params.p_when=new Date(when.value+"-03:00").toISOString();
          params.p_place=place.value.trim();
        }
        const {error}=await client.rpc("change_order_pickup",params);
        if(error) throw error;
        saved=true;
      } catch(error) {feedback.textContent=error.message || "No pudimos guardar el retiro.";}
      try {
        const [updated]=await read({p_orders:[pickup.order_id]});
        if(updated) mount(host,updated,showTitle);
        else host.textContent="El pedido ya no está disponible para coordinar.";
        if(saved) dialog.close();
        else if(!updated || updated.revision!==pickup.revision) {close.disabled=false;return;}
      } catch {
        if(saved) {feedback.textContent="Guardado. Actualizá la página para ver el acuerdo.";close.disabled=false;return;}
      }
      buttons.forEach(b=>b.disabled=false);
    }
    document.body.append(dialog);
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    dialog.showModal();
  }
  window.colegoPickup={read,mount};
})();