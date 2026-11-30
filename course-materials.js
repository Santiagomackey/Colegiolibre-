window.courseMaterialList = function (api,manager) {
  function el(tag,text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  const box = el('section');
  box.id = 'materiales';
  box.className = 'school-block course-materials';
  const title = el('h2','Materiales por curso');
  const status = el('p','Cargando lista…');
  status.setAttribute('role','status');
  const picker = el('select');
  const courseLabel = el('label','Curso ');
  courseLabel.append(picker);
  const rows = el('div');
  const progress = el('p');
  box.append(title,courseLabel,progress,rows,status);
  let publishingSchool = null;
  let items = [], selected = '', busy = false;
  const request = body => api(body,false,{materials:'1'});
  async function refresh() {
    const result = await request();
    items = result.items;
    publishingSchool = result.publishingSchool;
    const courses = [...new Set(items.map(item => item.course))];
    if (!courses.includes(selected)) selected = courses[0] || '';
    picker.replaceChildren(...courses.map(course => el('option',course)));
    picker.value = selected;
    courseLabel.hidden = !courses.length;
    paint();
  }
  async function act(body,after) {
    if (busy) return;
    busy = true;
    box.setAttribute('aria-busy','true');
    status.textContent = 'Guardando…';
    try {
      await request(body);
      if (after) after();
      await refresh();
      status.textContent = body.action==='watch'?'Pedido activado. Podés verlo en Mis pedidos.':'Cambios guardados.';
    } catch (err) { status.textContent = err.message || 'No pudimos guardar. Volvé a intentar.'; }
    finally { busy = false; box.removeAttribute('aria-busy'); }
  }
  function button(label,action) {
    const b = el('button',label);
    b.type = 'button';
    b.className = 'button secondary';
    b.addEventListener('click',action);
    return b;
  }
  function paint() {
    rows.replaceChildren();
    const visible = items.filter(item => item.course===selected);
    progress.textContent = visible.length ? visible.filter(i => i.owned).length+' de '+visible.length+' materiales conseguidos' : 'El colegio todavía no cargó materiales.';
    for (const item of visible) {
      const row = el('article');
      row.append(el('h3',item.title));
      if (item.edition) row.append(el('p',item.edition));
      const actions = el('div');
      actions.className = 'material-actions';
      const own = button(item.owned?'✓ Ya lo tengo':'Ya lo tengo',() => act({action:item.owned?'unown':'own',id:item.id}));
      own.setAttribute('aria-pressed',String(item.owned));
      actions.append(own);
      if (publishingSchool) {
        const sell = el('a','Vender mi ejemplar');
        sell.href = '/publicar?' + new URLSearchParams({
          from:'material', school:publishingSchool, category:'Libros', title:item.title, edition:item.edition || ''
        });
        actions.append(sell);
      }
      if (item.products.length) {
        const details = el('details');
        details.append(el('summary','Ver usados'));
        for (const product of item.products) {
          const link = el('a',product.title+' · '+Number(product.price).toLocaleString('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}));
          link.href = '/producto?id='+encodeURIComponent(product.id);
          details.append(link);
        }
        actions.append(details);
      }
      if (item.watching) {
        const link = el('a','Ver mi pedido');
        link.href='/perfil?view=requests';
        actions.append(link);
      } else if (!item.owned && !item.products.length) {
        actions.append(button('Avisarme',() => act({action:'watch',id:item.id})));
      }
      if (manager) actions.append(button('Quitar de la lista',() => {
        if (confirm('¿Quitar «'+item.title+'» de la lista de '+item.course+'?')) void act({action:'remove',id:item.id});
      }));
      row.append(actions);
      rows.append(row);
    }
  }
  picker.addEventListener('change',() => {selected=picker.value; paint();});
  if (manager) {
    const details = el('details');
    details.append(el('summary','Cargar material'));
    const form = el('form');
    for (const [name,label,max] of [['course','Curso',60],['title','Material',120],['edition','Edición o editorial (opcional)',80]]) {
      const field = el('label',label);
      const input = el('input');
      input.name=name; input.maxLength=max; input.required=name!=='edition';
      if (name==='title') input.minLength=3;
      if (name==='course') input.placeholder='Ej. 3.º año';
      field.append(input); form.append(field);
    }
    form.append(el('button','Agregar a la lista'));
    form.addEventListener('submit',event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      void act({action:'add',...data},() => {
        selected=data.course.trim();
        form.elements.title.value=form.elements.edition.value='';
      });
    });
    details.append(form); box.append(details);
  }
  courseLabel.hidden=true;
  async function start() {
    try { await refresh(); status.replaceChildren(); }
    catch (err) { status.replaceChildren(err.message+' ',button('Reintentar',start)); }
  }
  void start();
  return box;
};
