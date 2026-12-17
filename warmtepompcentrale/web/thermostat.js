// Lightweight local thermostat controls. No HA-specific entity IDs.
const NS='http://www.w3.org/2000/svg';
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const temp=v=>num(v)===null?'—':v.toLocaleString('nl-NL',{minimumFractionDigits:1,maximumFractionDigits:1})+' °C';
const get=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n};
const svg=(tag,attrs={},label)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(label!==undefined)n.textContent=label;return n};
const set=(node,value)=>{if(node.textContent!==value)node.textContent=value};
const makeButton=(label,fn)=>{const b=get('button','th-button',label);b.type='button';b.onclick=fn;return b};
export function roomTitle(id){
  const name=id.split('wp_role_room_').pop().replace(/_/g,' ');
  return name.charAt(0).toUpperCase()+name.slice(1);
}
export function buildThermostat(root,ctx){
  const panel=get('div','th-panel'), top=get('div','th-top'), actual=get('section','th-card th-current'), controls=get('section','th-card th-target');
  const dial=get('div','th-dial'), face=get('div','th-face'), now=get('div','th-value','—'), status=get('div','th-status','Verbinden…');
  face.append(get('div','th-caption','Ruimtetemperatuur'),now,status);dial.append(face);actual.append(dial);
  const target=get('div','th-setvalue','—'), row=get('div','th-adjust'), feedback=get('div','th-feedback');
  let pending=null, running=false, commanded=null, until=0, timer=0, modeKey='', modeBusy=false;
  const minus=makeButton('−',()=>adjust(-1)),plus=makeButton('+',()=>adjust(1));
  minus.setAttribute('aria-label','Gewenste temperatuur verlagen');plus.setAttribute('aria-label','Gewenste temperatuur verhogen');
  row.append(minus,target,plus);
  const modes=get('div','th-modes');
  controls.append(get('div','th-caption','Gewenste temperatuur'),row,modes,feedback);
  top.append(actual,controls);
  const history=get('section','th-card th-history'), title=get('div','th-charttitle','Temperatuurverloop'), periods=get('div','th-periods');
  const graph=get('div','th-graph'), legend=get('div','th-legend'), chartNote=get('div','th-note');
  legend.append(get('span','th-legend-live','Ruimtetemperatuur'),get('span','th-legend-target','Gewenste temperatuur'));
  history.append(title,periods,graph,legend,chartNote);panel.append(top,history);root.append(panel);
  const labels={off:'Uit',heat:'Verwarmen',cool:'Koelen',heat_cool:'Verwarmen / koelen',auto:'Automatisch',dry:'Drogen',fan_only:'Ventileren'};
  const actions={heating:'Verwarmt',cooling:'Koelt',idle:'Op temperatuur',off:'Uit',drying:'Droogt',fan:'Ventileert',preheating:'Voorverwarmen'};
  function attrs(){return ctx.getState()?.attributes||{}}
  function adjust(direction){
    if(!ctx.available())return;
    const a=attrs(), v=pending??commanded??num(a.temperature),step=num(a.target_temp_step)||0.5;
    if(v===null||num(a.min_temp)===null||num(a.max_temp)===null)return;
    pending=Math.round(Math.max(a.min_temp,Math.min(a.max_temp,v+direction*step))*1000)/1000;
    set(feedback,'Instelling wordt verstuurd…');refresh();clearTimeout(timer);timer=setTimeout(flush,250);
  }
  async function flush(){
    if(running||pending===null)return;
    const value=pending;pending=null;running=true;commanded=value;until=Date.now()+10000;
    let ok=false;try{ok=await ctx.send('set_temperature',{temperature:value})}catch{}
    running=false;
    if(!ok){commanded=null;set(feedback,'Temperatuur niet ingesteld. Probeer opnieuw.')}
    else set(feedback,'Instelling verstuurd');
    if(ctx.isOpen())refresh();
    if(pending!==null)flush();
  }
  function refresh(){
    const a=attrs(),s=ctx.getState(),online=ctx.available();
    if(commanded!==null&&!running&&pending===null){
      if(num(a.temperature)!==null&&Math.abs(a.temperature-commanded)<0.001){commanded=null;set(feedback,'Instelling bevestigd')}
      else if(Date.now()>until){commanded=null;set(feedback,'Geen bevestiging van nieuwe temperatuur')}
    }
    const value=pending??commanded??num(a.temperature),live=online?num(a.current_temperature):null;
    set(now,temp(live));set(target,temp(online?value:null));
    set(status,!ctx.linked()?'Niet gekoppeld':!online?'Niet beschikbaar':actions[a.hvac_action]||labels[s?.state]||'Beschikbaar');
    if(!online){set(feedback,ctx.linked()?'Controleer de koppeling in de add-onconfiguratie: '+ctx.entity():'Koppel deze kamer in de add-onconfiguratie.');}else if(feedback.textContent.startsWith('Controleer de koppeling')||feedback.textContent.startsWith('Koppel deze kamer'))set(feedback,'');
    dial.classList.toggle('heating',online&&a.hvac_action==='heating');
    const editable=online&&value!==null&&num(a.min_temp)!==null&&num(a.max_temp)!==null;
    minus.disabled=!editable||value<=a.min_temp;plus.disabled=!editable||value>=a.max_temp;
    const supported=Array.isArray(a.hvac_modes)?a.hvac_modes:[],key=supported.join('|');
    if(key!==modeKey){modeKey=key;modes.replaceChildren();for(const m of supported){
      const b=makeButton(labels[m]||m,async()=>{if(modeBusy||!ctx.available())return;modeBusy=true;refresh();let ok=false;try{ok=await ctx.send('set_hvac_mode',{hvac_mode:m})}catch{}modeBusy=false;set(feedback,ok?'Bedrijfsstand verstuurd':'Bedrijfsstand niet ingesteld');if(ctx.isOpen())refresh()});
      b.dataset.mode=m;modes.append(b)
    }}
    for(const b of modes.children){b.disabled=!online||modeBusy;b.classList.toggle('selected',s?.state===b.dataset.mode);b.setAttribute('aria-pressed',String(s?.state===b.dataset.mode))}
  }
  let request=0;
  const periodButtons=[];
  for(const [hours,label] of [[6,'6 uur'],[24,'24 uur'],[72,'3 dagen'],[168,'7 dagen']]){
    const b=makeButton(label,()=>load(hours));periodButtons.push([hours,b]);periods.append(b)
  }
  async function load(hours){
    const seq=++request;
    for(const [h,b] of periodButtons){b.classList.toggle('selected',h===hours);b.setAttribute('aria-pressed',String(h===hours))}
    graph.replaceChildren(get('div','th-empty','Historie laden…'));set(chartNote,'');
    if(!ctx.linked()){graph.replaceChildren(get('div','th-empty','Thermostaat nog niet gekoppeld'));return}
    try{const data=await ctx.history(hours);if(ctx.isOpen()&&seq===request)render(data,hours)}
    catch(e){if(ctx.isOpen()&&seq===request)graph.replaceChildren(get('div','th-empty',e.message||'Historie niet beschikbaar'))}
  }
  function render(data,hours){
    const p=(data.points||[]).filter(v=>Array.isArray(v)&&Number.isFinite(v[0])),vals=p.flatMap(v=>v.slice(1).filter(x=>num(x)!==null));
    graph.replaceChildren();
    if(!vals.length||!Number.isFinite(data.start)||!Number.isFinite(data.end)||data.end<=data.start){graph.append(get('div','th-empty','Geen geregistreerde temperatuurhistorie in deze periode.'));return}
    const left=48,right=644,top=12,bottom=176;
    let lo=Math.floor(Math.min(...vals)-0.25),hi=Math.ceil(Math.max(...vals)+0.25);if(hi-lo<2)hi=lo+2;
    const x=t=>left+(t-data.start)/(data.end-data.start)*(right-left),y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
    const chart=svg('svg',{viewBox:'0 0 660 209',role:'img','aria-label':'Ruimtetemperatuur en gewenste temperatuur in de tijd'});
    for(let i=0;i<5;i++){const val=hi-i*(hi-lo)/4,yy=y(val);chart.append(svg('line',{x1:left,x2:right,y1:yy,y2:yy,stroke:'#2d4d60'}),svg('text',{x:left-8,y:yy+4,'text-anchor':'end',fill:'#a2bbc9','font-size':11},val.toLocaleString('nl-NL',{maximumFractionDigits:1})+'°'))}
    for(let i=0;i<5;i++){const t=data.start+(data.end-data.start)*i/4,xx=x(t);chart.append(svg('line',{x1:xx,x2:xx,y1:top,y2:bottom,stroke:'#233c4e'}),svg('text',{x:xx,y:197,'text-anchor':i===0?'start':i===4?'end':'middle','font-size':11,fill:'#a2bbc9'},new Date(t).toLocaleString('nl-NL',hours>24?{day:'numeric',month:'numeric'}:{hour:'2-digit',minute:'2-digit'})))}
    const colors=['#68ceff','#ffb56b'];
    for(let k=1;k<=2;k++){let d='',prev=null;
      for(const row of p){if(num(row[k])===null){prev=null;continue}const xx=x(row[0]),yy=y(row[k]);d+=prev?(k===2?'H'+xx+'V'+yy:'L'+xx+' '+yy):'M'+xx+' '+yy;prev=row}
      if(d)chart.append(svg('path',{d,fill:'none',stroke:colors[k-1],'stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round'}));
    }
    const cursor=svg('line',{y1:top,y2:bottom,stroke:'#d6e5ee','stroke-dasharray':'4 4',visibility:'hidden'});chart.append(cursor);
    graph.append(chart);
    const missing=[];if(!p.some(v=>num(v[1])!==null))missing.push('ruimtetemperatuur');if(!p.some(v=>num(v[2])!==null))missing.push('gewenste temperatuur');
    set(chartNote,missing.length?'Geen historie voor '+missing.join(' en ')+'.':data.sampled?'Historie vereenvoudigd voor snelle weergave. Tik op de grafiek voor waarden.':'Tik op de grafiek voor de waarden op dat moment.');
    chart.addEventListener('click',ev=>{
      const bounds=chart.getBoundingClientRect(),at=(ev.clientX-bounds.left)/bounds.width*660;
      const t=data.start+Math.max(0,Math.min(1,(at-left)/(right-left)))*(data.end-data.start);
      let idx=-1;for(let i=0;i<p.length&&p[i][0]<=t;i++)idx=i;
      if(idx<0){set(chartNote,'Geen meetgegevens op dit tijdstip.');return}
      const q=p[idx],xx=x(q[0]);cursor.setAttribute('x1',xx);cursor.setAttribute('x2',xx);cursor.setAttribute('visibility','visible');
      set(chartNote,new Date(q[0]).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · Ruimte '+temp(q[1])+' · Gewenst '+temp(q[2]));
    });
  }
  refresh();load(24);return {refresh};
}
