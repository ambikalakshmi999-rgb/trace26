const root=document.querySelector('#app');
const notice=document.querySelector('#notice');
let config, state, view='overview', filter='', busy=false, dashboardSource='Workspace';
const fmt=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options=(values,selected)=>values.map(v=>'<option '+(v===selected?'selected':'')+'>'+escape(v)+'</option>').join('');
const button=(action,label,extra='')=>'<button type="button" data-action="'+action+'" '+extra+'>'+escape(label)+'</button>';
const field=(key,type,value='')=>{
  const name=escape(key);
  const control=Array.isArray(type)?'<select name="'+name+'">'+options(type,value)+'</select>':
    ['note','document'].includes(type)?'<textarea name="'+name+'" required maxlength="'+(type==='document'?40000:2000)+'">'+escape(value)+'</textarea>':
    '<input name="'+name+'" type="'+(['number','date','password'].includes(type)?type:'text')+'" value="'+escape(value)+'" required '+(type==='number'?'min="0" max="1000000000" step="any"':'maxlength="2000"')+'>';
  return '<label>'+name+control+'</label>';
};
async function api(path,payload) {
  const response=await fetch('/api/'+path,payload===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
  return data;
}
function theme(value=localStorage.getItem('appearance')||'System'){
  document.documentElement.dataset.theme=value.toLowerCase();
  localStorage.setItem('appearance',value);
}
theme();
function themePicker(){return '<label class="appearance">Appearance<select id="appearance">'+options(['Light','Dark','System'],localStorage.getItem('appearance'))+'</select></label>';}
function brand(){return '<img src="/logo.svg" alt=""><span><strong>'+escape(config.name)+'</strong><small>'+escape(config.identity)+'</small></span>';}
function signIn(){
  root.innerHTML='<main class="login"><div class="brand">'+brand()+'</div><h1>Sign in</h1><p>'+escape(config.tagline)+'</p><form data-form="login"><label>Username<input name="name" autocomplete="username" required maxlength="40"></label><label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="128"></label><button>Sign in</button></form>'+themePicker()+'</main>';
}
const rows=kind=>state.records[kind]||[];
const dashboardRows=kind=>rows(kind).filter(row=>row.sample===(dashboardSource==='Sample'));
function budgetProgress(){
  const month=new Date().toISOString().slice(0,7);
  return dashboardRows('budgets').map(({data})=>{
    const spent=dashboardRows('expenses').filter(row=>row.data.Date.startsWith(month)&&row.data.Category.toLowerCase()===data.Category.toLowerCase()).reduce((total,row)=>total+row.data.Amount,0);
    return '<div class="bar"><span>'+escape(data.Category)+'</span><meter min="0" max="'+Math.max(1,data.Limit)+'" value="'+Math.min(spent,data.Limit)+'"></meter><b>₹'+fmt.format(spent)+' / ₹'+fmt.format(data.Limit)+'</b></div>';
  }).join('')||'<p>Add a monthly budget to compare spending.</p>';
}
function overview(){
  const cards=config.metrics.map(metric=>{
    const source=dashboardRows(metric.kind).filter(row=>!metric.match||row.data[metric.field]===metric.match);
    const number=metric.sum?source.reduce((total,row)=>total+(Number(row.data[metric.sum])||0),0):source.length;
    return '<article class="metric"><span>'+escape(metric.label)+'</span><strong>'+escape((metric.unit||'')+fmt.format(number))+'</strong></article>';
  });
  const report=config.report;
  let breakdown='';
  if(report){
    const values=dashboardRows(report.kind).reduce((map,row)=>{
      const key=row.data[report.group];
      if(key!==undefined) map.set(key,(map.get(key)||0)+(report.sum?Number(row.data[report.sum]):1));
      return map;
    },new Map());
    const max=Math.max(1,...values.values());
    breakdown='<section class="panel report"><h2>'+escape(report.title)+'</h2>'+([...values].map(([label,value])=>'<div class="bar"><span>'+escape(label)+'</span><meter min="0" max="'+max+'" value="'+value+'">'+value+'</meter><b>'+fmt.format(value)+'</b></div>').join('')||'<p>No observations yet.</p>')+'</section>';
  }
  if(config.layout==='ledger') breakdown+='<section class="panel budget"><h2>Monthly budget progress</h2>'+budgetProgress()+'</section>';
  const recent=config.recent;
  return '<div class="metrics">'+cards.join('')+'</div><div class="overview-panels">'+breakdown+'<section class="panel"><h2>'+escape(config.tables[recent].label)+'</h2>'+recordList(recent,dashboardRows(recent).slice(0,4),true)+'</section></div>';
}
function recordList(kind, list, preview=false){
  if (!list.length) return '<p class="empty">No records to display.</p>';
  const table=config.tables[kind];
  if(kind==='tickets')list=[...list].sort((a,b)=>a.data.Priority.localeCompare(b.data.Priority));
  const keys=Object.keys(table.fields).filter(key=>table.fields[key]!=='document');
  const editable=!preview&&!table.readonly&&(!table.admin||state.role==='admin');
  return '<div class="records"><table><thead><tr>'+keys.map(key=>'<th scope="col">'+escape(key)+'</th>').join('')+'<th scope="col">Source</th>'+(!preview?'<th scope="col">Actions</th>':'')+'</tr></thead><tbody>'+list.map(row=>'<tr>'+keys.map(key=>'<td>'+escape(row.data[key])+'</td>').join('')+'<td><span class="source">'+(row.sample?'Sample':'Workspace')+'</span></td>'+(!preview?'<td class="row-actions">'+(editable?button('edit','Edit','data-id="'+row.id+'"')+button('delete','Delete','data-id="'+row.id+'"'):'')+(table.rowActions&&!row.sample?table.rowActions.filter(action=>!action.admin||state.role==='admin').map(action=>button('operation',action.label,'data-id="'+row.id+'" data-op="'+action.id+'"')).join(''):'')+'</td>':'')+'</tr>').join('')+'</tbody></table></div>';
}
function collection(){
  const table=config.tables[view];
  const canEdit=!table.readonly&&(!table.admin||state.role==='admin');
  const actions=(config.actions||[]).filter(action=>action.kind===view&&(!action.admin||state.role==='admin'));
  return '<section class="panel"><div class="toolbar"><label>Search '+escape(table.label)+'<input id="search" type="search" value="'+escape(filter)+'"></label><div>'+actions.map(action=>button('operation',action.label,'data-op="'+action.id+'"')).join('')+(canEdit?button('edit','Add record'):'')+'</div></div><div id="records"></div></section>';
}
function refreshRecords(){
  document.querySelector('#records').innerHTML=recordList(view,rows(view).filter(row=>Object.entries(row.data).some(([key,value])=>config.tables[view].fields[key]!=='document'&&String(value).toLowerCase().includes(filter.toLowerCase()))));
}
function render(){
  if(!state){signIn();return;}
  const title=view==='overview'?config.heading:config.tables[view].label;
  const navigation=[['overview','Overview'],...Object.entries(config.tables).filter(([,table])=>!table.hidden).map(([kind,table])=>[kind,table.label])];
  root.innerHTML='<div class="shell"><aside><div class="brand">'+brand()+'</div><nav aria-label="Workspace">'+navigation.map(([kind,label])=>button('navigate',label,'data-view="'+kind+'" '+(kind===view?'aria-current="page"':''))).join('')+'</nav><div class="account"><small>'+escape(state.name)+' · '+escape(state.role)+'</small>'+themePicker()+button('logout','Sign out')+'</div></aside><main><header><div><p class="eyebrow">'+escape(config.category)+'</p><h1>'+escape(title)+'</h1><p>'+escape(view==='overview'?config.description:config.tables[view].description)+'</p></div>'+(view==='overview'?'<div class="dataset"><label>Dashboard data<select id="dataset">'+options(['Workspace','Sample'],dashboardSource)+'</select></label>'+button('sample','Load sample data')+'</div>':'')+'</header>'+(view==='overview'?overview():collection())+'<footer>'+escape(config.signature)+'</footer></main></div><dialog id="dialog"></dialog>';
  if(view!=='overview') refreshRecords();
}
async function refresh(){state=await api('state');render();}
function openForm(title,kind,fields,data={},extra=''){
  const dialog=document.querySelector('#dialog');
  dialog.innerHTML='<h2>'+escape(title)+'</h2><form data-form="'+kind+'" '+extra+'>'+Object.entries(fields).map(([key,type])=>field(key,type,data[key])).join('')+'<div class="dialog-actions">'+button('close','Cancel')+'<button>Save</button></div></form>';
  dialog.showModal();
}
async function run(operation){
  if(busy)return;
  busy=true;
  root.setAttribute('aria-busy','true');
  notice.textContent='Working…';
  try {notice.textContent=await operation()||'';}
  catch(error){
    if(error.status===401&&state){state=null;render();}
    notice.textContent=error.message;
  } finally {busy=false;root.removeAttribute('aria-busy');}
}
document.addEventListener('input',event=>{
  if(event.target.id==='search'){filter=event.target.value;refreshRecords();}
});
document.addEventListener('change',event=>{
  if(event.target.id==='appearance')theme(event.target.value);
  if(event.target.id==='dataset'){dashboardSource=event.target.value;render();document.querySelector('#dataset').focus();}
});
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');
  if(!target||busy)return;
  const {action,id,op}=target.dataset;
  if(action==='navigate'){view=target.dataset.view;filter='';render();document.querySelector('h1').setAttribute('tabindex','-1');document.querySelector('h1').focus();}
  if(action==='close')document.querySelector('#dialog').close();
  if(action==='edit')openForm(id?'Edit record':'Add record','save',config.tables[view].fields,rows(view).find(row=>row.id===Number(id))?.data,id?'data-id="'+id+'"':'');
  if(action==='delete'&&confirm('Delete this record?'))run(async()=>{await api('delete',{kind:view,id:Number(id)});await refresh();return 'Record deleted';});
  if(action==='sample')run(async()=>{await api('sample',{});dashboardSource='Sample';await refresh();return 'Sample records are labeled in each collection';});
  if(action==='logout')run(async()=>{await api('logout',{});state=null;view='overview';dashboardSource='Workspace';render();return 'Signed out';});
  if(action==='operation'){
    const spec=[...(config.actions||[]),...Object.values(config.tables).flatMap(t=>t.rowActions||[])].find(item=>item.id===op);
    if(spec.fields)openForm(spec.label,'operation',spec.fields,{},'data-op="'+op+'"'+(id?' data-id="'+id+'"':''));
    else run(()=>operate(op,id,{}));
  }
});
async function operate(action,id,data){
  const result=await api('action',{action,id:id?Number(id):undefined,data});
  await refresh();
  if(result.document!==undefined){
    const dialog=document.querySelector('#dialog');
    dialog.innerHTML='<h2>Document</h2><pre></pre>'+button('close','Close');
    dialog.querySelector('pre').textContent=result.document;
    dialog.showModal();
  }
  return result.message||'Operation completed';
}
document.addEventListener('submit',event=>{
  const form=event.target;
  if(!form.dataset.form)return;
  event.preventDefault();
  run(async()=>{
    const data=Object.fromEntries(new FormData(form));
    for(const input of form.querySelectorAll('input[type=number]'))data[input.name]=input.valueAsNumber;
    if(form.dataset.form==='login'){await api('login',data);await refresh();return 'Signed in';}
    const id=form.dataset.id;
    if(form.dataset.form==='operation')return operate(form.dataset.op,id,data);
    await api('save',{kind:view,id:id?Number(id):undefined,data});await refresh();return 'Record saved';
  });
});
(async()=>{
  try {
    config=await api('config');document.title=config.name;
    document.body.dataset.layout=config.layout;
    try {await refresh();} catch(error){if(error.status!==401)throw error;render();}
  } catch(error){notice.textContent=error.message;}
})();
