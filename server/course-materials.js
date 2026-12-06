import { rest, schoolCodes, select, send, UUID } from './school-portal.js';

export async function courseMaterials(req,res,cfg,school,user,manager,verified) {
  const codes = [...new Set(schoolCodes(school).flatMap(code => [code,code.toUpperCase(),code.toLowerCase()]))];
  if (req.method === 'GET') {
    if (req.query?.bookLists === '1') {
      const items = await select(cfg,'school_course_materials','id,course,title,edition,guidance,isbn',{school_id:school.id},{order:'course,title,id'});
      return send(res,200,{items});
    }
    const [items,profiles] = await Promise.all([
      rest(cfg,'rpc/official_material_list',{method:'POST',body:{p_school:school.id,p_user:user.id,p_codes:codes}}),
      select(cfg,'profiles','school_code',{id:user.id},{limit:'1'})
    ]);
    const profileCode = profiles[0]?.school_code;
    const publishingSchool = codes.includes(profileCode?.toUpperCase()) ? profileCode : null;
    return send(res,200,{items,publishingSchool,canWatch:Boolean(verified && publishingSchool)});
  }
  const { action,id,course,title,edition='' } = req.body || {};
  if (action === 'publish-list') {
    if (!manager) return send(res,403,{error:'Solo la administración puede publicar listas.'});
    const {year, rows} = req.body;
    if (typeof course !== 'string' || !course.trim() || course.trim().length>48 ||
        !Number.isInteger(year) || year<2000 || year>2100 || !Array.isArray(rows) || !rows.length || rows.length>80)
      return send(res,400,{error:'Revisá el curso, el ciclo lectivo y los materiales (hasta 80).'});
    const label = course.trim()+' · '+year;
    const batch = new Map();
    for (const row of rows) {
      if (!row || !['title','edition','guidance'].every(key => typeof row[key]==='string') ||
          row.title.trim().length<3 || row.title.trim().length>120 || row.edition.trim().length>80 || row.guidance.trim().length>240)
        return send(res,400,{error:'Revisá el título, la edición y la aclaración de cada material.'});
      const entry = {school_id:school.id,course:label,title:row.title.trim(),edition:row.edition.trim(),guidance:row.guidance.trim()};
      if (row.isbn !== undefined) {
        if (typeof row.isbn !== 'string') return send(res,400,{error:'ISBN inválido.'});
        const isbn=row.isbn.replace(/[\s-]/g,'').toUpperCase();
        if (isbn && !/^(?:[0-9]{9}[0-9X]|[0-9]{13})$/.test(isbn)) return send(res,400,{error:'El ISBN debe tener 10 o 13 caracteres.'});
        entry.isbn=isbn;
      }
      batch.set(JSON.stringify([entry.title,entry.edition]),entry);
    }
    await rest(cfg,'school_course_materials?on_conflict=school_id,course,title,edition',{
      method:'POST',prefer:'resolution=merge-duplicates',body:[...batch.values()]
    });
    return send(res,200,{course:label});
  } else if (action === 'search-missing') {
    if (!verified) return send(res,403,{error:'Verificá tu colegio antes de activar avisos.'});
    if (typeof course!=='string' || !course.trim() || course.length>60) return send(res,400,{error:'Elegí un curso.'});
    const added = await rest(cfg,'rpc/watch_missing_course_materials',{method:'POST',body:{p_course:course,p_school:school.id,p_user:user.id,p_codes:codes}});
    return added<0 ? send(res,409,{error:'Revisá el colegio de tu perfil.'}) : send(res,200,{added});
  } else if (action === 'add') {
    if (!manager) return send(res,403,{error:'Solo la administración puede cargar materiales.'});
    if (![course,title,edition].every(v => typeof v === 'string') || !course.trim() || course.trim().length>60 ||
      title.trim().length<3 || title.trim().length>120 || edition.trim().length>80) return send(res,400,{error:'Revisá el curso, el título y la edición.'});
    await rest(cfg,'school_course_materials?on_conflict=school_id,course,title,edition',{method:'POST',prefer:'resolution=ignore-duplicates',
      body:{school_id:school.id,course:course.trim(),title:title.trim(),edition:edition.trim()}});
  } else {
    if (!UUID.test(id || '')) return send(res,400,{error:'Material inválido.'});
    const [item] = await select(cfg,'school_course_materials','id',{id,school_id:school.id});
    if (!item) return send(res,404,{error:'Este material ya no está en la lista.'});
    if (action === 'remove' && manager) {
      await rest(cfg,'school_course_materials?id=eq.'+id+'&school_id=eq.'+school.id,{method:'DELETE'});
    } else if (action === 'own') {
      await rest(cfg,'school_material_owned?on_conflict=material_id,user_id',{method:'POST',prefer:'resolution=ignore-duplicates',body:{material_id:id,user_id:user.id}});
    } else if (action === 'unown') {
      await rest(cfg,'school_material_owned?material_id=eq.'+id+'&user_id=eq.'+user.id,{method:'DELETE'});
    } else if (action === 'watch' && verified) {
      const saved = await rest(cfg,'rpc/watch_course_material',{method:'POST',body:{p_school:school.id,p_material:id,p_user:user.id,p_codes:codes}});
      if (!saved) return send(res,409,{error:'Revisá el colegio de tu perfil y volvé a intentar.'});
    } else return send(res,403,{error:action==='watch'?'Verificá tu pertenencia al colegio para activar el pedido.':'No tenés permiso para esa acción.'});
  }
  return send(res,200,{ok:true});
}
