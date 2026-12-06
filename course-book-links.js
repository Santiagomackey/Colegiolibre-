window.courseBookLinks = function(school, saved) {
  const box=document.getElementById('course-book-links');
  const content=box.querySelector('div');
  const title=document.getElementById('titulo');
  const category=document.getElementById('categoria');
  const isbn=document.getElementById('book-isbn');
  const edition=document.getElementById('book-edition');
  const checked=new Set(saved || []);
  let items, loading=false, touched=false;
  const normalizedTitle=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const normalizedIsbn=()=>isbn.value.replace(/[\s-]/g,'').toUpperCase();
  const matches=item=>{
    const query=normalizedTitle(title.value);
    const sought=normalizedTitle(item.title);
    return (item.isbn && item.isbn===normalizedIsbn()) || (sought && (' '+query+' ').includes(' '+sought+' '));
  };
  async function load() {
    if (loading || !school) return;
    loading=true;
    try {
      const {data}=await window.colegioLibreSupabase.auth.getSession();
      if (!data.session) return;
      const query=new URLSearchParams({code:school,materials:'1',bookLists:'1'});
      const response=await fetch('/api/school-portal?'+query,{headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store'});
      if ([403,404].includes(response.status)) {items=[];return;}
      if (!response.ok) throw Error();
      items=(await response.json()).items;
      paint();
    } catch {
      if (category.value==='Libros') {
        const retry=document.createElement('button');
        retry.type='button';retry.textContent='Reintentar';retry.onclick=load;
        content.replaceChildren('No pudimos consultar las listas. ',retry);box.hidden=false;
      }
    } finally {loading=false;}
  }
  function paint() {
    box.hidden=true;
    if (category.value!=='Libros') return;
    if (!items) {void load();return;}
    const found=items.filter(matches);
    content.replaceChildren();
    box.hidden=!found.length;
    for (const item of found) {
      const exact=Boolean(item.isbn && item.isbn===normalizedIsbn());
      const heading=document.createElement('p');
      heading.textContent=exact ? 'Este libro lo pide '+item.course+' · Mismo ISBN' : item.course+' · Revisá la edición';
      const note=document.createElement('p');
      note.textContent=[item.title,item.edition,item.isbn && 'ISBN '+item.isbn,item.guidance].filter(Boolean).join(' · ');
      content.append(heading,note);
      if (!exact) {
        const label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';check.checked=checked.has(item.id);
        check.onchange=()=>{touched=true;if(check.checked) checked.add(item.id);else checked.delete(item.id);};
        label.append(check,'Mi ejemplar cumple lo pedido. Vincular a este curso.');content.append(label);
      }
    }
  }
  for (const field of [title,category,isbn,edition]) field.addEventListener(field===category?'change':'input',()=>{checked.clear();touched=true;paint();});
  paint();
  return {fields() {
    if (!items) return touched ? {confirmed_course_materials:[]} : {};
    if (!touched && saved===null) return {};
    return {confirmed_course_materials:category.value==='Libros' ? items.filter(i=>checked.has(i.id)&&matches(i)).map(i=>i.id) : []};
  }};
};
