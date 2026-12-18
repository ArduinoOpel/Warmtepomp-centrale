import {mountQuickbar} from './central-bar.js?v=2';
import {buildThermostat,roomTitle} from './thermostat.js?v=1.1.0';
import {patchMarkup,suspendAnimations} from './patch.js?v=1.1.0';
import * as draw from './drawing.js?v=1.1.0';
const $=id=>document.getElementById(id);
const popupKey=new URLSearchParams(location.search).get('central_popup');
const embeddedPopup=window.parent!==window&&['verkeer','muziek','verlichting','boiler'].includes(popupKey);
if(embeddedPopup)document.documentElement.classList.add(popupKey==='boiler'?'central-boiler-mode':'central-popup-mode');
function notifyPopup(type){if(embeddedPopup)window.parent.postMessage({type,key:popupKey},location.origin)}
let energyLink=null,woningLink=null;

const PLAYER='media_player.wp_role_sonos', LIGHT='light.wp_role_room_light', TRAFFIC='sensor.wp_role_traffic_verkeersvertraging';
const states={};
let entityMap={};
const actualEntity=id=>Object.prototype.hasOwnProperty.call(entityMap,id)?entityMap[id]:id;
function mappedConfig(value){
  if(Array.isArray(value))return value.map(mappedConfig);
  if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,mappedConfig(v)]));
  return typeof value==="string"&&Object.prototype.hasOwnProperty.call(entityMap,value)?entityMap[value]:value;
}
const trafficPopup={title:'Verkeer Dinteloord - Moerdijk',size:'wide',content:{type:'custom:tomtom-card',layout:'portrait',title:'Dinteloord - Moerdijk',show_area_picker:false,show_map:true,show_list:true,map_traffic:true,map_always:true,map_aspect_ratio:'16:9'}};
let connected=false, loaded=false, polling=false, popupConfig={}, modalGeneration=0, toastTimer, activePointers=new Set(), resumeAt=0, parentOverlay=null, modalRefresh=null;
const installationDrawing=$('installation-drawing');
// Separate network, clock and expensive SVG work. Touch displays get a longer
// graphics interval, with automatic backoff on slower browsers.
const touchDisplay=(navigator.maxTouchPoints||0)>0||Boolean(window.matchMedia?.('(any-pointer: coarse)')?.matches);
const androidDisplay=/Android/i.test(navigator.userAgent||'');
const reducedMotion=Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
const automaticLight=androidDisplay||touchDisplay||reducedMotion;
const requestedMode=new URLSearchParams(location.search).get('weergave');
const POLL_MS=3000;
let lightMode=automaticLight,staticMode=false,renderInterval=lightMode?10000:5000,lastRendered=0,renderTimer=0,idleRender=null,resumeTimer=0;
let stateSignature='',lastRenderedSignature='',clockNode=null;
const clockFormat=new Intl.DateTimeFormat('nl-NL',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function applyDisplayMode(value){
  const mode=['licht','statisch','volledig'].includes(requestedMode)?requestedMode:['auto','licht','statisch','volledig'].includes(value)?value:'auto';
  const next=mode==='licht'||mode==='statisch'||(mode==='auto'&&automaticLight), nextStatic=mode==='statisch';
  if(lightMode!==next||staticMode!==nextStatic){lightMode=next;staticMode=nextStatic;renderInterval=lightMode?10000:5000;lastRendered=0;lastRenderedSignature='';cancelRender();}
  installationDrawing.__wpLightMode=lightMode;installationDrawing.__wpStatic=staticMode;
  document.documentElement.classList.toggle('low-power-display',lightMode);
}
applyDisplayMode('auto');
const fmt=v=>v==null?'—':String(v);
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,options={}){
  const res=await fetch('./api/'+path,{cache:'no-store',...options});
  let data;try{data=await res.json()}catch{throw Error('Geen geldig antwoord van Home Assistant')}
  if(!res.ok)throw Error(data.error||'Home Assistant niet bereikbaar');
  return data;
}
const hass={
  callWS:async req=>{
    if(req.type==='call_service'&&req.domain==='weather'&&req.service==='get_forecasts'){
      return {response:await api('forecast?entity='+encodeURIComponent(req.target.entity_id)+'&type='+encodeURIComponent(req.service_data.type))};
    }
    throw Error('Niet-ondersteunde aanvraag');
  }
};
function toast(text){
  const target=$('modal').open?$('modal-feedback'):$('toast');
  target.textContent=text;target.hidden=false;clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{target.hidden=true},4200)
}
async function service(domain,action,entity,data={}){
  if(!connected){toast('Geen verbinding met Home Assistant');return false}
  try{await api('service',{method:'POST',headers:{'Content-Type':'application/json','X-WP-Request':'1'},body:JSON.stringify({domain,service:action,entity,data})});toast('Bediening verstuurd');await poll();return true}
  catch(e){toast(e.message);return false}
}
const sharedBar=embeddedPopup?null:mountQuickbar($('quickbar'),{current:'warmtepompcentrale',localStates:true,getLink:key=>key==='woningcentrale'?woningLink:key==='energiecentrale'?energyLink:null,onAction:key=>openQuick(key),onError:toast});
const mobileThermostats=[];
if(!embeddedPopup){for(const [key,label] of [['woonkamer','Woonkamer'],['badkamer','Badkamer'],['toilet','Toilet'],['zolder','Zolder'],['slaapkamer_1','Slaapkamer 1'],['slaapkamer_2','Slaapkamer 2'],['slaapkamer_3','Slaapkamer 3']]){
 const id='climate.wp_role_room_'+key, button=document.createElement('button'), title=document.createElement('span'), value=document.createElement('strong');
 button.type='button';title.textContent=label;value.textContent='— °C';button.append(title,value);button.onclick=()=>openThermostat(id);$('mobile-thermostats').append(button);mobileThermostats.push({id,value});
}}
function refreshQuick(){sharedBar?.update(connected?states:{});for(const {id,value} of mobileThermostats){const n=states[id]?.attributes?.current_temperature;const next=connected&&typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('nl-NL',{minimumFractionDigits:1,maximumFractionDigits:1})+' °C':'— °C';if(value.textContent!==next)value.textContent=next;}}
// No automatic dimming: the dashboard always uses its full original colours.
installationDrawing.requestUpdate=()=>render(true);
installationDrawing.addEventListener('hass-more-info',e=>openEntity(e.detail.entityId));
function interactionBusy(){
  return activePointers.size>0||Date.now()<resumeAt||$('modal').open||!!parentOverlay;
}
function syncAnimationState(){
  if(staticMode)return; // No active animation nodes to pause in static mode.
  const paused=document.hidden||interactionBusy();
  if(installationDrawing.classList.contains('animations-suspended')!==paused)suspendAnimations(installationDrawing,paused);
}
function cancelRender(){
  clearTimeout(renderTimer);renderTimer=0;
  if(idleRender!==null){
    if(window.cancelIdleCallback)window.cancelIdleCallback(idleRender);
    else clearTimeout(idleRender);
    idleRender=null;
  }
}
function scheduleRender(){
  if(embeddedPopup||!loaded||document.hidden||interactionBusy()||renderTimer||idleRender!==null)return;
  // When nothing visible has changed, redraw at most once a minute for
  // weather, elapsed durations and trends. The independent clock still runs.
  const period=lightMode&&lastRenderedSignature===stateSignature?60000:renderInterval;
  const wait=Math.max(0,lastRendered+period-Date.now());
  renderTimer=setTimeout(()=>{
    renderTimer=0;
    if(document.hidden||interactionBusy())return;
    const run=()=>{idleRender=null;render()};
    idleRender=window.requestIdleCallback?window.requestIdleCallback(run,{timeout:1000}):setTimeout(run,0);
  },wait);
}
function resumeDrawing(){
  clearTimeout(resumeTimer);
  resumeTimer=setTimeout(()=>{syncAnimationState();if(!document.hidden&&!interactionBusy()&&loaded)refreshQuick();scheduleRender()},Math.max(0,resumeAt-Date.now())+20);
}
document.addEventListener('pointerdown',e=>{
  if(e.isPrimary===true)activePointers.clear();
  activePointers.add(e.pointerId);
  cancelRender();syncAnimationState();
},{capture:true,passive:true});
for(const ev of ['pointerup','pointercancel'])document.addEventListener(ev,e=>{
  if(activePointers.delete(e.pointerId)){
    resumeAt=Date.now()+750;resumeDrawing();
  }
},{capture:true,passive:true});
window.addEventListener('blur',()=>{activePointers.clear();resumeAt=Date.now()+750;resumeDrawing()});
window.addEventListener('focus',()=>{activePointers.clear();resumeAt=Date.now()+750;resumeDrawing()});
function updateClock(){
  if(embeddedPopup||document.hidden||interactionBusy())return;
  const time=clockFormat.format(new Date());
  if(!clockNode||!clockNode.isConnected)clockNode=installationDrawing.querySelector('[data-wp-clock],text[x="1537"][y="64"]');
  if(clockNode&&clockNode.textContent.trim()!==time)clockNode.textContent=time;
}
function render(force=false){
  if(embeddedPopup||document.hidden||!loaded)return;
  // A zoom may explicitly need a drawing; regular polling
  // never touches the heavy SVG during a gesture or while a popup is open.
  if(!force&&interactionBusy())return;
  cancelRender();
  const page=installationDrawing, scroll=$('installation-scroll'), x=scroll.scrollLeft;
  const started=performance.now();
  try{
    const html=draw.installation.call(page,states,hass);
    patchMarkup(page,html);
    clockNode=page.querySelector('[data-wp-clock],text[x="1537"][y="64"]');
    if(lightMode&&clockNode){const w=page.firstElementChild?.offsetWidth;if(w)clockNode.style.fontSize=(64*w/1672)+'px';}
    lastRenderedSignature=stateSignature;
    if(Math.abs(scroll.scrollLeft-x)>1)scroll.scrollLeft=x;
    // Newly inserted SVGs must also respect the paused state.
    if(!staticMode&&(document.hidden||interactionBusy()))suspendAnimations(page,true);
    if(!interactionBusy())refreshQuick();
    updateClock();
  }catch(e){console.error('Tekening',e);$('connection').textContent='Fout in tekening';$('connection').classList.add('off')}
  finally{
    lastRendered=Date.now();
    const cost=performance.now()-started;
    if(cost>100){
      renderInterval=Math.min(20000,Math.max(renderInterval,Math.ceil(cost*80/1000)*1000,10000));
      // Keep explicitly selected full mode intact. Slow full-mode redraws
      // already back off; Android is in static mode from the first render.
    }
  }
}

// Read-only crop of the original warmtepomp 3D boiler: identical values and shower estimate.
let lastBoilerSignature;
function renderBoiler(){
 const host=$('central-boiler-view');if(!host)return;
 const data=connected?states:{};
 const sig=JSON.stringify(['sensor.wp_role_regeling_pt1000_1','sensor.wp_role_daikin_boilertemperatuur'].map(id=>data[id]?.state));
 if(sig===lastBoilerSignature)return;lastBoilerSignature=sig;
 try{
  host.__wpLightMode=true;host.__wpStatic=true;
  const template=document.createElement('template');template.innerHTML=draw.installation.call(host,data,hass);
  const svg=template.content.querySelector('svg');
  if(!svg)throw Error('Geen boilerafbeelding');
  // Trace only the silhouette of the existing boiler artwork, not the pipes or room.
  const ns='http://www.w3.org/2000/svg',defs=document.createElementNS(ns,'defs'),clip=document.createElementNS(ns,'clipPath'),outline=document.createElementNS(ns,'path'),group=document.createElementNS(ns,'g');
  clip.setAttribute('id','isolated-boiler-silhouette');clip.setAttribute('clipPathUnits','userSpaceOnUse');
  outline.setAttribute('d','M110 185 Q110 174 155 167 Q179 163 207 163 L207 159 L202 157 V151 Q202 145 217 145 Q232 145 232 151 V157 L226 159 V164 L241 167 V165 Q246 162 251 166 L252 170 Q280 176 280 187 L282 550 Q305 554 305 565 V582 Q301 596 195 596 Q84 596 84 581 V565 Q84 556 111 552 Z');
  clip.append(outline);defs.append(clip);
  group.setAttribute('clip-path','url(#isolated-boiler-silhouette)');
  while(svg.firstChild)group.append(svg.firstChild);
  svg.append(defs,group);
  svg.setAttribute('viewBox','77 137 235 468');
  svg.setAttribute('style','display:block;width:100%;height:100%;min-width:0;background:transparent;pointer-events:none');
  svg.setAttribute('role','img');svg.setAttribute('aria-label','Boiler met geschatte resterende douchetijd');
  svg.querySelectorAll('animate,animateMotion,animateTransform,set').forEach(n=>n.remove());
  host.replaceChildren(svg);
 }catch(e){host.textContent='Boilergegevens niet beschikbaar';lastBoilerSignature=undefined}
}

async function poll(){
  if(polling)return;polling=true;
  try{
    const data=await api('states');
    for(const id of Object.keys(states))if(!(id in data.states))delete states[id];
    Object.assign(states,data.states);
    entityMap=data.entity_map||{};
    energyLink=data.link_energie||null;woningLink=data.link_woning||null;
    applyDisplayMode(data.display_mode||'auto');
    // Ignore transport timestamps that change when values stay identical.
    // Last-changed and attributes still matter to durations, thermostat and history.
    if(!embeddedPopup&&lightMode){
      const nextSignature=JSON.stringify(Object.keys(states).sort().map(id=>{
        const s=states[id];return [id,s.state,s.last_changed,s.attributes];
      }));
      if(nextSignature!==stateSignature){stateSignature=nextSignature;cancelRender();}
    }
    const first=!loaded;loaded=true;connected=data.online;
    const status=connected?(staticMode?'● Live · statische weergave':lightMode?'● Live · lichte weergave':'● Live'):'● HA niet bereikbaar';
    if($('connection').textContent!==status)$('connection').textContent=status;
    $('connection').classList.toggle('off',!connected);
    if(!document.hidden){
      if(embeddedPopup&&popupKey==='boiler')renderBoiler();
      if(!embeddedPopup){if(first&&!interactionBusy())render(true);else scheduleRender();}
      if(!interactionBusy())refreshQuick();
      if(modalRefresh&&$('modal').open&&!activePointers.size&&Date.now()>=resumeAt)modalRefresh();
    }
  }catch(e){connected=false;if(embeddedPopup&&popupKey==='boiler')renderBoiler();if(modalRefresh&&$('modal').open&&!activePointers.size)modalRefresh();$('connection').textContent='● Verbinding verbroken';$('connection').classList.add('off')}
  finally{polling=false}
}
const popupConfigReady=fetch('./popups.json').then(r=>r.json()).then(data=>popupConfig=data).catch(()=>{});
const initialPoll=poll();
if(embeddedPopup&&popupKey!=='boiler')Promise.all([popupConfigReady,initialPoll]).then(()=>{notifyPopup('central-popup-ready');openQuick(popupKey)});
if(embeddedPopup&&popupKey==='boiler')notifyPopup('central-popup-ready');setInterval(()=>{if(!document.hidden)poll()},POLL_MS);
setInterval(updateClock,1000);
document.addEventListener('visibilitychange',()=>{
  cancelRender();
  if(document.hidden)activePointers.clear();
  syncAnimationState();
  if(!document.hidden){updateClock();poll();scheduleRender()}
});
let resizeTimer=0;window.addEventListener('resize',()=>{
  clearTimeout(resizeTimer);
  // Resize of an on-screen keyboard or a popup must not redraw the SVG.
  resizeTimer=setTimeout(()=>{if(!interactionBusy())render(true)},350);
});
function homeAssistant(){
  try{
    if(window.top===window)return null;
    const root=window.top.document.querySelector('home-assistant');
    return root?.hass?{root,win:window.top,doc:window.top.document,hass:root.hass}:null;
  }catch{return null}
}
function nativeMoreInfo(id){
  id=actualEntity(id);if(!id)return false;
  const ha=homeAssistant();
  if(!ha||!ha.hass.states?.[id])return false;
  try{ha.root.dispatchEvent(new ha.win.CustomEvent('hass-more-info',{detail:{entityId:id},bubbles:true,composed:true}));return true}catch{return false}
}
function closeParent(){
  if(parentOverlay){parentOverlay.remove();parentOverlay=null;resumeDrawing()}
}
window.addEventListener('pagehide',closeParent);
async function nativeCardPopup(config){
  config=mappedConfig(config);
  const ha=homeAssistant();if(!ha||!config?.content)return false;
  try{
    // Use HA's own card renderer to preserve custom TomTom / Sonos / light cards exactly.
    const tag=config.content.type?.replace(/^custom:/,'');
    if(config.content.type?.startsWith('custom:')&&!ha.win.customElements.get(tag)){
      // Load only the already-installed same-origin TomTom resource registered in HA.
      try{
        const resources=await ha.hass.callWS({type:'lovelace/resources'});
        const resource=resources.find(r=>typeof r.url==='string'&&/tomtom/i.test(r.url)&&r.type==='module');
        if(resource){
          const url=new URL(resource.url,ha.win.location.origin);
          if(url.origin===ha.win.location.origin){
            await new Promise((resolve,reject)=>{
              const script=ha.doc.createElement('script');script.type='module';script.src=url.href;
              const timer=setTimeout(()=>reject(Error('TomTom laden duurt te lang')),5000);
              script.onload=()=>{clearTimeout(timer);resolve()};script.onerror=()=>{clearTimeout(timer);reject(Error('TomTom niet geladen'))};
              ha.doc.head.append(script);
            });
          }
        }
      }catch{}
    }
    let el;
    if(config.content.type?.startsWith('custom:')&&ha.win.customElements.get(tag)){
      el=ha.doc.createElement(tag);el.setConfig(config.content);
    }else if(typeof ha.win.loadCardHelpers==='function'){
      const helpers=await ha.win.loadCardHelpers();el=helpers.createCardElement(config.content);
    }
    if(!el||el.tagName.toLowerCase()==='hui-error-card')return false;
    el.hass=ha.hass;
    closeParent();
    const backdrop=ha.doc.createElement('div');backdrop.style.cssText='position:fixed;inset:0;z-index:2000;background:#0009;display:grid;place-items:center;padding:12px';
    const panel=ha.doc.createElement('div');panel.style.cssText='width:min(760px,96vw);max-height:90vh;overflow:auto;background:var(--card-background-color,#142633);color:var(--primary-text-color,#fff);border:1px solid #54798c;border-radius:14px;padding:14px';
    const heading=ha.doc.createElement('div');heading.style.cssText='display:flex;align-items:center;justify-content:space-between;font-size:20px;font-weight:bold;margin:0 0 12px';
    const title=ha.doc.createElement('span');title.textContent=config.title;
    const close=ha.doc.createElement('button');close.textContent='×';close.setAttribute('aria-label','Sluiten');close.style.cssText='font-size:26px;background:none;border:0;color:inherit;cursor:pointer';close.onclick=closeParent;
    heading.append(title,close);panel.append(heading,el);backdrop.append(panel);backdrop.onclick=e=>{if(e.target===backdrop)closeParent()};
    ha.doc.body.append(backdrop);parentOverlay=backdrop;cancelRender();syncAnimationState();
    for(const delay of [100,500,1200])setTimeout(()=>{if(backdrop.isConnected){el.requestUpdate?.();ha.win.dispatchEvent(new ha.win.Event('resize'))}},delay);
    const tid=setInterval(()=>{if(!backdrop.isConnected){clearInterval(tid);return}el.hass=ha.root.hass},POLL_MS);
    return true;
  }catch(e){console.warn('Native HA kaart niet beschikbaar',e);return false}
}
function showModal(title){
  modalRefresh=null;const modal=$('modal');modal.classList.remove('thermostat-dialog');$('modal-feedback').hidden=true;$('modal-title').textContent=title;$('modal-content').replaceChildren();modalGeneration++;
  if(!modal.open)modal.showModal();cancelRender();syncAnimationState();return $('modal-content');
}
$('close').onclick=()=>$('modal').close();
$('modal').addEventListener('click',e=>{if(e.target===$('modal'))$('modal').close()});
$('modal').addEventListener('close',()=>{modalGeneration++;modalRefresh=null;resumeDrawing();notifyPopup('central-popup-close')});
function button(text,handler,active=false){
  const b=document.createElement('button');b.className='control'+(active?' active':'');b.textContent=text;b.onclick=handler;return b
}
function line(parent,text,cls='meta'){
  const p=document.createElement('p');p.className=cls;p.textContent=text;parent.append(p);return p
}
function liveRange(parent,label,min,max,value,action){
  const wrap=document.createElement('label');wrap.className='range';
  const txt=document.createElement('span'),r=document.createElement('input');
  r.type='range';r.min=min;r.max=max;r.value=value;
  let editingUntil=0, dragging=false;
  const display=()=>txt.textContent=label+': '+r.value;
  r.addEventListener('pointerdown',()=>dragging=true);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])r.addEventListener(name,()=>dragging=false);
  r.oninput=()=>{editingUntil=Date.now()+2300;display()};
  r.onchange=async()=>{dragging=false;editingUntil=Date.now()+2300;await action(Number(r.value));};
  display();wrap.append(txt,r);parent.append(wrap);
  return {update(v,disabled=false){r.disabled=disabled;if(!dragging&&Date.now()>editingUntil&&v!=null){r.value=v;display()}},wrap};
}
function entityAvailable(s){return connected&&!!s&&!['unknown','unavailable'].includes(s.state)}
function translatedState(s){return ({on:'Aan',off:'Uit',playing:'Speelt',paused:'Gepauzeerd',idle:'Gereed',standby:'Stand-by',unavailable:'Niet beschikbaar',unknown:'Onbekend'})[s]||s||'Niet beschikbaar'}
function setActive(button,active){button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))}
function browserModPopup(config){
  const ha=homeAssistant();
  try{
    if(!config?.content||typeof ha?.win.browser_mod?.service!=='function')return false;
    // Run in the browser that opened the add-on; no broadcast server service.
    const data=ha.win.JSON.parse(JSON.stringify(mappedConfig(config)));
    ha.win.browser_mod.service('browser_mod.popup',data);
    return true;
  }catch(e){console.warn('Browser Mod popup niet beschikbaar',e);return false}
}
function browserModMoreInfo(entity){
  entity=actualEntity(entity);if(!entity)return false;
  const ha=homeAssistant();
  try{
    if(typeof ha?.win.browser_mod?.service!=='function')return false;
    ha.win.browser_mod.service('browser_mod.more_info',{entity});
    return true;
  }catch{return false}
}
async function openQuick(key){
  // The earlier detached HA tiles did not provide working controls.
  // Music uses the add-on's own live controls.
  if(key==='muziek')return music();
  if(key==='verlichting')return lights();
  // For the original TomTom map use a real Browser Mod dialog, never
  // a manually appended TomTom card outside the HA popup context.
  if(browserModPopup(popupConfig.verkeer||trafficPopup)){notifyPopup('central-popup-close');return;}
  return traffic();
}
function traffic(){
  const p=showModal('Verkeer Dinteloord - Moerdijk');
  const status=line(p,'Verkeersgegevens laden…','big');
  const details=document.createElement('div');p.append(details);
  const controls=document.createElement('div');controls.className='controls';
  controls.append(button('Volledige TomTom-kaart',async()=>{
    if(browserModPopup(popupConfig.verkeer||trafficPopup)){ $('modal').close();return }
    if(await nativeCardPopup(popupConfig.verkeer||trafficPopup)){if(!embeddedPopup)$('modal').close();return}
    toast('De geïnstalleerde TomTom-kaart kan niet worden geopend');
  }));
  controls.append(button('Verkeerssensor',()=>{if(nativeMoreInfo(TRAFFIC)){$('modal').close()}else openEntity(TRAFFIC,true)}));p.append(controls);
  const update=()=>{
    const s=states[TRAFFIC];status.textContent=entityAvailable(s)?draw.verkeerLabel(states,s):'Verkeersgegevens niet beschikbaar';
    details.replaceChildren();
    for(const [id,item] of Object.entries(states)){
      if(!id.startsWith('sensor.wp_role_traffic_')||id===TRAFFIC)continue;
      if(['unknown','unavailable'].includes(item.state))continue;
      line(details,(item.attributes?.friendly_name||id.replace('sensor.wp_role_traffic_','').replace(/_/g,' '))+': '+item.state+' '+(item.attributes?.unit_of_measurement||''),'traffic-detail');
    }
    for(const [k,v] of Object.entries(s?.attributes||{})){
      if(['friendly_name','icon','device_class','state_class','unit_of_measurement'].includes(k))continue;
      if(typeof v==='number'||typeof v==='string')line(details,k.replace(/_/g,' ')+': '+v,'traffic-detail')
    }
    if(s?.last_updated)line(details,'Bijgewerkt: '+localTime(s.last_updated));
  };
  modalRefresh=update;update();
}
function logoButton(b,name,path,kind){
  b.classList.add(kind,'logo-button');b.setAttribute('aria-label',name);b.title=name;
  const image=document.createElement('img');image.src=path;image.alt=name;
  image.addEventListener('error',()=>{b.replaceChildren(document.createTextNode(name))},{once:true});
  b.replaceChildren(image);
}
function catalogUri(id){
  if(typeof id!=='string')return null;
  let value=id;try{value=decodeURIComponent(decodeURIComponent(id))}catch{}
  const match=value.match(/(?:^|\/)(spotify:(?:track|album|playlist|artist|episode|show):[A-Za-z0-9]{10,64})$/);
  if(match)return match[1];
  const url=value.match(/^https:\/\/open\.spotify\.com\/(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]{10,64})(?:\?.*)?$/);
  return url?'spotify:'+url[1]+':'+url[2]:null;
}
async function browseTree(provider,node){
  const entity=provider==='spotify'?'media_player.wp_role_spotify':PLAYER;
  const id=node?.media_content_id||'',type=node?.media_content_type||'';
  try{
    return await api('spotify/browse?provider='+provider+'&id='+encodeURIComponent(id)+'&type='+encodeURIComponent(type));
  }catch(original){
    // Compatibility with HA versions exposing browse_media through WebSocket only.
    const ha=homeAssistant();
    if(!ha?.hass?.callWS)throw original;
    const target=actualEntity(entity);if(!target)throw original;
    const cmd={type:'media_player/browse_media',entity_id:target};
    if(id&&type){cmd.media_content_id=id;cmd.media_content_type=type}
    return await ha.hass.callWS(cmd);
  }
}
function spotifyPost(path,data={}){
  return api('spotify/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-WP-Request':'1'},body:JSON.stringify(data)})
}
async function spotifyAccountDialog(){
  const p=showModal('Spotify-account koppelen'),gen=modalGeneration;
  const header=document.createElement('div');header.className='controls';header.append(button('← Spotify-bibliotheek',()=>spotifyBrowser()));p.append(header);
  const state=line(p,'Verbindingsstatus laden…','big');
  const redirect='http://127.0.0.1:8888/callback';
  const explanation=line(p,'Koppel eenmalig hetzelfde Spotify-account waarmee je op je andere apparaten luistert. De add-on vraagt alleen toestemming om je luisterpositie te lezen.');
  line(p,'1. Open je bestaande Spotify-app in het Developer Dashboard (of maak een app aan). Voeg onderstaande redirect-URI toe aan de app-instellingen.');
  const dashboard=document.createElement('a');dashboard.href='https://developer.spotify.com/dashboard';dashboard.target='_blank';dashboard.rel='noopener noreferrer';dashboard.textContent='Spotify Developer Dashboard openen';dashboard.className='control spotify-external';p.append(dashboard);
  const code=document.createElement('input');code.type='text';code.readOnly=true;code.value=redirect;code.className='spotify-search';code.setAttribute('aria-label','Spotify redirect-URI');code.onclick=()=>code.select();p.append(code);
  const copy=button('Redirect-URI kopiëren',async()=>{try{await navigator.clipboard.writeText(redirect);toast('Redirect-URI gekopieerd')}catch{code.select();toast('Selecteer en kopieer de URL')}});p.append(copy);
  line(p,'2. Kopieer de Client ID (niet de Client Secret) van die app.');
  const client=document.createElement('input');client.type='text';client.autocomplete='off';client.placeholder='Spotify Client ID';client.className='spotify-search';client.setAttribute('aria-label','Spotify Client ID');p.append(client);
  const open=document.createElement('a');open.hidden=true;open.target='_blank';open.rel='noopener noreferrer';open.className='control spotify-external';open.textContent='Aanmelden bij Spotify ↗';
  const start=button('Aanmelding voorbereiden',async()=>{
    start.disabled=true;open.hidden=true;
    try{
      const answer=await spotifyPost('connect',{client_id:client.value.trim()});
      if(gen!==modalGeneration)return;
      open.href=answer.authorization_url;open.hidden=false;toast('Open nu de Spotify-aanmeldlink')
    }catch(error){toast(error.message)}
    finally{start.disabled=false}
  });
  const startRow=document.createElement('div');startRow.className='controls';startRow.append(start,open);p.append(startRow);
  line(p,'3. Meld je aan in het nieuwe tabblad en geef toestemming. Na toestemming opent Spotify de lokale terugkeer-URL. Dat tabblad mag een foutmelding tonen: kopieer de volledige URL uit de adresbalk en plak die hieronder.');
  const callback=document.createElement('input');callback.type='text';callback.className='spotify-search';callback.autocomplete='off';callback.placeholder=redirect+'?code=…&state=…';callback.setAttribute('aria-label','Volledige terugkeer-URL van Spotify');p.append(callback);
  const finish=button('Koppeling voltooien',async()=>{
    finish.disabled=true;
    try{await spotifyPost('finish',{callback:callback.value.trim()});callback.value='';if(gen===modalGeneration){spotifyBrowser();toast('Spotify-account gekoppeld')}}
    catch(error){toast(error.message)}
    finally{finish.disabled=false}
  });p.append(finish);
  const unlink=button('Spotify-account ontkoppelen',async()=>{
    if(!window.confirm('Wil je alleen de Spotify-accountkoppeling van deze add-on verwijderen?'))return;
    try{await spotifyPost('disconnect');if(gen===modalGeneration)spotifyAccountDialog()}
    catch(error){toast(error.message)}
  });unlink.hidden=true;p.append(unlink);
  try{
    const result=await api('spotify/account');
    if(gen!==modalGeneration)return;
    state.textContent=result.connected?'✓ Spotify-account gekoppeld':'Spotify-account nog niet gekoppeld';
    client.value=result.client_id||'';unlink.hidden=!result.connected;
  }catch{state.textContent='Verbindingsstatus niet beschikbaar'}
}
function spotifyBrowser(){
  const p=showModal('Spotify - muziek kiezen'),gen=modalGeneration;
  const bar=document.createElement('div');bar.className='spotify-bar';
  const back=button('← Muziek',()=>music()),up=button('↑ Vorige map',()=>goBack());
  bar.append(back,up);p.append(bar);
  const title=line(p,'Spotify','big'),note=line(p,'Je muziek wordt afgespeeld op Huiskamer Sonos.');
  const search=document.createElement('input');search.type='search';search.placeholder='Zoeken in deze lijst…';search.className='spotify-search';search.setAttribute('aria-label','Zoek in huidige Spotify-lijst');p.append(search);
  const list=document.createElement('div');list.className='spotify-list';p.append(list);
  let provider='spotify',stack=[],tree=null,request=0,busy=false,episodeHistory={},historyOk=false,podcastFilter='all',lastHistoryFetch=0,historyLoading=false,accountConnected=false,retryUntil=0,historyError='',remaining=0;
  const accountButton=button('Spotify-account koppelen',()=>spotifyAccountDialog());bar.append(accountButton);
  const refresh=button('⟳ Luisterstatus vernieuwen',()=>refreshHistory(true,true));refresh.hidden=true;bar.append(refresh);
  const filterBar=document.createElement('div');filterBar.className='podcast-filters';filterBar.hidden=true;
  const filterButtons={};
  for(const [key,text] of [['all','Alle afleveringen'],['unfinished','Nog niet voltooid'],['completed','Beluisterd']]){
    const b=button(text,()=>{podcastFilter=key;drawItems()});filterButtons[key]=b;filterBar.append(b)
  }
  const episodeLegend=line(p,'Luisterstatus ophalen uit je Spotify-account…','podcast-legend');
  p.insertBefore(filterBar,list);p.insertBefore(episodeLegend,list);episodeLegend.hidden=true;
  async function refreshHistory(redraw=false,force=false){
    if(historyLoading||Date.now()<retryUntil)return;
    if(!tree)return;
    const episodeIds=[...new Set((tree.children||[]).map(item=>catalogUri(item.media_content_id)).filter(x=>x?.startsWith('spotify:episode:')).map(x=>x.split(':')[2]))];
    if(!episodeIds.length)return;
    historyLoading=true;lastHistoryFetch=Date.now();refresh.disabled=true;
    const currentTree=tree;
    try{
      const showUri=catalogUri(tree.media_content_id);
      const show=showUri?.startsWith('spotify:show:')?showUri.split(':')[2]:null;
      // Prioritize uncached episodes for very long lists. Most podcast lists use
      // the show endpoint and return all visible entries at once.
      const wanted=[...episodeIds.filter(id=>!Object.hasOwn(episodeHistory,'spotify:episode:'+id)),...episodeIds.filter(id=>Object.hasOwn(episodeHistory,'spotify:episode:'+id))].slice(0,100);
      const result=await spotifyPost('resume',{ids:wanted,show,force});
      if(gen!==modalGeneration||currentTree!==tree)return;
      accountConnected=result.connected;historyOk=result.connected;
      historyError=result.error||'';remaining=result.remaining||0;
      retryUntil=Date.now()+1000*(result.retry_after||0);
      for(const id of wanted)delete episodeHistory['spotify:episode:'+id];
      for(const [id,value] of Object.entries(result.items||{}))episodeHistory['spotify:episode:'+id]=value;
      accountButton.textContent=accountConnected?'✓ Spotify-account':'Spotify-account koppelen';
    }catch(error){
      if(gen===modalGeneration&&currentTree===tree){historyOk=false;historyError=error.message;episodeHistory={}}
    }finally{
      historyLoading=false;refresh.disabled=false;
      if(gen===modalGeneration){
        if(currentTree!==tree)refreshHistory(true);
        else if(redraw)drawItems()
      }
    }
  }
  function statusFor(uri){
    const h=episodeHistory[uri];
    if(!historyOk||!h?.known)return ['Luisterstatus onbekend','unknown'];
    if(h.fully_played===true)return ['✓ Beluisterd','completed'];
    if(h.position_ms>0){
      const percent=h.duration_ms>0?Math.min(99,Math.floor(h.position_ms/h.duration_ms*100)):null;
      const minutes=Math.floor(h.position_ms/60000);
      return ['◐ Begonnen · '+(percent!=null?percent+'%':minutes+' min'),'started'];
    }
    return ['Nog niet beluisterd','unknown']
  }
  modalRefresh=()=>{
    if(!busy&&!document.hidden&&Date.now()-lastHistoryFetch>(remaining?12000:60000))refreshHistory(true)
  };
  api('spotify/account').then(result=>{if(gen===modalGeneration){accountConnected=result.connected;accountButton.textContent=accountConnected?'✓ Spotify-account':'Spotify-account koppelen'}}).catch(()=>{});
  async function playItem(item){
    const uri=catalogUri(item.media_content_id);
    if(!uri){toast('Dit item kan niet rechtstreeks via Spotify op Sonos worden afgespeeld');return}
    const ok=await service('media_player','play_media',PLAYER,{media_content_id:uri,media_content_type:uri.includes(':playlist:')?'playlist':'music'});
    if(ok&&gen===modalGeneration)music();
  }
  function drawItems(){
    if(gen!==modalGeneration||!tree)return;
    const query=search.value.trim().toLocaleLowerCase('nl-NL');list.replaceChildren();
    const items=Array.isArray(tree.children)?tree.children:[];
    const hasEpisodes=items.some(item=>catalogUri(item.media_content_id)?.startsWith('spotify:episode:'));
    filterBar.hidden=!hasEpisodes;episodeLegend.hidden=!hasEpisodes;refresh.hidden=!hasEpisodes;
    episodeLegend.textContent=historyError||(!accountConnected?'Koppel je Spotify-account om de luisterstatus van al je apparaten te zien.':historyLoading?'Spotify-luisterstatus ophalen…':remaining?'Spotify-luisterstatus wordt verder geladen…':'Rechtstreeks uit je Spotify-account · vernieuwd bij het openen en tijdens het bladeren.');

    for(const [key,b] of Object.entries(filterButtons)){setActive(b,key===podcastFilter);b.disabled=!historyOk&&key!=='all'}
    for(const item of items){
      if(!String(item.title||'').toLocaleLowerCase('nl-NL').includes(query))continue;
      const row=document.createElement('div');row.className='spotify-row';
      const open=document.createElement('button');open.className='spotify-open';
      const uri=catalogUri(item.media_content_id),canPlay=!!uri&&item.can_play!==false,canOpen=item.can_expand===true;
      const episode=uri?.startsWith('spotify:episode:');
      const known=episodeHistory[uri]?.known===true,heard=known&&episodeHistory[uri]?.fully_played===true;
      if(episode&&historyOk&&podcastFilter!=='all'&&(!known||(podcastFilter==='completed'&&!heard)||(podcastFilter==='unfinished'&&heard)))continue;
      if(episode)row.classList.add('podcast-row');
      const placeholder=document.createElement('span');placeholder.className='spotify-placeholder';placeholder.textContent=canOpen?'▣':'♫';
      let artwork=placeholder;
      if(typeof item.thumbnail==='string'){
        try{
          const u=new URL(item.thumbnail);
          if(u.protocol==='https:'&&['i.scdn.co','image-cdn-ak.spotifycdn.com','mosaic.scdn.co','image-cdn-fa.spotifycdn.com'].includes(u.hostname)){
            artwork=document.createElement('img');artwork.src=u.href;artwork.alt='';artwork.loading='lazy';artwork.onerror=()=>artwork.replaceWith(placeholder);
          }
        }catch{}
      }
      const label=document.createElement('span');label.className='spotify-title';label.textContent=item.title||'Naamloos';
      if(episode){
        const [text,style]=statusFor(uri),status=document.createElement('span');status.className='podcast-status '+style;status.textContent=text;label.append(status);
        if(heard)row.classList.add('podcast-completed')
      }
      open.append(artwork,label);open.disabled=!(canOpen||canPlay);
      if(canOpen)open.onclick=()=>load(item,true);else if(canPlay)open.onclick=()=>playItem(item);
      row.append(open);
      if(canPlay){
        const play=document.createElement('button');play.className='spotify-play';play.textContent='▶';play.title='Afspelen op Sonos';play.setAttribute('aria-label','Speel '+(item.title||'muziek')+' op Sonos');play.onclick=()=>playItem(item);row.append(play)
      }
      list.append(row)
    }
    if(!list.children.length)line(list,query?'Geen overeenkomsten in deze lijst.':hasEpisodes&&podcastFilter!=='all'?'Geen afleveringen met deze luisterstatus.':'Geen items beschikbaar.');
    up.disabled=stack.length===0||busy;
  }
  async function load(node=null,push=false,previous=false){
    const req=++request;busy=true;up.disabled=true;list.textContent='Spotify laden…';search.value='';
    try{
      let data;
      try{data=await browseTree(provider,node)}
      catch(e){
        if(node||provider!=='spotify')throw e;
        provider='sonos';data=await browseTree(provider,null);
      }
      if(gen!==modalGeneration||req!==request)return;
      if(!data||typeof data!=='object')throw Error('Geen mediagegevens');
      if(push&&tree){stack.push(tree);podcastFilter='all'}
      if(previous)stack.pop();
      tree=data;
      title.textContent=tree.title||'Spotify';
      note.textContent=provider==='spotify'?'Spotify-bibliotheek · afspelen op Huiskamer Sonos':'Sonos-mediabrowser · kies Spotify indien beschikbaar';
      // Show a whole album/playlist play action when a playable collection is opened.
      const prior=bar.querySelector('.play-folder');if(prior)prior.remove();
      if(catalogUri(tree.media_content_id)&&tree.can_play!==false){
        const all=button('▶ Alles afspelen',()=>playItem(tree));all.classList.add('play-folder');bar.append(all)
      }
      busy=false;episodeHistory={};historyOk=false;historyError='';remaining=0;lastHistoryFetch=0;drawItems();await refreshHistory(true);
    }catch(error){
      if(gen!==modalGeneration||req!==request)return;
      busy=false;up.disabled=!stack.length;list.replaceChildren();
      line(list,'De Spotify-bibliotheek kan niet worden geopend. Controleer of de Spotify-integratie in Home Assistant is verbonden en Spotify aan Sonos is gekoppeld.','state-error');
      list.append(button('Opnieuw proberen',()=>{provider='spotify';stack=[];tree=null;load()}));
      list.append(button('Sonos-mediabrowser',()=>{provider='sonos';stack=[];tree=null;load()}));
    }
  }
  function goBack(){
    if(!stack.length||busy)return;
    // Keep previously retrieved trees so going backwards does not make another API call.
    request++;tree=stack.pop();podcastFilter='all';title.textContent=tree.title||'Spotify';search.value='';
    const prior=bar.querySelector('.play-folder');if(prior)prior.remove();
    if(catalogUri(tree.media_content_id)&&tree.can_play!==false){const all=button('▶ Alles afspelen',()=>playItem(tree));all.classList.add('play-folder');bar.append(all)}
    episodeHistory={};historyOk=false;historyError='';remaining=0;lastHistoryFetch=0;drawItems();refreshHistory(true);
  }
  search.oninput=drawItems;load();
}
function music(){
  const p=showModal('Muziek - Huiskamer Sonos');
  const name=line(p,'Sonos','big'),artist=line(p,'','meta'),status=line(p,'','meta');
  const controls=document.createElement('div');controls.className='controls media-controls';p.append(controls);
  const back=button('⏮ Vorige',()=>service('media_player','media_previous_track',PLAYER));
  const play=button('▶ Afspelen',()=>service('media_player','media_play_pause',PLAYER));
  const next=button('Volgende ⏭',()=>service('media_player','media_next_track',PLAYER));
  const stop=button('■ Stop',()=>service('media_player','media_stop',PLAYER));
  controls.append(back,play,next,stop);
  const volume=liveRange(p,'Volume %',0,100,0,v=>service('media_player','volume_set',PLAYER,{volume_level:v/100}));
  const mute=button('Geluid uit',()=>service('media_player','volume_mute',PLAYER,{is_volume_muted:!states[PLAYER]?.attributes?.is_volume_muted}));p.append(mute);
  line(p,'Kies muziekbron','section-heading');
  const radios=document.createElement('div');radios.className='controls radio-buttons';
  const joe=button('JOE NL',()=>service('media_player','play_media',PLAYER,{media_content_id:'x-rincon-mp3radio://icecast-qmusicnl-cdp.triple-it.nl/Joe_nl.mp3',media_content_type:'track'}));
  logoButton(joe,'JOE NL','./asset_89ee3ef3d4198d98.png','joe');
  const sky=button('Sky Xmas',()=>service('media_player','play_media',PLAYER,{media_content_id:'x-rincon-mp3radio://playerservices.streamtheworld.com/api/livestream-redirect/SRGSTR08.mp3',media_content_type:'track'}));
  logoButton(sky,'Sky Radio Christmas','./asset_e5b412829aadf492.png','sky');
  const spotify=button('Spotify',()=>spotifyBrowser());
  logoButton(spotify,'Spotify','./asset_7c551f76c0db125f.svg','spotify');
  radios.append(joe,sky,spotify);p.append(radios);
  const update=()=>{
    const s=states[PLAYER],a=s?.attributes||{},ok=entityAvailable(s);
    name.textContent=a.media_title||a.friendly_name||'Huiskamer Sonos';
    artist.textContent=[a.media_artist,a.media_album_name].filter(Boolean).join(' · ');
    status.textContent=ok?translatedState(s.state):'Sonos niet beschikbaar';
    play.textContent=s?.state==='playing'?'⏸ Pauze':'▶ Afspelen';
    setActive(play,s?.state==='playing');
    for(const b of [back,play,next,stop,joe,sky,spotify,mute])b.disabled=!ok;
    volume.update(a.volume_level==null?null:Math.round(a.volume_level*100),!ok);
    mute.textContent=a.is_volume_muted?'🔇 Geluid aan':'🔊 Geluid uit';
    setActive(mute,!!a.is_volume_muted);mute.hidden=typeof a.is_volume_muted!=='boolean';
  };
  modalRefresh=update;update();
}
function lights(){
  const p=showModal('Woonkamerverlichting');
  const status=line(p,'Woonkamerlicht','big');
  const controls=document.createElement('div');controls.className='controls light-controls';
  const on=button('💡 Aan',()=>service('light','turn_on',LIGHT)),off=button('Uit',()=>service('light','turn_off',LIGHT));
  controls.append(on,off);p.append(controls);
  const a=states[LIGHT]?.attributes||{};
  const bright=liveRange(p,'Helderheid %',1,100,Math.max(1,Math.round((a.brightness??128)/255*100)),v=>service('light','turn_on',LIGHT,{brightness_pct:v}));
  const hasKelvin=Number.isFinite(a.min_color_temp_kelvin)&&Number.isFinite(a.max_color_temp_kelvin);
  const temp=hasKelvin?liveRange(p,'Kleurtemperatuur K',a.min_color_temp_kelvin,a.max_color_temp_kelvin,a.color_temp_kelvin||a.min_color_temp_kelvin,v=>service('light','turn_on',LIGHT,{color_temp_kelvin:v})):null;
  const update=()=>{
    const s=states[LIGHT],attrs=s?.attributes||{},ok=entityAvailable(s),isOn=s?.state==='on';
    const percent=attrs.brightness==null?null:Math.max(1,Math.round(attrs.brightness/255*100));
    status.textContent=ok?(isOn?'Aan'+(percent!=null?' · '+percent+'%':''):'Uit'):'Woonkamerlicht niet beschikbaar';
    setActive(on,isOn);setActive(off,ok&&!isOn);on.disabled=off.disabled=!ok;
    bright.wrap.hidden=!(attrs.brightness!=null||(attrs.supported_color_modes||[]).some(x=>x!=='onoff'&&x!=='unknown'));
    bright.update(percent,!ok);
    if(temp)temp.update(attrs.color_temp_kelvin,!ok);
  };
  modalRefresh=update;update();
}
function localTime(v){const x=new Date(v);return Number.isNaN(+x)?'—':x.toLocaleString('nl-NL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}
function openThermostat(id){
  const p=showModal(roomTitle(id)),gen=modalGeneration;
  $('modal').classList.add('thermostat-dialog');
  const view=buildThermostat(p,{
    getState:()=>states[id],available:()=>entityAvailable(states[id]),
    linked:()=>Boolean(entityMap[id]),entity:()=>entityMap[id]||null,isOpen:()=>modalGeneration===gen&&$('modal').open,
    send:(action,data)=>service('climate',action,id,data),
    history:hours=>api('thermostat/history?entity='+encodeURIComponent(id)+'&hours='+hours)
  });
  modalRefresh=view.refresh;
}
async function openEntity(id,local=false){
  if(id.startsWith('climate.wp_role_room_'))return openThermostat(id);
  if(!local&&nativeMoreInfo(id))return;
  const e=states[id],p=showModal(e?.attributes?.friendly_name||id),gen=modalGeneration;
  line(p,fmt(e?.state)+' '+(e?.attributes?.unit_of_measurement||''),'big');line(p,e?.attributes?.bron||actualEntity(id)||'Niet gekoppeld');if(e?.attributes?.onvolledig)line(p,'Onvolledige bronhistorie: onbekende intervallen worden niet meegeteld.','state-error');
  const a=e?.attributes||{},domain=id.split('.')[0];
  if(domain==='number'&&Number.isFinite(a.min)&&Number.isFinite(a.max)){
    const row=document.createElement('div');row.className='controls';const input=document.createElement('input');input.type='number';input.min=a.min;input.max=a.max;input.step=a.step||'any';input.value=e.state;
    row.append(input,button('Instellen',()=>{if(input.reportValidity())service('number','set_value',id,{value:Number(input.value)})}));p.append(row);
  }else if(domain==='switch'){
    const row=document.createElement('div');row.className='controls';row.append(button('Aan',()=>service('switch','turn_on',id)),button('Uit',()=>service('switch','turn_off',id)));p.append(row)
  }
  const controls=document.createElement('div');controls.className='controls';p.append(controls);
  const hist=document.createElement('div');p.append(hist);
  let requestNo=0;
  async function load(hours){
    const req=++requestNo;hist.textContent='Geschiedenis laden…';
    try{
      const data=await api('history?entity='+encodeURIComponent(id)+'&hours='+hours);
      if(gen!==modalGeneration||req!==requestNo)return;
      hist.replaceChildren();
      if(!data.length){line(hist,'Geen geregistreerde geschiedenis voor deze periode.');return}
      const points=data.map(x=>({x:+new Date(x.time),y:Number(x.state),raw:x.state})).filter(x=>Number.isFinite(x.x)&&Number.isFinite(x.y)&&x.raw!==''&&x.raw!==null);
      if(points.length>1){
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 640 220');svg.setAttribute('class','history-chart');
        const tmin=Math.min(...points.map(x=>x.x)),tmax=Math.max(...points.map(x=>x.x)),min=Math.min(...points.map(x=>x.y)),max=Math.max(...points.map(x=>x.y));
        const xx=x=>48+(x-tmin)/(tmax-tmin||1)*574,yy=y=>180-(y-min)/(max-min||1)*158;
        for(let i=0;i<5;i++){const y=22+i*39.5,val=max-(max-min)*i/4;
          const el=document.createElementNS(ns,'line');for(const [k,v] of Object.entries({x1:48,x2:622,y1:y,y2:y,stroke:'#36596c','stroke-width':1}))el.setAttribute(k,v);svg.append(el);
          const lab=document.createElementNS(ns,'text');lab.setAttribute('x',5);lab.setAttribute('y',y+4);lab.setAttribute('fill','#b6cbd7');lab.setAttribute('font-size','12');lab.textContent=val.toLocaleString('nl-NL',{maximumFractionDigits:2});svg.append(lab);
        }
        const path=document.createElementNS(ns,'polyline');path.setAttribute('points',points.map(a=>xx(a.x)+','+yy(a.y)).join(' '));path.setAttribute('fill','none');path.setAttribute('stroke','#79e0bb');path.setAttribute('stroke-width','2.5');svg.append(path);
        hist.append(svg);line(hist,localTime(tmin)+' — '+localTime(tmax));
      }
      const list=document.createElement('ul');list.className='history-list';
      for(const item of data.slice(-25).reverse()){const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('span');a.textContent=localTime(item.time);b.textContent=fmt(item.state);li.append(a,b);list.append(li)}hist.append(list);
    }catch(error){if(gen===modalGeneration&&req===requestNo)hist.textContent=error.message}
  }
  for(const [hours,label] of [[6,'6 uur'],[24,'24 uur'],[72,'3 dagen'],[168,'7 dagen']])controls.append(button(label,()=>load(hours)));
  load(24)
}
