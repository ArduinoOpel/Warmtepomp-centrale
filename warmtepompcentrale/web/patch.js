// Update only changed DOM/SVG nodes. Identical SVG animation nodes keep running.
const animationTags=new Set(['animate','animateMotion','animateTransform','set']);
function compatible(a,b){
  return a.nodeType===b.nodeType && (a.nodeType!==1 ||
    (a.localName===b.localName && a.namespaceURI===b.namespaceURI &&
    (a.id||'')===(b.id||'')));
}
function continuousRotor(el){
  if(el.localName!=='g'||!/^rotate\(/.test(el.getAttribute('transform')||''))return null;
  const inner=el.firstElementChild;
  if(inner?.localName!=='g')return null;
  const anim=Array.from(inner.children).find(x=>x.localName==='animateTransform'&&x.getAttribute('type')==='rotate'&&x.getAttribute('repeatCount')==='indefinite');
  return anim?.getAttribute('dur')||null;
}
function syncAttributes(a,b,keepRotation=false){
  for(const attr of Array.from(a.attributes)){
    if(keepRotation&&attr.localName==='transform')continue;
    if(!b.hasAttributeNS(attr.namespaceURI,attr.localName))a.removeAttributeNS(attr.namespaceURI,attr.localName);
  }
  for(const attr of Array.from(b.attributes)){
    if(keepRotation&&attr.localName==='transform')continue;
    if(a.getAttributeNS(attr.namespaceURI,attr.localName)!==attr.value)a.setAttributeNS(attr.namespaceURI,attr.name,attr.value);
  }
}
function sameAnimation(a,b){
  const attrs=el=>Array.from(el.attributes).filter(x=>x.localName!=='begin');
  const aa=attrs(a),bb=attrs(b);
  return aa.length===bb.length&&bb.every(x=>a.getAttributeNS(x.namespaceURI,x.localName)===x.value);
}
// An animation added inside an SVG already ticking for minutes must start
// relative to the SVG's current timeline, not at time zero.
function fresh(node,parent,replaces=null,staticMode=false){
  const n=node.cloneNode(true),existingSvg=!staticMode&&parent.nodeType===1?(parent.localName==='svg'?parent:parent.closest('svg')):null;
  if(existingSvg&&n.nodeType===1){
    const t=existingSvg.getCurrentTime?.();
    if(Number.isFinite(t)&&t>0.1){
      const list=[...(animationTags.has(n.localName)?[n]:[]),...n.querySelectorAll('animate,animateMotion,animateTransform,set')];
      for(const a of list){
        const raw=a.getAttribute('begin')||'0s';
        if(/^-?[0-9.]+s$/.test(raw))a.setAttribute('begin',(t+parseFloat(raw))+'s');
      }
    }
  }
  if(replaces)replaces.replaceWith(n);else parent.append(n);
}
function patchNode(a,b,staticMode=false){
  if(!compatible(a,b)){fresh(b,a.parentNode,a,staticMode);return}
  if(a.isEqualNode(b))return;
  if(a.nodeType===3||a.nodeType===8){if(a.nodeValue!==b.nodeValue)a.nodeValue=b.nodeValue;return}
  if(a.nodeType!==1)return;
  if(animationTags.has(a.localName)){
    // Changing only phase offsets on each refresh resets SMIL animations.
    // Keep existing timing when motion, duration and direction are unchanged.
    if(!sameAnimation(a,b))fresh(b,a.parentNode,a);
    return;
  }
  const rotorA=staticMode?null:continuousRotor(a),rotorB=staticMode?null:continuousRotor(b);
  syncAttributes(a,b,!!rotorA&&rotorA===rotorB);
  patchChildren(a,b,staticMode);
}
function patchChildren(a,b,staticMode=false){
  const desired=Array.from(b.childNodes);
  for(let i=0;i<desired.length;i++){
    const current=a.childNodes[i],next=desired[i];
    if(!current){fresh(next,a,null,staticMode);continue}
    patchNode(current,next,staticMode);
  }
  while(a.childNodes.length>desired.length)a.lastChild.remove();
}
const precipitationStyle=(condition,amount,unit='mm')=>{
 const c=String(condition||'unknown').toLowerCase();
 let n=amount===null||amount===undefined||amount===''||typeof amount==='boolean'?null:Number(amount);
 if(n!==null&&(!Number.isFinite(n)||n<0))n=null;
 if(n!==null&&['in','inch','inches'].includes(String(unit).toLowerCase()))n*=25.4;
 const kind=c==='hail'?'hail':['snowy','snowy-rainy'].includes(c)?'snowy':['rainy','pouring','lightning-rainy'].includes(c)||(n!==null&&n>0)?'rainy':null;
 if(kind)return {condition:kind,level:c==='pouring'||(n!==null&&n>=10)?3:n!==null&&n>=2?2:1};
 return {condition:['sunny','clear-night'].includes(c)?'sunny':['cloudy','partlycloudy','fog','windy','windy-variant','exceptional','lightning'].includes(c)?'cloudy':c,level:0};
};
const weatherIcon=(condition,x,y,rainLevel=null)=>{
  const c=String(condition||'unknown').toLowerCase();
  const defs=`<defs>
    <linearGradient id="wpCloud44" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#f8fcff"/><stop offset=".35" stop-color="#d5e8f4"/><stop offset=".73" stop-color="#8ba9bf"/><stop offset="1" stop-color="#456480"/></linearGradient>
    <radialGradient id="wpSun44" cx="32%" cy="25%" r="80%"><stop stop-color="#fff5bb"/><stop offset=".38" stop-color="#ffe17b"/><stop offset=".74" stop-color="#f5a823"/><stop offset="1" stop-color="#c46c13"/></radialGradient>
    <linearGradient id="wpRay44" x2="0" y2="1"><stop stop-color="#fff2a1"/><stop offset="1" stop-color="#f7ad36"/></linearGradient>
    <linearGradient id="wpMoon44" x1="0%" y1="0%" x2="90%" y2="100%"><stop stop-color="#f2faff"/><stop offset=".45" stop-color="#d0e4f6"/><stop offset="1" stop-color="#6486a5"/></linearGradient>
    <linearGradient id="wpRain44" x1="0%" y1="0%" x2="85%" y2="100%"><stop stop-color="#c3f5ff"/><stop offset=".35" stop-color="#63c7ff"/><stop offset="1" stop-color="#1477c6"/></linearGradient>
    <radialGradient id="wpHail44" cx="29%" cy="22%" r="80%"><stop stop-color="#fff"/><stop offset=".45" stop-color="#cee8fa"/><stop offset="1" stop-color="#668ea8"/></radialGradient>
  </defs>`;
  const cloudShape='M8 26C3 26 1 23 1 18C1 13 5 10 10 11C11 4 18 2 23 7C28 4 34 8 34 14C41 15 42 25 34 26Z';
  const cloud=`<path d="${cloudShape}" transform="translate(0 2.2)" fill="#061525" opacity=".8"/><path d="${cloudShape}" fill="url(#wpCloud44)" stroke="#aac7df" stroke-width=".6"/><path d="M5 17Q6 11 11 13Q13 5 19 6Q22 6 24 9Q29 7 32 12" fill="none" stroke="#fff" stroke-opacity=".70" stroke-width="1.25" stroke-linecap="round"/>`;
  const level=rainLevel===null?(c==='pouring'?3:1):Math.max(0,Math.min(3,Number(rainLevel)||0));
  const positions=level===1?[20]:level===2?[12,28]:level===3?[6,20,34]:[];
  const dropScale=.94;
  const rain=positions.map((cx,i)=>{
    const cy=29+(i%2)*.9;
    return `<g transform="translate(${cx} ${cy}) scale(${dropScale})"><path d="M0 0Q-3.5 5 -2.7 7.3Q0 11 2.7 7.3Q3.5 5 0 0Z" transform="translate(.6 .8)" fill="#06253b" opacity=".8"/><path d="M0 0Q-3.5 5 -2.7 7.3Q0 11 2.7 7.3Q3.5 5 0 0Z" fill="url(#wpRain44)" stroke="#a8e8ff" stroke-width=".35"/><path d="M-.7 2.8Q-2.1 5 -1.6 6" fill="none" stroke="#e0f7ff" stroke-width=".65" stroke-linecap="round" opacity=".82"/></g>`;
  }).join('');
  const snow=positions.map(cx=>`<g transform="translate(${cx} 34)" stroke-linecap="round" fill="none"><path d="M0 -4.5V4.5M-4 -2.2L4 2.2M-4 2.2L4 -2.2" stroke="#38617d" stroke-width="2.6" transform="translate(0 .8)"/><path d="M0 -4.5V4.5M-4 -2.2L4 2.2M-4 2.2L4 -2.2" stroke="#dff6ff" stroke-width="1.5"/></g>`).join('');
  const hail=positions.map(cx=>`<circle cx="${cx}" cy="35" r="3" fill="#061525" opacity=".7"/><circle cx="${cx}" cy="34" r="3" fill="url(#wpHail44)" stroke="#c7e9ff" stroke-width=".4"/>`).join('');
  let body='';
  if(c==='sunny'){
    const rays=Array.from({length:8},(_,i)=>`<path d="M20 2V7" transform="rotate(${i*45} 20 20)" stroke="url(#wpRay44)" stroke-width="2.2" stroke-linecap="round"/>`).join('');
    body=`<g filter="url(#pipeGlow)" opacity=".42">${rays}<circle cx="20" cy="20" r="11" fill="#ffb138"/></g>${rays}<circle cx="20" cy="21" r="11" fill="#a56315" opacity=".8"/><circle cx="20" cy="20" r="10.8" fill="url(#wpSun44)" stroke="#ffda75" stroke-width=".5"/><path d="M12 17Q15 11 21 11" fill="none" stroke="#fff4b7" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`;
  }else if(c==='clear-night'){
    const shape='M27 3C11 1 3 12 7 26C11 37 31 37 35 23C21 28 12 15 27 3Z';
    body=`<path d="${shape}" transform="translate(1 1.6)" fill="#29435d"/><path d="${shape}" fill="url(#wpMoon44)" stroke="#d2eaff" stroke-width=".65"/><path d="M10 15Q13 6 22 5" fill="none" stroke="#fff" stroke-width="1.1" opacity=".75"/><path d="M32 2V10M28 6H36" stroke="#e6f4ff" stroke-width="1.4" stroke-linecap="round"/>`;
  }else if(c==='hail'){body=cloud+hail;}
  else if(c==='snowy'||c==='snowy-rainy'){body=cloud+snow;}
  else if(['rainy','pouring','lightning-rainy','lightning'].includes(c)){body=cloud+rain;}
  else if(rainLevel>0&&['cloudy','partlycloudy','fog','windy','windy-variant'].includes(c)){body=cloud+rain;}
  else if(['cloudy','partlycloudy','fog','windy','windy-variant','exceptional'].includes(c)){body=`<g transform="translate(0 5)">${cloud}</g>`;}
  else{body='<path d="M16 12Q16 6 22 6Q29 6 29 12Q29 16 22 19V23" stroke="#7995aa" fill="none" stroke-width="2"/><circle cx="22" cy="29" r="1.2" fill="#7995aa"/>';}
  return `<g transform="translate(${x} ${y}) scale(1.05)">${defs}${body}</g>`;
};

/* Read the existing header's daily forecast cache without fetching or exposing
   any installation entity configuration. Use the same date and thresholds as
   the other centrales. */
function forecastSymbol(root){
 if(root.id!=='installation-drawing')return null;
 const cache=root.__wpWeather41,now=Date.now();
 if(!cache?.fetched||now-cache.fetched>21600000||!Array.isArray(cache.items))return null;
 const zone='Europe/Amsterdam';
 const format=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
 const parts=value=>Object.fromEntries(format.formatToParts(value).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 const d=parts(new Date(now)),hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(new Date(now)));
 const target=new Date(Date.UTC(+d.year,+d.month-1,+d.day+(hour>=18?1:0))).toISOString().slice(0,10);
 const key=value=>{
  if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
  const date=new Date(value);if(!Number.isFinite(date.getTime()))return '';
  const p=parts(date);return p.year+'-'+p.month+'-'+p.day;
 };
 const item=cache.items.find(i=>i.condition&&key(i.datetime)===target);
 return item?precipitationStyle(item.condition,item.precipitation,item.precipitation_unit||'mm'):null;
}
function replaceWeatherSymbol(fragment,weather){
 const old=fragment.querySelector('#wpRain44')?.parentElement?.parentElement;
 if(!old||old.localName!=='g')return;
 if(!weather){
   const has=fill=>!!old.querySelector('[fill="url(#'+fill+')"]');
   const directCloud=Array.from(old.children).some(n=>n.getAttribute('fill')==='url(#wpCloud44)');
   const snow=Array.from(old.children).some(n=>n.localName==='g'&&n.getAttribute('stroke-linecap')==='round'&&n.getAttribute('fill')==='none');
   const kind=has('wpSun44')||has('wpMoon44')?'sunny':has('wpHail44')?'hail':snow?'snowy':directCloud?'rainy':has('wpCloud44')?'cloudy':'unknown';
   weather=precipitationStyle(kind,null);
 }
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.innerHTML=weatherIcon(weather.condition,1243,12,weather.level);
 if(svg.firstElementChild)old.replaceWith(svg.firstElementChild);
}
export function patchMarkup(root,markup){
  const weather=forecastSymbol(root);
  const weatherKey=weather?weather.condition+':'+weather.level:'fallback';
  if(root.__lastMarkup===markup&&root.__lastWeatherSymbol===weatherKey)return;
  // Parsing off-screen does not create rendered layers. The visible SVG stays in place.
  const template=document.createElement('template');template.innerHTML=markup;
  if(root.id==='installation-drawing'&&markup.includes('id="wpRain44"'))replaceWeatherSymbol(template.content,weather);
  patchChildren(root,template.content,Boolean(root.__wpStatic));root.__lastMarkup=markup;root.__lastWeatherSymbol=weatherKey;
}
export function suspendAnimations(root,suspended){
  for(const svg of root.querySelectorAll('svg')){
    if(suspended)svg.pauseAnimations?.();else svg.unpauseAnimations?.();
  }
  root.classList.toggle('animations-suspended',suspended);
}
