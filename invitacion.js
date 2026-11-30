(async () => {
  const byId = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const code = params.get('code') || '';
  const invite = new URL('/portal-colegio',location.origin);
  invite.search = new URLSearchParams({code,invitacion:'1'});
  const status = byId('status');
  const go = byId('go');
  const request = byId('request');
  const refresh = byId('refresh');
  async function api(mode,token,method='GET') {
    const query = new URLSearchParams({code,[mode]:'1'});
    const response = await fetch('/api/school-portal?' + query,{method,cache:'no-store',headers:token ? {Authorization:'Bearer '+token} : {}});
    const result = await response.json();
    return {ok:response.ok,status:response.status,...result};
  }
  function action(text,href) { go.textContent=text; go.href=href; go.hidden=false; }
  async function check(submit=false) {
    go.hidden=request.hidden=refresh.hidden=true;
    status.textContent='Consultando acceso…';
    try {
      const {data} = await window.colegioLibreSupabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        status.textContent='Iniciá sesión o creá tu cuenta para consultar tu acceso.';
        action('Continuar con mi cuenta','/login?next='+encodeURIComponent(invite.pathname+invite.search));
        return;
      }
      const summary=await api('summary',token);
      if (summary.ok) {
        status.textContent='Tu cuenta tiene acceso al portal.';
        action('Entrar al portal',summary.path);
        return;
      }
      if(summary.status!==403) throw Error(summary.error || 'No pudimos consultar tu acceso.');
      const result=await api('access',token,submit?'POST':'GET');
      if (!result.ok) {
        if(result.status!==403) throw Error(result.error);
        status.textContent='Para solicitar acceso, confirmá tu correo y revisá el colegio que figura en tu perfil.';
        action('Revisar mi perfil','/perfil?view=settings');
        refresh.hidden=false;
        return;
      }
      const labels={available:'Podés pedirle acceso al administrador de este colegio.',pending:'Solicitud enviada. Tu colegio está revisando tu acceso.',rejected:'Tu solicitud fue rechazada. Consultá con la administración del colegio.',revoked:'Tu permiso fue retirado. Consultá con la administración del colegio.',approved:'Tu solicitud está aprobada. Actualizá el estado para entrar.'};
      status.textContent=labels[result.status] || 'Consultá con tu colegio para continuar.';
      request.hidden=result.status!=='available';
      refresh.hidden=result.status==='available';
    } catch(error) { status.textContent=error.message || 'No pudimos consultar tu acceso.'; refresh.hidden=false; }
  }
  request.onclick=()=>check(true);
  refresh.onclick=()=>check();
  try {
    const info=await api('invitation');
    if(!info.ok) throw Error(info.error);
    byId('title').textContent='Entrar al portal de '+info.name;
    if(info.logo && /^https:\/\//i.test(info.logo)) {
      const crest=byId('crest'); crest.onerror=()=>{crest.hidden=true}; crest.src=info.logo; crest.hidden=false;
    }
    if(params.get('compartir')==='1') {
      byId('sharing').hidden=false;
      byId('address').textContent=invite.href;
      byId('whatsapp').href='https://wa.me/?text='+encodeURIComponent('Te invitamos al portal de '+info.name+' en ColeGo. '+invite.href);
      byId('copy').onclick=async()=>{try {await navigator.clipboard.writeText(invite.href);byId('share-feedback').textContent='Enlace copiado.';} catch {byId('share-feedback').textContent='Podés copiar la dirección que figura debajo del QR.';}};
      byId('print').onclick=()=>window.print();
      const qr=new window.InviteQRCode(-1,0); qr.addData(invite.href); qr.make();
      const canvas=byId('qr'), size=qr.getModuleCount(), scale=8;
      canvas.width=canvas.height=(size+8)*scale;
      const ctx=canvas.getContext('2d'); ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';
      for(let y=0;y<size;y++) for(let x=0;x<size;x++) if(qr.isDark(y,x)) ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
    }
    await check();
  } catch(error) { status.textContent=error.message || 'No pudimos abrir la invitación.'; }
})();