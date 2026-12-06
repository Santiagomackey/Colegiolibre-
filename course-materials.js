window.courseMaterialList = function (api,manager) {
  function el(tag,text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  const box = el('section');
  box.id = 'materiales';
  box.className = 'school-block course-materials';
  const title = el('h2','Listas oficiales por curso');
  const status = el('p','Cargando lista…');
  status.setAttribute('role','status');
  const picker = el('select');
  const courseLabel = el('label','Curso ');
  courseLabel.append(picker);
  const rows = el('div');
  const progress = el('p');
  box.append(title,courseLabel,progress,rows,status);
  const bulk=button('Buscar los que me faltan', async () => {
    const course=selected;
    if (busy) return;
    busy=true;
    bulk.disabled=picker.disabled=true;
    try {
      let added=0;
      if (canWatch) ({added}=await request({action:'search-missing',course}));
      expandedCourse=course;
      await refresh();
      status.textContent=added ? 'Avisos activados: '+added+'. Podés verlos en Mis pedidos.' :
        'Revisá los materiales pendientes y sus publicaciones disponibles.';
    } catch(err) { status.textContent=err.message || 'No pudimos buscar los materiales.'; }
    finally { busy=false;bulk.disabled=picker.disabled=false; }
  });
  const bulkHint=el('small');
  box.insertBefore(bulk,rows);
  box.insertBefore(bulkHint,rows);
  bulk.hidden=bulkHint.hidden=true;
  let publishingSchool = null, canWatch=false, expandedCourse='';
  let items = [], selected = '', busy = false;
  const request = body => api(body,false,{materials:'1'});
  async function refresh() {
    const result = await request();
    items = result.items;
    canWatch=result.canWatch;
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
    bulk.hidden=bulkHint.hidden=!visible.some(item=>!item.owned);
    bulkHint.textContent=canWatch ? 'Vas a ver los usados disponibles y activar avisos para los materiales sin coincidencias.' : 'Podés ver usados disponibles. Para activar avisos, verificá tu colegio.';
    for (const item of visible) {
      const row = el('article');
      row.append(el('h3',item.title));
      if (item.edition) row.append(el('p',item.edition));
      if (item.guidance) row.append(el('p','Aclaración del colegio: '+item.guidance));
      if (!item.owned && !item.products.length) row.append(el('small','Sin usados disponibles por ahora'));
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
        details.open=selected===expandedCourse && !item.owned;
        details.append(el('summary','Ver usados ('+item.products.length+')'));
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
      } else if (canWatch && !item.owned && !item.products.length) {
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
    box.append(window.courseListEditor(async body=>{
      const result=await request(body);
      selected=result.course;
      await refresh();
      status.textContent='Lista oficial publicada para '+selected+'.';
    }));
  }
  courseLabel.hidden=true;
  async function start() {
    try { await refresh(); status.replaceChildren(); }
    catch (err) { status.replaceChildren(err.message+' ',button('Reintentar',start)); }
  }
  void start();
  return box;
};
