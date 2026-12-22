(() => {
'use strict';
const el = id => document.getElementById(id);
const money = v => ((v||0)/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const stamp = s => s.split('-').reverse().join('.');
const mm = s => stamp(s).slice(0,5);
const next = s => new Date(Date.parse(s)+86400000).toISOString().slice(0,10);
const valid = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().slice(0,10)===d;
const title = r => stamp(r.start)+' – '+stamp(r.end);
const fields = ['wb','oz','sales','delivery','fees','refunds','storage','packing','transport','extra','adjustment','ads','other'];
const columns = {period:'Период',wb:'WB',oz:'Ozon',kaspi:'Kaspi',tax:'Налог 3%',ff:'Услуги 353',ads:'Реклама',other:'Прочие',result:'Осталось'};
const keys = Object.keys(columns);
function compute(report) {
  let base = 0, previous = 0;
  const rows = report.weeks.map(w=>{
    const kaspi = w.sales-w.delivery-w.fees-w.refunds;
    const payout = w.wb+w.oz+kaspi;
    const ff = w.storage+w.packing+w.transport+w.extra+w.adjustment;
    base += payout;
    const accrued = Math.floor((Math.max(0,base)*3+50)/100);
    const tax = accrued-previous;
    previous=accrued;
    const result = payout-tax-ff-w.ads-w.other;
    const period = w.start===w.end ? mm(w.start) : mm(w.start)+' – '+mm(w.end);
    return {...w,period,kaspi,payout,ff,tax,result};
  });
  const total={period:'Всего'};
  for(const k of [...fields,'kaspi','payout','ff','tax','result']) total[k]=rows.reduce((a,w)=>a+w[k],0);
  return {rows,total};
}
function verify(book) {
  if(book.format!=='ecovelle-ledger-1'||!Number.isSafeInteger(book.revision)||book.revision<1||
     !Array.isArray(book.reports)||!book.reports.length) throw Error();
  let expected;
  for(const r of book.reports){
    if(!valid(r.start)||!valid(r.end)||!valid(r.created)||r.created<=r.end||
       r.id!==r.start+'_'+r.end||(expected && expected!==r.start)||!Array.isArray(r.weeks)||!r.weeks.length||r.weeks.length>55) throw Error();
    expected=r.start;
    for(const w of r.weeks){
      if(w.start!==expected||!valid(w.end)||w.end<w.start||w.end>r.end)throw Error();
      const sunday=new Date(w.start);
      sunday.setUTCDate(sunday.getUTCDate()+(7-sunday.getUTCDay())%7);
      if(w.end!==[sunday.toISOString().slice(0,10),r.end].sort()[0])throw Error();
      for(const k of fields)if(!Number.isSafeInteger(w[k])||Math.abs(w[k])>1e12||(k!=='adjustment'&&w[k]<0))throw Error();
      expected=next(w.end);
    }
    if(expected!==next(r.end))throw Error();
    if(r.payment!==null && (new Date(r.payment.at).toISOString()!==r.payment.at ||
      r.payment.amount!==compute(r).total.result || r.payment.snapshot!==JSON.stringify(r.weeks)))throw Error();
  }
  return book;
}
function parseCost(raw){
  const s=raw.replace(/[ \u00a0\u202f]/g,'').replace(',','.');
  if(!s)return 0;
  if(!/^\d{1,10}(\.\d{0,2})?$/.test(s))return null;
  const [whole,frac='']=s.split('.');
  return Number(whole)*100+Number(frac.padEnd(2,'0'));
}
if(typeof module!=='undefined'&&module.exports){module.exports={verify,compute,parseCost};return}
let file=null,book=null,raw='',index=0,dirty=false,writing=false,stale=false,invalid=false;
const current=()=>book.reports[index];
const editable=()=>!!file&&!stale&&!current().payment;
function msg(text,bad=false){
  const p=document.createElement('p');p.textContent=text;if(bad)p.className='error';
  el('fmessage').replaceChildren(p);
}
function tableCell(k,content){return '<td data-label="'+(k==='period'?'':columns[k])+'">'+content+'</td>'}
function charge(k,i,w){
  if(!editable())return money(w[k]);
  return '<input type="text" inputmode="decimal" data-i="'+i+'" data-k="'+k+'" aria-label="'+columns[k]+' '+w.period+'" placeholder="0" value="'+(w[k]?money(w[k]):'')+'">';
}
function item(label,value){return '<div class="item"><span>'+label+'</span><b>'+money(value)+' ₸</b></div>'}
function stat(label,n,sub,hero=false){return '<div class="stat '+(hero?'hero':'')+'">'+label+'<strong>'+money(n)+' ₸</strong><p>'+sub+'</p></div>'}
function calculate(full){
  const r=current(), {rows,total:t}=compute(r);
  el('totalsFinance').innerHTML=stat('Осталось до себестоимости',t.result,'После налога, 353 и расходов',true)+
    stat('Выплаты площадок',t.payout,'После удержаний')+stat('Налог 3%',t.tax,'От суммы выплат')+
    stat('Расходы',t.ff+t.ads+t.other,'353, реклама и прочие');
  const table=el('weekTable');
  if(full){
    table.innerHTML='<thead><tr>'+Object.values(columns).map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map((w,i)=>'<tr>'+keys.map(k=>tableCell(k,k==='period'?w[k]:['ads','other'].includes(k)?charge(k,i,w):money(w[k]))).join('')+'</tr>').join('')+'</tbody><tfoot><tr></tr></tfoot>';
  }
  rows.forEach((w,i)=>table.tBodies[0].rows[i].lastChild.textContent=money(w.result));
  table.tFoot.rows[0].innerHTML=keys.map(k=>tableCell(k,k==='period'?t.period:money(t[k]))).join('');
  el('kaspiInfo').innerHTML=item('Зачислено за продажи',t.sales)+item('Возвраты',-t.refunds)+item('Комиссии и процессинг',-t.fees)+item('Kaspi Доставка',-t.delivery)+item('К выплате',t.kaspi);
  el('ffInfo').innerHTML=item('Хранение',t.storage+t.adjustment)+item('Упаковка и передача',t.packing)+item('Доставка 353',t.transport)+item('Другие услуги',t.extra)+item('Всего вычтено',t.ff);
  el('fnotes').textContent='Пустые поля считаются нулём. '+(t.adjustment?'Сверка хранения с 353 за весь период дала поправку '+money(t.adjustment)+' ₸ в последней строке.':'');
  el('saveState').textContent=invalid?'Исправьте суммы':dirty?'Есть несохранённые изменения':editable()?'Сохранено в журнале':'Только чтение';
  el('saveBook').disabled=!dirty||invalid||writing||!editable();
  el('markPaid').disabled=dirty||invalid||writing||!editable();
  el('fcsv').disabled=dirty||invalid||writing||stale;
  el('historyList').disabled=dirty||writing||stale;
  el('attach').disabled=(dirty&&!stale)||writing;
  el('syncBook').disabled=writing;
  if(invalid){
    el('totalsFinance').firstChild.querySelector('strong').textContent='—';
    for(const row of table.querySelectorAll('tbody tr, tfoot tr'))row.lastChild.textContent='—';
  }
}
function showAccruals(r){
  if(typeof D==='undefined'||D.demo)return;
  const oz=D.markets.oz;
  const sources=[['WB',d=>D.wbSettlements?.[d]],['Ozon',d=>D.status.oz_finance?.ok&&oz.financeCurrency==='KZT'?oz.financeDays?.[d]?.netPayout:null]];
  el('apiPanel').hidden=false;
  el('apiAmounts').innerHTML=sources.map(([label,lookup])=>{
    const days=[];
    for(let d=r.start;d<=r.end;d=next(d))days.push(lookup(d));
    const values=days.filter(Number.isSafeInteger);
    return values.length===days.length?item(label+' · начисления',values.reduce((a,v)=>a+v,0)):
      '<p>'+label+' · подтверждено дней в тенге '+values.length+' из '+days.length+'. Итог начислений недоступен.</p>';
  }).join('');
}
function draw(){
  const r=current(), paid=r.payment;
  showAccruals(r);
  el('financeData').hidden=false;el('emptyLedger').hidden=true;el('fcsv').hidden=false;el('syncBook').hidden=!file;
  el('historyList').replaceChildren(...book.reports.map((a,i)=>new Option(title(a)+(a.payment?' · оплачено':' · открыто'),String(i))).reverse());
  el('historyList').value=String(index);
  el('nextDate').textContent=stamp(next(book.reports.at(-1).end));
  el('datesInfo').textContent='Составлен '+stamp(r.created)+' · '+book.reports.length+' отч. в журнале';
  el('paidFlag').className=paid?'ok':'pending';
  el('paidFlag').textContent=paid?'✓ Партнёрам оплачено':stale||!file?'Проверьте основной журнал':'Нет отметки об оплате';
  el('payTitle').textContent=paid?'✓ Оплачено · повторно не платить':'Расчёт с партнёрами';
  el('payNote').textContent=paid?'Отмечено '+new Date(paid.at).toLocaleString('ru-RU',{timeZone:'Asia/Almaty'})+' по Алматы. Зафиксированный итог отчёта '+money(paid.amount)+' ₸.':
    editable()?'Сначала сохраните расходы. Отмечайте оплату только после перевода всем партнёрам. Кнопка не переводит деньги.':'Откройте основной журнал на Mac, чтобы проверить оплату и внести расходы.';
  el('saveBook').hidden=el('markPaid').hidden=!editable();
  calculate(true);
}
function load(text,handle){
  const candidate=verify(JSON.parse(text));
  if(handle){
    const closed=JSON.parse(localStorage.getItem('ecovelle-closed-v1')||'{}');
    for(const [id,at] of Object.entries(closed)){
      if(!candidate.reports.some(r=>r.id===id&&r.payment?.at===at))throw Error('old-journal');
    }
    for(const r of candidate.reports)if(r.payment)closed[r.id]=r.payment.at;
    localStorage.setItem('ecovelle-closed-v1',JSON.stringify(closed));
  }
  book=candidate;raw=text;file=handle;index=book.reports.length-1;
  dirty=stale=invalid=false;
  el('payDialog').close();
  draw();
  msg(handle?'Основной журнал открыт. Изменения сохраняются в выбранный файл.':'Копия для просмотра. Статус оплаты может устареть. Откройте основной журнал перед расчётом.',!handle);
}
function lock(){
  stale=true;el('payDialog').close();draw();
  msg('Файл изменился или стал недоступен. Обновите журнал и проверьте оплату. Повторно не платите.',true);
}
const read=async h=>(await h.getFile()).text();
async function fresh(){
  if(!file||stale)return false;
  try{if(await read(file)===raw)return true}catch{}
  lock();return false;
}
async function persist(paid){
  if(!editable()||invalid||writing||(paid&&dirty))return;
  writing=true;calculate(false);
  for(const i of el('weekTable').querySelectorAll('input'))i.disabled=true;
  try{
    await navigator.locks.request('ecovelle-ledger-write',async()=>{
      if(!await fresh())return;
      const copy=structuredClone(book),r=copy.reports[index];
      if(paid)r.payment={at:new Date().toISOString(),amount:compute(r).total.result,snapshot:JSON.stringify(r.weeks)};
      copy.revision++;
      const text=JSON.stringify(verify(copy),null,2);
      const out=await file.createWritable({mode:'exclusive'});
      try{
        if(await read(file)!==raw)throw Error();
        await out.write(text);await out.close();
      }catch(e){await out.abort().catch(()=>{});throw e}
      if(await read(file)!==text)throw Error();
      raw=text;book=copy;dirty=false;
      if(paid){
        const closed=JSON.parse(localStorage.getItem('ecovelle-closed-v1')||'{}');
        closed[r.id]=r.payment.at;
        localStorage.setItem('ecovelle-closed-v1',JSON.stringify(closed));
      }
      msg(paid?'Оплата отмечена. Этот отчёт закрыт.':'Расходы сохранены в журнале.');
    });
  }catch{lock()}finally{writing=false;draw()}
}
// Store only the permission-bound file handle. No ledger or credentials in localStorage.
function handleDB(handle){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('ecovelle-finance',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('files',handle?'readwrite':'readonly'),store=tx.objectStore('files');
      let op;try{op=handle?store.put(handle,'main'):store.get('main')}catch(e){db.close();reject(e);return}
      tx.oncomplete=()=>{db.close();resolve(op.result)};tx.onabort=()=>reject(tx.error);
    };
  });
}
el('attach').onclick=async()=>{
  if(!window.showOpenFilePicker){el('readBook').click();return}
  try{
    const [h]=await showOpenFilePicker({types:[{description:'Журнал Ecovelle',accept:{'application/json':['.json']}}],multiple:false});
    if(h.name!=='Журнал Ecovelle.json')throw Error();
    const writable=await h.requestPermission({mode:'readwrite'})==='granted';
    load(await read(h),writable?h:null);
    if(writable)await handleDB(h).catch(()=>{});
  }catch(e){if(e.message==='old-journal'){msg('Здесь уже отмечали оплату. Выбранная копия устарела. Откройте основной журнал.',true);return}if(e.name!=='AbortError')msg('Проверьте файл «Журнал Ecovelle.json». Журнал не удалось подключить.',true)}
};
el('readBook').onchange=async e=>{
  try{load(await e.target.files[0].text(),null)}catch{msg('Неверный формат журнала.',true)}
};
el('syncBook').onclick=async()=>{
  if(dirty&&!confirm('Открыть последнюю сохранённую версию и отменить несохранённый ввод?'))return;
  try{load(await read(file),file)}catch{lock()}
};
el('historyList').onchange=e=>{index=Number(e.target.value);draw()};
el('weekTable').oninput=()=>{
  if(!editable()||writing)return;
  invalid=false;dirty=true;
  for(const input of el('weekTable').querySelectorAll('input')){
    const cost=parseCost(input.value);
    input.setAttribute('aria-invalid',String(cost===null));
    if(cost===null)invalid=true;
    else current().weeks[input.dataset.i][input.dataset.k]=cost;
  }
  calculate(false);
};
el('saveBook').onclick=()=>persist(false);
el('markPaid').onclick=async()=>{
  if(!editable()||dirty||!await fresh()||dirty||writing||!editable())return;
  el('paidCheck').checked=false;el('yesPaid').disabled=true;
  el('payDetails').textContent=title(current())+' · Итог отчёта '+money(compute(current()).total.result)+' ₸. После подтверждения суммы и расходы будут заблокированы.';
  el('payDialog').showModal();
};
el('paidCheck').onchange=e=>el('yesPaid').disabled=!e.target.checked;
el('cancelPaid').onclick=()=>el('payDialog').close();
el('yesPaid').onclick=()=>{if(!el('paidCheck').checked)return;el('payDialog').close();persist(true)};
el('fcsv').onclick=async()=>{
  if(file&&!await fresh())return;
  const r=current(),{rows,total}=compute(r);
  const csv=[['Период отчёта',title(r)],['Оплата',r.payment?'Отмечено '+r.payment.at:file?'Нет отметки':'Проверить в журнале'],Object.values(columns),
    ...rows.concat(total).map(w=>keys.map(k=>k==='period'?w[k]:(w[k]/100).toFixed(2).replace('.',',')))];
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(x=>x.join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download='Ecovelle_'+r.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
function route(){
  const on=location.hash==='#finance'||!el('sales');
  document.body.classList.toggle('finance-open',on);
  el('finance').hidden=!on;
  if(el('sales')){
    el('sales').hidden=on;
    el('finLink').textContent=on?'← Продажи':'Финансы';
    el('finLink').href=on?'#overview':'#finance';
    el('finLink').setAttribute('aria-current',on?'page':'false');
    if(on)window.scrollTo(0,0);
  }
  if(on&&file&&!writing)fresh();
}
window.addEventListener('hashchange',route);
window.addEventListener('beforeunload',e=>{if(dirty||writing){e.preventDefault();e.returnValue=''}});
window.addEventListener('focus',()=>{if(file&&!writing)fresh()});
window.addEventListener('pageshow',()=>{if(file&&!writing)fresh()});
window.financeBusy=()=>dirty||writing;
route();
if(el('snapshot'))load(el('snapshot').textContent,null);
handleDB().then(async h=>{
  if(h&&!file&&(await h.queryPermission({mode:'readwrite'}))==='granted'&&!file)load(await read(h),h);
}).catch(()=>{});
})();
