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
      isbn: row.querySelector('[data-isbn]').value.trim().replace(/[\s-]/g,'').toUpperCase(),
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

  function addRow(name, quantity, isbn = '') {
    const row = document.createElement('div');
    row.className = 'supply-row';
    row.innerHTML = '<input type="checkbox" checked aria-label="Incluir material"><input type="text" required minlength="3" maxlength="120" aria-label="Material y edición"><input type="number" required min="1" max="999" aria-label="Cantidad"><a target="_blank" rel="noopener">Ver usados</a>';
    const [check,material,count] = row.querySelectorAll('input');
    material.value = name;
    count.value = quantity;
    const isbnField = document.createElement('input');
    isbnField.type = 'text';
    isbnField.dataset.isbn = '';
    isbnField.maxLength = 32;
    isbnField.placeholder = 'ISBN (opcional)';
    isbnField.setAttribute('aria-label','ISBN del libro');
    isbnField.value = isbn;
    const link = row.querySelector('a');
    row.insertBefore(isbnField,link);
    check.addEventListener('change', () => {
      if (check.checked) return;
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      message.textContent = rows.children.length ? 'Libros elegidos: ' + rows.children.length + '.' : 'La lista está vacía. Podés agregar un libro a mano.';
      (next?.querySelector('[type=checkbox]') || document.getElementById('school-list-add')).focus();
      form.dispatchEvent(new Event('input',{bubbles:true}));
    });
    function sync() {
      material.disabled = count.disabled = !check.checked;
      check.setAttribute('aria-label','Incluir '+material.value);
      link.href = '/explorar?q='+encodeURIComponent(isbnField.value.trim() || material.value.trim());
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
    reset();
    reading=true;input.disabled=true;submit.disabled=true;
    message.textContent='Leyendo tu lista…';
    try {
      const books = await window.readSchoolList(file, text => { message.textContent=text; }, true);
      rows.replaceChildren();
      const seen = new Set();
      for (const book of books) {
        const name = typeof book === 'string' ? book : book.title;
        const isbn = book.isbn || '';
        const key = JSON.stringify([name,isbn]);
        if (seen.has(key)) continue;
        seen.add(key);
        addRow(name,1,isbn);
      }
      active=true;panel.hidden=false;
      title.dispatchEvent(new Event('input',{bubbles:true}));
      title.disabled=true;title.closest('label').hidden=true;
      form.dispatchEvent(new Event('change',{bubbles:true}));
      submit.querySelector('span').textContent='Avisarme por los materiales elegidos';
      message.textContent=books.length ? 'Libros detectados: '+rows.children.length+'. Revisá los títulos y desmarcá los que ya tenés.' : 'No encontramos libros en esta lista. Podés agregar un título a mano.';
    } catch(error) {
      message.textContent=/^(Elegí|No |Iniciá|Llegaste)/.test(error.message || '') ? error.message : 'No pudimos leer el archivo. Probá de nuevo o escribí tu pedido.';
    } finally { reading=false;input.disabled=false;submit.disabled=false;input.value=''; }
  });
})();
