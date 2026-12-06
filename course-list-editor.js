window.courseListEditor = function(publish) {
  const editor = document.createElement('details');
  editor.innerHTML = `<summary>Publicar lista oficial</summary><form class="official-list-form">
    <label>Curso y división<input name="course" required maxlength="48" placeholder="Ej. 3.º B"></label>
    <label>Ciclo lectivo<input name="year" type="number" required min="2000" max="2100"></label>
    <label>Importar lista del colegio<input type="file" accept="image/*,application/pdf,.pdf"><small>Foto o PDF de hasta 15 MB. También podés cargar los materiales a mano.</small></label>
    <div class="official-list-rows"></div>
    <button type="button" class="button secondary" data-add>Agregar material</button>
    <p role="status"></p><button class="button" type="submit">Publicar lista</button></form>`;
  const form = editor.querySelector('form');
  const rows = form.querySelector('.official-list-rows');
  const file = form.querySelector('[type=file]');
  const submit = form.querySelector('[type=submit]');
  const add = form.querySelector('[data-add]');
  const status = form.querySelector('[role=status]');
  const now = new Date();
  form.elements.year.value = now.getFullYear() + (now.getMonth()===11 ? 1 : 0);
  function addRow(title='') {
    const row = document.createElement('fieldset');
    row.innerHTML = `<legend>Material</legend><label>Nombre<input name="title" required minlength="3" maxlength="120"></label>
      <label>Edición o editorial (opcional)<input name="edition" maxlength="80"></label>
      <label>ISBN del libro (opcional)<input name="isbn" maxlength="32" placeholder="10 o 13 caracteres"></label>
      <label>Aclaración del colegio (opcional)<input name="guidance" maxlength="240" placeholder="Ej. Se acepta la edición 2025 o 2026"></label>
      <button type="button">Quitar</button>`;
    row.elements.title.value=title;
    row.querySelector('button').onclick=()=>row.remove();
    rows.append(row);
  }
  addRow();
  add.onclick=()=>addRow();
  file.onchange=async () => {
    const input=file.files[0];
    if (!input) return;
    submit.disabled=file.disabled=add.disabled=true;
    try {
      if (input.size>15*1024*1024) throw Error('Elegí un archivo de hasta 15 MB.');
      status.textContent='Leyendo la lista…';
      const text=await window.readSchoolList(input, message=>{status.textContent=message;});
      const lines=text.split(/\r?\n/).map(s=>s.trim().replace(/^[•●▪*–—-]\s*/, '')).filter(s=>s.length>=3);
      if (!lines.length) throw Error('No se encontró texto. Podés cargar los materiales a mano.');
      const existing=[...rows.children].filter(row=>[...row.querySelectorAll('input')].some(field=>field.value.trim()));
      if (existing.length+lines.length>80) throw Error('La lista supera los 80 materiales. Elegí un archivo más corto.');
      rows.replaceChildren(...existing);
      lines.forEach(addRow);
      status.textContent='Revisá los nombres, quitá los encabezados y agregá las aclaraciones antes de publicar.';
    } catch(err) {status.textContent=err.message || 'No se pudo leer el archivo.';}
    finally {submit.disabled=file.disabled=add.disabled=false;file.value='';}
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if (submit.disabled) return;
    const entries=[...rows.children].map(row=>Object.fromEntries([...row.querySelectorAll('input')].map(input=>[input.name,input.value.trim()])));
    if (!entries.length || entries.length>80) { status.textContent='Incluí entre 1 y 80 materiales.'; return; }
    submit.disabled=file.disabled=add.disabled=true;
    status.textContent='Publicando…';
    try {
      await publish({action:'publish-list',course:form.elements.course.value,year:Number(form.elements.year.value),rows:entries});
      rows.replaceChildren();addRow();editor.open=false;status.textContent='';
    } catch(err) {status.textContent=err.message || 'No pudimos publicar la lista.';}
    finally {submit.disabled=file.disabled=add.disabled=false;}
  };
  return editor;
};
