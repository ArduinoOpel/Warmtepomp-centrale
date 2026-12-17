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
export function patchMarkup(root,markup){
  if(root.__lastMarkup===markup)return;
  // Parsing off-screen does not create rendered layers. The visible SVG stays in place.
  const template=document.createElement('template');template.innerHTML=markup;
  patchChildren(root,template.content,Boolean(root.__wpStatic));root.__lastMarkup=markup;
}
export function suspendAnimations(root,suspended){
  for(const svg of root.querySelectorAll('svg')){
    if(suspended)svg.pauseAnimations?.();else svg.unpauseAnimations?.();
  }
  root.classList.toggle('animations-suspended',suspended);
}
