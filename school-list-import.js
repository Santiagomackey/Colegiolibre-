(() => {
  const form = document.getElementById('wanted-form');
  const input = document.getElementById('school-list-file');
  const panel = document.getElementById('school-list-review');
  const rows = document.getElementById('school-list-rows');
  const message = document.getElementById('school-list-status');
  const submit = form.querySelector('button[type=submit]');
  const title = form.elements.title;
  let active = false;
  let reading = false;

  function selected() {
    return [...rows.children].filter(row => row.querySelector('[type=checkbox]').checked).map(row => ({
      title: row.querySelector('[type=text]').value.trim(),
      quantity: Number(row.querySelector('[type=number]').value)
    }));
  }
  window.schoolListImport = { selected: () => active ? selected() : null, busy: () => reading };
  function reset() {
    active = false;
    panel.hidden = true;
    rows.replaceChildren();
    input.value = '';
    title.disabled = false;
    title.closest('label').hidden = false;
    submit.querySelector('span').textContent = 'Crear pedido';
    message.textContent = '';
  }
  form.addEventListener('reset', reset);
  document.getElementById('school-list-cancel').onclick = () => {
    reset();
    title.dispatchEvent(new Event('input',{bubbles:true}));
    title.focus();
  };

  function addRow(name, quantity) {
    const row = document.createElement('div');
    row.className = 'supply-row';
    row.innerHTML = '<input type="checkbox" checked aria-label="Incluir material"><input type="text" required minlength="3" maxlength="120" aria-label="Material y edición"><input type="number" required min="1" max="999" aria-label="Cantidad"><a target="_blank" rel="noopener">Ver usados</a>';
    const [check,material,count] = row.querySelectorAll('input');
    material.value = name;
    count.value = quantity;
    const link = row.querySelector('a');
    function sync() {
      material.disabled = count.disabled = !check.checked;
      check.setAttribute('aria-label','Incluir '+material.value);
      link.href = '/explorar?q='+encodeURIComponent(material.value.trim());
    }
    row.addEventListener('input',sync);
    sync();
    rows.append(row);
  }
  document.getElementById('school-list-add').onclick = () => {
    addRow('',1);
    rows.lastElementChild.querySelector('[type=text]').focus();
  };
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file || reading) return;
    if (file.size > 15*1024*1024) { message.textContent='Elegí un archivo de hasta 15 MB.';input.value='';return; }
    reading=true;input.disabled=true;submit.disabled=true;
    message.textContent='Leyendo tu lista…';
    try {
      const text = await window.readSchoolList(file, text => { message.textContent=text; });
      const items = text.split(/\r?\n/).map(line=>line.trim().replace(/^(?:[•●▪*✓–—-]|\d{1,2}[.)])\s*/,''))
        .filter(line=>line.length>=3 && !/^(?:lista de (?:útiles|materiales)|materiales necesarios|página \d+)\s*:?$/i.test(line));
      if (!items.length) throw Error('No encontramos texto. Probá con otra foto o ingresá los materiales a mano.');
      rows.replaceChildren();
      for (const line of items) {
        const match = line.match(/^(\d{1,3})\s*(?:[x×]\s*|\s+)(\D.+)$/i);
        addRow(match ? match[2] : line, match ? Number(match[1]) : 1);
      }
      active=true;panel.hidden=false;
      title.dispatchEvent(new Event('input',{bubbles:true}));
      title.disabled=true;title.closest('label').hidden=true;
      form.dispatchEvent(new Event('change',{bubbles:true}));
      submit.querySelector('span').textContent='Avisarme por los materiales elegidos';
      message.textContent='Revisá los nombres, las ediciones y las cantidades. Desmarcá lo que ya tenés.';
    } catch(error) {
      message.textContent=error.message?.startsWith('Elegí') || error.message?.startsWith('No ') ? error.message : 'No pudimos leer el archivo. Probá con un PDF, JPG o PNG, o escribí tu pedido.';
    } finally { reading=false;input.disabled=false;submit.disabled=false;input.value=''; }
  });
})();