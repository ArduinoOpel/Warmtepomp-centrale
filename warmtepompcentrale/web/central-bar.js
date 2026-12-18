// Shared controls for the three Centrales. No extra credentials or exposed ports.
const options=[
 ['verkeer','Verkeer A17','Verkeer','M7 2h3L8 9h3v3H7L4 22H0L7 2zm7 0h3l7 20h-4l-3-10h-4V9h3l-2-7z','#ffcf76'],
 ['muziek','Muziek','Muziek','M9 3v13.5A3.5 3.5 0 1 1 7 13.3V5l14-3v12.5a3.5 3.5 0 1 1-2-3.2V4z','#8edfff'],
 ['verlichting','Verlichting','Woonkamer','M12 2a7 7 0 0 0-5 12c.5.5 1 1.5 1 2.5V18h8v-1.5c0-1 .5-2 1-2.5a7 7 0 0 0-5-12zm0 2a5 5 0 0 1 3.6 8.5c-.9.9-1.6 2.3-1.6 3.5h-4c0-1.2-.7-2.6-1.6-3.5A5 5 0 0 1 12 4zM9 19h6v2H9zm1 3h4v1h-4z','#ffcf76'],
 ['woningcentrale','Woning','Woningcentrale','M12 2 1 11h3v10h6v-6h4v6h6V11h3L12 2z','#8edfff'],
 ['warmtepompcentrale','Warmtepomp','Warmtepompcentrale','M2 4H22V19H2ZM4 6V17H20V6ZM10 7a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9ZM10 8.5a3 3 0 1 1 0 6a3 3 0 0 1 0-6ZM16 8H19V9.5H16ZM16 12H19V13.5H16ZM4 19H6V22H4ZM18 19H20V22H18Z','#8edfff'],
 ['energiecentrale','Elektra','Energiecentrale','M13 1 3 14h8l-1 9L21 10h-8z','#ffd090']
];
function hass(){try{return window.top.document.querySelector('home-assistant')?.hass}catch{return null}}
function findPanel(slug){
 const panels=hass()?.panels||{};
 const entries=Object.entries(panels).filter(([key,p])=>[key,p?.url_path,p?.config?.addon].some(v=>typeof v==='string'&&(v===slug||v.endsWith('_'+slug))));
 return entries.length===1?entries[0]:null;
}
function route(slug,explicit){
 if(typeof explicit==='string'&&/^\/[a-zA-Z0-9_./-]+$/.test(explicit)&&!explicit.includes('//')&&!explicit.includes('..'))return explicit;
 const match=findPanel(slug);if(!match)return null;
 const [key,p]=match,path=p.url_path||key;return /^[a-zA-Z0-9_-]+$/.test(path)?'/'+path:null;
}
// Use HA's internal router rather than reload the entire frontend.
export function navigateCentralPath(path){
 try{
  const w=window.top,url=new URL(path,w.location.origin);
  if(url.origin!==w.location.origin||!url.pathname.startsWith('/'))return false;
  const target=url.pathname+url.search+url.hash;
  const from=w.location.pathname+w.location.search+w.location.hash;
  if(target===from)return true;
  if(w.document.querySelector('home-assistant')?.hass){
    w.history.pushState({from},'',target);
    w.dispatchEvent(new w.CustomEvent('location-changed',{detail:{replace:false},bubbles:true,composed:true}));
  }else w.location.assign(target);
  return true;
 }catch{return false}
}
let ingressPromise=null;
export function warmtepompIngress(){
 if(ingressPromise)return ingressPromise;
 ingressPromise=(async()=>{
  const ha=hass(),match=findPanel('warmtepompcentrale');
  if(!ha||!match)throw Error('Warmtepompcentrale moet zichtbaar zijn in de HA-zijbalk.');
  const [key,p]=match,slug=p.config?.addon||key;
  if(!/^[a-zA-Z0-9_-]+$/.test(slug))throw Error('Ongeldig app-paneel.');
  let info;
  try{info=await ha.callWS({type:'supervisor/ingress/info',slug})}
  catch{info=await ha.callWS({type:'supervisor/api',endpoint:'/addons/'+slug+'/info',method:'get'})}
  const value=info?.ingress_url||info?.data?.ingress_url;
  if(typeof value!=='string')throw Error('Warmtepompcentrale is niet beschikbaar.');
  const url=new URL(value,window.location.origin);
  if(url.origin!==window.location.origin||!/^\/api\/hassio_ingress\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname))throw Error('Ongeldige lokale Ingress-URL.');
  url.pathname=url.pathname.replace(/\/?$/,'/');url.search='';url.hash='';
  return url.href;
 })().catch(e=>{ingressPromise=null;throw e});
 return ingressPromise;
}
export async function embedBoiler(host){
 const frame=document.createElement('iframe');frame.title='Boiler en geschatte douchetijd';frame.className='central-boiler-frame';frame.hidden=true;
 const status=document.createElement('p');status.className='central-embed-status';status.textContent='Boiler laden…';host.append(status,frame);
 let timer;
 const cleanup=()=>{clearTimeout(timer);window.removeEventListener('message',onMessage)};
 const onMessage=e=>{if(e.origin===location.origin&&e.source===frame.contentWindow&&e.data?.type==='central-popup-ready'&&e.data?.key==='boiler'){cleanup();status.hidden=true;frame.hidden=false}};
 window.addEventListener('message',onMessage);
 timer=setTimeout(()=>{cleanup();if(host.isConnected){frame.hidden=true;status.textContent='Boilerweergave niet beschikbaar. Controleer of Warmtepompcentrale actief en bijgewerkt is.'}},12000);
 try{const base=await warmtepompIngress();if(!host.isConnected){cleanup();return}const url=new URL(base);url.searchParams.set('central_popup','boiler');frame.src=url.href}
 catch(e){cleanup();status.textContent=e.message}
}
let activePopup=null;
export function openSharedPopup(key){
 if(!['verkeer','muziek','verlichting'].includes(key)||activePopup)return;
 const dialog=document.createElement('dialog');dialog.className='central-popup';dialog.setAttribute('aria-label',options.find(x=>x[0]===key)[1]);
 const panel=document.createElement('div');panel.className='central-popup-panel';
 const status=document.createElement('p');status.className='central-embed-status';status.textContent='Bedieningsvenster laden…';
 const close=document.createElement('button');close.className='central-popup-close';close.type='button';close.textContent='×';close.setAttribute('aria-label','Sluiten');close.onclick=()=>dialog.close();
 const frame=document.createElement('iframe');frame.title=options.find(x=>x[0]===key)[1];frame.hidden=true;
 panel.append(status,close,frame);dialog.append(panel);document.body.append(dialog);activePopup=dialog;
 let timer;
 const onMessage=e=>{
  if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.key!==key)return;
  if(e.data.type==='central-popup-ready'){clearTimeout(timer);status.hidden=true;close.hidden=true;frame.hidden=false}
  if(e.data.type==='central-popup-close'&&dialog.open)dialog.close();
 };
 window.addEventListener('message',onMessage);
 dialog.addEventListener('close',()=>{clearTimeout(timer);window.removeEventListener('message',onMessage);dialog.remove();activePopup=null},{once:true});
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 dialog.showModal();
 timer=setTimeout(()=>{if(dialog.open){status.hidden=false;close.hidden=false;frame.hidden=true;status.textContent='Bedieningsvenster niet beschikbaar. Controleer Warmtepompcentrale.'}},12000);
 warmtepompIngress().then(base=>{if(!dialog.open)return;const url=new URL(base);url.searchParams.set('central_popup',key);frame.src=url.href}).catch(e=>{clearTimeout(timer);status.textContent=e.message});
}
export function mountQuickbar(host,{current,getLink=()=>null,onNavigate=()=>{},onAction=openSharedPopup,onError=msg=>console.warn(msg),localStates=false}={}){
 if(!host)return {update(){}};
 host.className='central-quickbar';host.setAttribute('aria-label','Centrales en bediening');
 const labels={};
 for(const [key,name,detail,path,color] of options){
  const button=document.createElement('button');button.type='button';button.className='central-quick-btn';
  button.innerHTML='<span class="central-icon" style="color:'+color+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="'+path+'"/></svg></span><span class="central-words"><span class="central-name">'+name+'</span><span class="central-label">'+detail+'</span></span>';
  labels[key]=button.querySelector('.central-label');
  button.onclick=()=>{
   if(['verkeer','muziek','verlichting'].includes(key)){onAction(key);return}
   if(key===current){onNavigate(key);return}
   const target=route(key,getLink(key));if(!target){onError('Zet '+name+' zichtbaar in de HA-zijbalk.');return}
   if(!navigateCentralPath(target))onError('Kan '+name+' niet openen.')
  };
  host.append(button);
 }
 const state=(states,id)=>states?.[id]?.state;
 const update=states=>{
  const delay=state(states,'sensor.wp_role_traffic_verkeersvertraging'),music=state(states,'media_player.wp_role_sonos'),light=state(states,'light.wp_role_room_light');
  const valid=v=>v!=null&&!['unknown','unavailable',''].includes(v);
  const a=Number(delay);
  const delayText=valid(delay)&&Number.isFinite(a)?(a<1?'Geen file':'+'+Math.round(a)+' min'):'Verkeer';
  const playerName=states?.['media_player.wp_role_sonos']?.attributes?.source;
  const musicText=music==='playing'?(playerName?playerName+' · Speelt':'Speelt'):music==='paused'?'Gepauzeerd':valid(music)?'Stand-by':'Muziek';
  for(const [key,value] of [['verkeer',delayText],['muziek',musicText],['verlichting',light==='on'?'Aan':light==='off'?'Uit':'Woonkamer']])if(labels[key].textContent!==value)labels[key].textContent=value;
 };
 if(!localStates){
  let pending=false;const refresh=async()=>{if(document.hidden||pending)return;pending=true;try{const base=await warmtepompIngress();const r=await fetch(new URL('api/states',base),{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();update(d.online?d.states:{})}catch{update({})}finally{pending=false}};
  refresh();setInterval(refresh,10000);
 }
 return {update};
}
