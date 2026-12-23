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
const isWeekly = b => b?.format==='ecovelle-ledger-2';
const sumBy=(list,fn)=>list.reduce((total,row)=>total+fn(row),0);
const cents=v=>Number.isSafeInteger(v)&&v>=0&&v<=1e12;
const weeklyTax=base=>Math.floor((Math.max(0,base)*3+50)/100);
function weeklyRow(w){
  const kaspi=w.sales-w.fees-w.delivery-w.refunds;
  const accrual=w.wb+w.oz+kaspi;
  const bank=(w.wbBank??0)+(w.ozBank??0)+kaspi;
  // Warehouse invoices are informational. Deduct confirmed transfers once, at period level.
  const costs=w.ads+w.other;
  const pending=(w.wbBank===null?w.wb:0)+(w.ozBank===null?w.oz:0);
  return {...w,kaspi,accrual,bank,pending,tax:weeklyTax(bank),
    actual:bank-weeklyTax(bank)-costs,result:accrual-weeklyTax(accrual)-costs};
}
const split60=v=>Math.round(Math.max(0,v)*3/5);
const lockedCosts=w=>!!(w.payment||w.installments?.length);
// Distribute a pooled payment in integer tiyn. Already settled amounts stay frozen.
function allocate353(weeks,total,through){
  for(const w of weeks)w.used353=w.installments?.[0]?.warehouse??0;
  let rest=total-sumBy(weeks,w=>w.used353);
  if(rest<0)throw Error('Переводы 353 меньше уже учтённых сумм');
  const eligible=weeks.filter(w=>!lockedCosts(w));
  const distribute=(list,amount)=>{
    const base=sumBy(list,w=>Math.max(w.kaspi,0));
    if(!base||!amount)return;
    let accum=0,last=0;
    for(const w of list){
      accum+=Math.max(w.kaspi,0);
      const part=Number((BigInt(accum)*BigInt(amount)+BigInt(Math.floor(base/2)))/BigInt(base));
      w.used353+=part-last;last=part;
    }
    rest-=last;
  };
  if(through){
    const initial=weeks.filter(w=>w.end<=through.date);
    distribute(initial.filter(w=>!lockedCosts(w)),Math.min(rest,Math.max(0,through.amount-sumBy(initial,w=>w.used353))));
  }
  distribute(eligible,rest);
  return rest;
}
const kaspiOnly=w=>w.installments?.at(-1)?.scope==='wb-oz'&&!w.payment;
function weeklySummary(b){
  const weeks=b.weekly.map(weeklyRow),open=weeks.filter(w=>!w.payment);
  const opening=sumBy(b.warehouseOpening?.amounts??[],v=>v);
  const cutoff=b.weekly.at(-1).end;
  const paid=opening+sumBy(b.warehouse,m=>m.month<=cutoff.slice(0,7)?m.paid:0);
  const fees=sumBy(weeks,w=>w.ff);
  const unassigned=allocate353(weeks,paid,opening?{date:b.warehouseOpening.through,amount:opening}:null);
  for(const w of weeks){
    const prior=w.installments?.at(-1);
    w.settled=w.installments?sumBy(w.installments,p=>p.amount):w.payment?w.actual:0;
    w.remaining=w.actual-w.used353-w.settled;
    w.left=w.payment?0:w.remaining;
    // A late transfer contributes only the additional cash and incremental tax.
    const wb=prior?.wbBank!=null?0:w.wbBank,oz=prior?.ozBank!=null?0:w.ozBank;
    const kaspi=prior&&!kaspiOnly(w)?0:w.kaspi,bank=(wb??0)+(oz??0)+kaspi;
    w.outstanding={...w,wb:prior?.wbBank!=null?0:w.wb,oz:prior?.ozBank!=null?0:w.oz,
      wbBank:wb,ozBank:oz,kaspi,bank,
      tax:w.tax-weeklyTax(w.bank-bank),ads:prior?0:w.ads,other:prior?0:w.other,used353:prior&&!kaspiOnly(w)?0:w.used353};
    w.outstanding.accrual=w.outstanding.wb+w.outstanding.oz+kaspi;
  }
  const actual=sumBy(weeks,w=>w.actual)-paid,settled=sumBy(weeks,w=>w.settled);
  const outstanding=open.map(w=>w.outstanding);
  const balance=actual-settled,due=Math.max(0,balance),zhanna=split60(due);
  let available=due,assigned=0;
  for(const w of weeks){
    w.payable=Math.min(available,Math.max(0,w.left));
    w.zhanna=split60(assigned+w.payable)-split60(assigned);
    w.kanshai=w.payable-w.zhanna;
    assigned+=w.payable;available-=w.payable;
  }
  return {weeks,open,outstanding,opening,paid,fees,unassigned,kaspi:sumBy(weeks,w=>w.kaspi),
    actual,result:sumBy(weeks,w=>w.result)-paid,unpaid:fees-paid,
    pending:sumBy(weeks,w=>w.pending),balance,settled,due,zhanna,kanshai:due-zhanna};
}
function closeWeek(b,start,at){
  const w=b.weekly.find(w=>w.start===start),row=weeklySummary(b).weeks.find(w=>w.start===start);
  if(!w||w.payment||row.payable<=0||row.payable!==row.remaining)throw Error('Нет доступной суммы для расчёта');
  const amount=row.payable;
  (w.installments??=[]).push({at,amount,zhanna:row.zhanna,kanshai:row.kanshai,warehouse:row.used353,
    wbBank:w.wbBank,ozBank:w.ozBank,kaspi:row.kaspi,ads:w.ads,other:w.other});
  if(!row.pending){
    w.partner=sumBy(w.installments,p=>p.amount);
    w.payment={at,amount:w.partner,snapshot:JSON.stringify({...w,payment:null})};
  }
}
// Record an already paid pair of channels through a week end. Never alter receipts.
function settlePair(b,through,at){
  const s=weeklySummary(verify(b));
  const rows=s.weeks.filter(w=>w.end<=through&&!w.payment&&!kaspiOnly(w));
  if(!rows.length||!rows.some(w=>w.end===through))throw Error('Нет новых недель');
  let gross=0,tax=0,costs=0,paid=0;
  for(const row of rows){
    if(row.installments||row.wbBank===null||row.ozBank===null||row.kaspi<0)
      throw Error('Проверьте поступления и предыдущие расчёты за '+title(row));
    const base=row.wbBank+row.ozBank,charge=weeklyTax(base),expenses=row.ads+row.other;
    const amount=base-charge-expenses;
    if(amount<=0||amount>row.left||(!row.kaspi&&row.used353))
      throw Error('Проверьте остаток за '+title(row));
    const w=b.weekly.find(x=>x.start===row.start);
    const zhanna=split60(paid+amount)-split60(paid);
    // Freeze allocation of 353 here, deduct only when Kaspi is settled.
    w.installments=[{scope:'wb-oz',at,amount,zhanna,kanshai:amount-zhanna,warehouse:row.used353,
      wbBank:w.wbBank,ozBank:w.ozBank,kaspi:0,ads:w.ads,other:w.other}];
    if(!row.kaspi){
      w.partner=amount;
      w.payment={at,amount,snapshot:JSON.stringify({...w,payment:null})};
    }
    gross+=base;tax+=charge;costs+=expenses;paid+=amount;
  }
  const after=weeklySummary(verify(b));
  if(s.balance-after.balance!==paid||s.pending!==after.pending||after.balance<0||
     s.weeks.some((r,i)=>r.used353!==after.weeks[i].used353))
    throw Error('Проверьте доступный остаток и оплату 353');
  return {rows,gross,tax,costs,paid,after};
}
function verifyInstallments(w){
  if(w.installments===undefined)return;
  if(!Array.isArray(w.installments)||!w.installments.length||w.installments.length>3)throw Error('Расчёты');
  let paid=0,previous;
  for(const p of w.installments){
    const pair=p.scope==='wb-oz';
    if((p.scope!==undefined&&!pair)||pair&&(previous||p.wbBank==null||p.ozBank==null||weeklyRow(w).kaspi<0))
      throw Error('Неверные площадки расчёта');
    if(!cents(p.amount)||!p.amount||!cents(p.zhanna)||!cents(p.kanshai)||!cents(p.warehouse)||
       p.zhanna+p.kanshai!==p.amount||Math.abs(p.zhanna-split60(p.amount))>1||
       p.ads!==w.ads||p.other!==w.other||p.kaspi!==(pair?0:weeklyRow(w).kaspi)||
       p.warehouse!==w.installments[0].warehouse||new Date(p.at).toISOString()!==p.at)
      throw Error('Изменена сумма расчёта');
    for(const k of ['wbBank','ozBank']){
      if(p[k]!==null&&p[k]!==w[k]||previous?.[k]!=null&&p[k]!==previous[k])throw Error('Изменена выплата');
    }
    paid+=p.amount;
    const bank=(p.wbBank??0)+(p.ozBank??0)+p.kaspi;
    if(paid!==bank-weeklyTax(bank)-p.ads-p.other-(pair?0:p.warehouse))throw Error('Повторный расчёт');
    previous=p;
  }
  if(previous.scope==='wb-oz'&&!!w.payment!==(weeklyRow(w).kaspi===0))throw Error('Проверьте статус Kaspi');
  if(w.payment&&(paid!==w.partner||previous.at!==w.payment.at||weeklyRow(w).pending||
     previous.wbBank!==w.wbBank||previous.ozBank!==w.ozBank))throw Error('Неверный итог закрытия');
  if(!w.payment&&previous.scope!=='wb-oz'&&previous.wbBank!==null&&previous.ozBank!==null)throw Error('Утрачена отметка');
}
function checkWeeks(b){
  if(!Number.isSafeInteger(b.revision)||b.revision<1||!valid(b.bankThrough)||!Array.isArray(b.weekly)||!b.weekly.length||!Array.isArray(b.warehouse)||!b.warehouse.length)throw Error();
  let cursor=b.weekly[0].start;
  const documents=new Set();
  for(const w of b.weekly){
    if(w.start!==cursor||!valid(w.start)||!valid(w.end)||new Date(w.start).getUTCDay()!==1||
       Date.parse(w.end)-Date.parse(w.start)!==6*86400000||w.end>b.bankThrough)throw Error('Неверные даты');
    cursor=next(w.end);
    for(const key of ['wb','oz','sales','fees','delivery','refunds','ff','ads','other'])if(!cents(w[key]))throw Error(key);
    if(w.partner!==null&&!cents(w.partner))throw Error('Сумма партнёрам');
    for(const k of ['wb','oz']){
      const value=w[k+'Bank'],dates=w[k+'Dates'];
      if(!Array.isArray(dates)||dates.some(d=>!valid(d)||d>b.bankThrough||d<w.start)||
         (value===null?dates.length!==0:!cents(value)||(value>0&&!dates.length)))throw Error('Платёж');
    }
    if(w.wbDocs!==undefined){
      if(!Array.isArray(w.wbDocs)||w.wbDocs.length!==w.wbDates.length)throw Error('Документы WB');
      for(const id of w.wbDocs){
        if(typeof id!=='string'||!id.trim()||documents.has('wb:'+id))throw Error('Повтор документа WB');
        documents.add('wb:'+id);
      }
    }
    if(!Array.isArray(w.docs)||w.docs.length!==w.ozDates.length)throw Error('Документы');
    for(const id of w.docs){
      if(typeof id!=='string'||!/^\d+$/.test(id)||documents.has(id))throw Error('Повтор документа');
      documents.add(id);
    }
    verifyInstallments(w);
    if(w.payment!==null&&(w.payment.amount!==w.partner||
      new Date(w.payment.at).toISOString()!==w.payment.at||w.payment.snapshot!==JSON.stringify({...w,payment:null})))throw Error('Изменена закрытая неделя');
  }
  if(b.warehouseOpening!==undefined){
    const initial=b.warehouseOpening;
    if(!valid(initial.through)||!b.weekly.some(w=>w.end===initial.through)||
       !Array.isArray(initial.amounts)||!initial.amounts.length||
       !initial.amounts.every(v=>cents(v)&&v>0))throw Error('Проверьте оплату 353 за период');
  }
  const months=new Set();
  for(const x of b.warehouse){
    if(!valid(x.through)||!valid(x.month+'-01')||x.through.slice(0,7)!==x.month||months.has(x.month)||
      ![x.total,x.recorded,x.paid,x.inPeriod].every(cents)||x.inPeriod>x.total)throw Error('Услуги 353');
    if(b.warehouseOpening&&x.through<=b.warehouseOpening.through&&x.paid!==0)throw Error('Повторная оплата 353');
    months.add(x.month);
  }
  if(sumBy(b.warehouse,x=>x.inPeriod)!==sumBy(b.weekly,w=>w.ff))throw Error('Не сошлись начисления 353');
  weeklySummary(b);
  return b;
}

function verify(book) {
  if(isWeekly(book))return checkWeeks(book);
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
if(typeof module!=='undefined'&&module.exports){module.exports={verify,compute,parseCost,weeklySummary,closeWeek,settlePair};return}
let file=null,book=null,raw='',index=0,dirty=false,writing=false,stale=false,invalid=false;
const current=()=>book.reports?.[index];
const editable=()=>!!file&&!stale&&!isWeekly(book)&&!current().payment;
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
let onlyOpen=true,closing=null;
const weekWrite=()=>!!file&&!stale&&isWeekly(book);
const amountCell=(k,i,v,label,enabled)=>enabled?
  '<input type="text" inputmode="decimal" data-idx="'+i+'" data-field="'+k+'" aria-label="'+label+'" value="'+(v===null?'':money(v))+'" placeholder="—">':
  v===null?'—':money(v);
function grid(target,headers,rows){
  const head=headers.split('|');
  el(target).innerHTML='<thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(({values,paid})=>'<tr'+(paid?' class="closed-week"':'')+'>'+values.map((v,i)=>'<td data-label="'+head[i]+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody>';
}
function marketCell(bank,accrued){
  const actual=bank===null?'<span class="pending">Ожидается</span>':'<b>'+money(bank)+'</b>';
  return actual+'<small class="week-date">'+money(accrued)+'</small>';
}
let selectedWeek='';
const tabs=Array.from(el('weeklyData').querySelectorAll('[data-view]'));
function switchView(id){
  for(const tab of tabs){
    const active=tab.dataset.view===id;
    tab.setAttribute('aria-pressed',String(active));
    el(tab.dataset.view).hidden=!active;
  }
}
function pickWeek(start){
  if(dirty||writing)return;
  selectedWeek=start;

  switchView('weeksView');
  renderWeekly(true);
  el('weekChoice').scrollIntoView({block:'center'});
}
el('weeklyData').addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if(!btn||dirty||writing)return;
  if(btn.dataset.cost||btn.dataset.close)return weekAction(btn.dataset.cost||btn.dataset.close,!!btn.dataset.cost);
  if(btn.dataset.week)return pickWeek(btn.dataset.week);
  if(btn.dataset.go==='weeksView'){onlyOpen=true;return pickWeek('')}
  const id=btn.dataset.view||btn.dataset.go;
  if(id){switchView(id);el('weeklyDates').scrollIntoView({block:'start'})}
});
el('weekChoice').onchange=e=>pickWeek(e.target.value);
el('showAll').onclick=()=>{onlyOpen=false;pickWeek('')};
const stepWeek=delta=>{
  const list=book.weekly,i=list.findIndex(w=>w.start===selectedWeek);
  pickWeek(list[i<0?list.length-1:i+delta].start);
};
el('prevWeek').onclick=()=>stepWeek(-1);
el('nextWeek').onclick=()=>stepWeek(1);
function markets(target,weeks){
  const sum=k=>sumBy(weeks,w=>w[k]??0);
  const row=(name,a,b,c,total)=>({values:[name,...[a,b,c,total].map(v=>v===null?'—':money(v))]});
  const matched=k=>weeks.filter(w=>w[k+'Bank']!==null);
  const received=k=>matched(k).length?sum(k+'Bank'):null;
  const pending=k=>sumBy(weeks,w=>w[k+'Bank']===null?w[k]:0);
  const diff=k=>matched(k).length?sumBy(matched(k),w=>w[k+'Bank']-w[k]):null;
  grid(target,'Показатель|Wildberries|Ozon|Kaspi|Итого',[
    row('По отчётам',sum('wb'),sum('oz'),sum('kaspi'),sum('accrual')),
    row('По банку',received('wb'),received('oz'),sum('kaspi'),sum('bank')),
    row('Ожидается',pending('wb'),pending('oz'),null,sum('pending')),
    row('Банк − отчёт',diff('wb'),diff('oz'),null,diff('wb')===null&&diff('oz')===null?null:(diff('wb')??0)+(diff('oz')??0))
  ]);
}
function splitHTML(row){
  return '<span>Жанна · 60%<b>'+money(row.zhanna)+' ₸</b></span><span>Каншай · 40%<b>'+money(row.kanshai)+' ₸</b></span>';
}
function actions(w){
  if(w.payment)return '<span class="ok">✓ Рассчитались</span><small class="week-date">'+new Date(w.payment.at).toLocaleDateString('ru-RU',{timeZone:'Asia/Almaty'})+'</small>';
  const costs=lockedCosts(w)?'':'<button data-cost="'+w.start+'">Расходы</button> ';
  const ready=w.payable>0&&w.payable===w.remaining;
  const status=ready?(kaspiOnly(w)?'Рассчитался за Kaspi':'Рассчитался'):w.pending&&!w.left?'Ждём выплату':'Нет к выплате';
  return (kaspiOnly(w)?'<small class="ok">✓ WB и Ozon · остался Kaspi</small> ':'')+costs+'<button class="primary" data-close="'+w.start+'" '+(ready?'':'disabled')+'>'+status+'</button>';
}
function overviewCards(s){
  return stat('Осталось распределить',s.due,'Получено за вычетом расходов и расчётов',true)+
    stat('Жанна · 60%',s.zhanna,'К выплате сейчас')+
    stat('Каншай · 40%',s.kanshai,'К выплате сейчас')+
    stat('Ждём от площадок',s.pending,'До налога · в доли не входит');
}
function renderSummary(s,full,mismatch){
  const sum=k=>sumBy(s.outstanding,w=>w[k]??0);
  el('cashOverview').innerHTML=overviewCards(s);
  el('cashMath').innerHTML=item('Поступило без закрытых расчётов',sum('bank'))+item('Налог 3%',-sum('tax'))+
    item('Реклама и прочие',-sum('ads')-sum('other'))+item('Оплата 353 в остатке',-sum('used353')-s.unassigned)+item(s.balance<0?'Дефицит':'К распределению',s.balance);
  el('withPending').textContent=invalid?'':'Ожидаемые деньги учитываются только после сверки с банком.';
  el('warehouseLink').textContent=(s.unpaid>=0?'Долг 353 · ':'Аванс 353 · ')+money(Math.abs(s.unpaid))+' ₸'+(mismatch?' · сверить →':' →');
  el('splitOverview').innerHTML='<span>Уже распределено<b>'+money(s.settled)+' ₸</b></span>';
  const pair=s.weeks.filter(w=>w.installments?.[0]?.scope==='wb-oz');
  const last=pair.at(-1);
  const pairStatus=last?'✓ WB и Ozon по '+stamp(last.end)+' включительно · '+s.weeks.filter(kaspiOnly).length+' нед. только Kaspi. ':'';
  el('partnerProgress').textContent=pairStatus+'Закрыто '+(s.weeks.length-s.open.length)+' из '+s.weeks.length+' нед. · закрытые суммы исключены из остатка';
  if(!full)return;
  markets('marketOverview',s.outstanding);
  const max=Math.max(1,...s.outstanding.map(w=>(w.wbBank??0)+(w.ozBank??0)+Math.max(0,w.kaspi)));
  const bar=(k,v)=>v>0?'<i class="dot-'+k+'" style="width:'+100*v/max+'%"></i>':'';
  el('trend').innerHTML=[...s.outstanding].reverse().map(w=>
    '<button class="period" data-week="'+w.start+'" aria-label="Детали за '+title(w)+'"><span>'+mm(w.start)+' – '+mm(w.end)+'</span>'+
    '<span class="bar">'+bar('wb',w.wbBank)+bar('oz',w.ozBank)+bar('k',w.kaspi)+'</span><b>'+money(w.bank)+'</b>'+
    (w.pending?'<small class="wait">Ждём выплату</small>':'<small>Поступило</small>')+'</button>').join('');
}
function renderDetail(s,full){
  const i=s.weeks.findIndex(w=>w.start===selectedWeek),w=s.weeks[i];
  if(full){
    el('weekChoice').replaceChildren(new Option('Все недели',''),...[...s.weeks].reverse().map(r=>new Option(title(r),r.start)));
    el('weekChoice').value=selectedWeek=w?w.start:'';
  }
  const frozen=writing||dirty;
  el('weekChoice').disabled=frozen;
  el('prevWeek').disabled=frozen||i===0;
  el('nextWeek').disabled=frozen||!w||i===s.weeks.length-1;
  el('showAll').disabled=frozen||(!w&&!onlyOpen);
  for(const b of el('weeklyData').querySelectorAll('[data-view],[data-week],[data-go]'))b.disabled=frozen;
  el('weekDetails').hidden=!w;
  el('weekHint').hidden=!!w&&!frozen;
  el('weekHint').textContent=frozen?'Сохраните изменения перед переходом.':'Выберите неделю или нажмите на даты в таблице.';
  if(!w)return;
  markets('oneMarket',[w]);
  const dates=(k,label)=>label+' — '+(w[k+'Bank']===null?'ожидается':w[k+'Dates'].map((d,j)=>stamp(d)+(k==='oz'?' № '+w.docs[j]:w.wbDocs?' № '+w.wbDocs[j]:'')).join(', ')||'нет выплат');
  el('transferInfo').textContent=dates('wb','Wildberries')+' · '+dates('oz','Ozon')+'. Разница только по найденным переводам.';
  el('oneKaspi').innerHTML=item('Продажи Kaspi',w.sales)+item('Комиссии',-w.fees)+item('Доставка',-w.delivery)+
    item('Возвраты',-w.refunds)+item('Kaspi после удержаний',w.kaspi);
  el('oneCash').innerHTML=item('Получено за неделю',w.bank)+item('Налог 3%',-w.tax)+item('Реклама',-w.ads)+
    item('Прочие',-w.other)+item('Оплачено 353 · доля недели',-w.used353)+item('Уже распределено',-w.settled)+item('Остаток недели',w.left);
  el('oneSplit').innerHTML=w.payment?'':splitHTML(w);
  el('oneActions').innerHTML=actions(w);
  el('oneHistory').innerHTML=(w.installments??[]).map(p=>'<p>✓ '+(p.scope==='wb-oz'?'WB и Ozon · ':w.installments[0].scope==='wb-oz'?'Kaspi · ':'')+new Date(p.at).toLocaleDateString('ru-RU',{timeZone:'Asia/Almaty'})+
    ' · Жанна '+money(p.zhanna)+' ₸ · Каншай '+money(p.kanshai)+' ₸</p>').join('');
  el('oneStatus').textContent=(w.payment?'✓ Неделя закрыта. ':w.pending?'Ждём ещё '+money(w.pending)+' ₸ до налога. ':'')+
    'Начислено 353 за неделю '+money(w.ff)+' ₸. В долях учтены только оплаченные услуги.';
}
function renderWeekly(full){
  const s=weeklySummary(book),writable=weekWrite(),last=s.weeks.at(-1);
  const busy=writing||!writable;
  if(full&&!s.weeks.some(w=>w.start===selectedWeek))selectedWeek='';
  const shown=selectedWeek?s.weeks.filter(w=>w.start===selectedWeek):onlyOpen?s.open:s.weeks;
  el('weeklyDates').textContent=stamp(s.weeks[0].start)+' — '+stamp(last.end)+' · выписка по '+stamp(book.bankThrough);
  el('weeklyStatus').textContent='Закрыто '+(s.weeks.length-s.open.length)+' из '+s.weeks.length+' недель. Следующая с '+stamp(next(last.end))+'.';
  el('weeklyTotals').innerHTML=overviewCards(s);
  el('onlyOpen').setAttribute('aria-pressed',String(onlyOpen));
  el('onlyOpen').textContent=onlyOpen?'Показать и закрытые':'Только незакрытые';
  el('onlyOpen').disabled=writing||dirty;
  const canPair=s.weeks.filter(w=>!w.payment&&!w.installments&&w.wbBank!=null&&w.ozBank!=null);
  el('pairTools').hidden=!writable||!canPair.length;
  if(full)el('pairEnd').replaceChildren(new Option('Выберите воскресенье',''),...canPair.map(w=>new Option(stamp(w.end),w.end)));
  el('pairEnd').disabled=el('pairPreview').disabled=busy||dirty;
  el('weeklyHelp').textContent=writable?'Нажмите «Расходы», введите суммы и сохраните. После выплаты обеих долей нажмите «Рассчитался».':
    'При первом нажатии «Расходы» или «Рассчитался» выберите «Журнал Ecovelle.json» и разрешите запись в Chrome.';
  el('allocationNote').textContent='Учтённые переводы 353 распределяются пропорционально поступлениям Kaspi. Начисления до оплаты не вычитаются. Суммы долей округляются до тиына с сохранением общего итога.';
  const month=x=>x.month.slice(5)+'.'+x.month.slice(0,4);
  if(full){
    const lines=shown.map(w=>{
      const span=mm(w.start)+' – '+mm(w.end);
      const r=w.payment?w:w.outstanding;
      return {paid:!!w.payment,values:['<button class="jump" data-week="'+w.start+'">'+span+'</button>',
        kaspiOnly(w)?'<span class="ok">✓ Выплачено</span>':marketCell(r.wbBank,r.wb),
        kaspiOnly(w)?'<span class="ok">✓ Выплачено</span>':marketCell(r.ozBank,r.oz),marketCell(r.kaspi,r.kaspi),
        marketCell(r.bank,r.accrual),money(r.tax),money(r.ads),money(r.other),money(r.used353),
        '<b>'+money(w.left)+'</b>',money(w.zhanna),money(w.kanshai),actions(w)]};
    });
    grid('weekPayments','Неделя|Wildberries|Ozon|Kaspi|Итого|Налог 3%|Реклама|Прочие|353|Остаток|Жанна 60%|Каншай 40%|Расчёт',lines);
    const initial=book.warehouseOpening;
    el('ffOpening').hidden=!initial;
    el('ffOpening').textContent=initial?'По вашим данным по '+stamp(initial.through)+' включительно оплачено '+initial.amounts.map(money).join(' + ')+' = '+money(s.opening)+' ₸ без разбивки по месяцам. Не вносите эти переводы ещё раз.':'';
    grid('ffMonths','Месяц|Услуги в отчёте|Всего начислено 353|Оплачено в кабинете|'+(initial?'Новые переводы с '+stamp(next(initial.through)):'Ваши переводы'),
      book.warehouse.map((x,i)=>({values:[month(x)+'<small class="week-date">по '+mm(x.through)+'</small>',money(x.inPeriod),money(x.total),money(x.recorded),
        initial&&(x.through<=initial.through||last.end<=initial.through)||x.month>last.end.slice(0,7)?'—':amountCell('paid',i,x.paid,'Переведено 353 за '+month(x),writable)]})));
    const dateLine=dates=>'<small class="week-date">'+dates.map(mm).join(' · ')+'</small>';
    grid('bankWeeks','Неделя|WB отчёт|WB банк|Ozon отчёт|Ozon банк|Kaspi нетто|353 начислено|3% по банку|Разница',
      s.weeks.map(w=>({values:[mm(w.start)+' – '+mm(w.end),money(w.wb),w.wbBank===null?'—':money(w.wbBank)+dateLine(w.wbDates),money(w.oz),w.ozBank===null?'—':money(w.ozBank)+dateLine(w.ozDates),money(w.kaspi),money(w.ff),money(w.tax),w.pending?'Частично':money(w.bank-w.accrual)]})));
    el('bankEnd').innerHTML=item('WB · разница',sumBy(s.weeks,w=>w.wbBank===null?0:w.wbBank-w.wb))+
      item('Ozon · разница',sumBy(s.weeks,w=>w.ozBank===null?0:w.ozBank-w.oz))+
      item('Kaspi после удержаний',s.kaspi)+item('Подтверждено до расходов и 3%',sumBy(s.weeks,w=>w.bank));
  }
  const col=k=>sumBy(s.outstanding,w=>w[k]??0);
  const totalCells=['Осталось',marketCell(col('wbBank'),col('wb')),marketCell(col('ozBank'),col('oz')),
    marketCell(col('kaspi'),col('kaspi')),marketCell(col('bank'),col('accrual')),money(col('tax')),
    money(col('ads')),money(col('other')),money(col('used353')+s.unassigned),money(s.balance),money(s.zhanna),money(s.kanshai),s.open.length+' нед.'];
  const table=el('weekPayments'),foot=table.tFoot||table.createTFoot();
  foot.innerHTML=invalid||selectedWeek?'':'<tr>'+totalCells.map((v,i)=>'<td data-label="'+table.tHead.rows[0].cells[i].textContent+'">'+v+'</td>').join('')+'</tr>';
  const charged=sumBy(book.warehouse,x=>x.total);
  const allPaid=s.opening+sumBy(book.warehouse,x=>x.paid);
  const mismatch=book.warehouseOpening?allPaid!==sumBy(book.warehouse,x=>x.recorded):book.warehouse.some(x=>x.paid!==x.recorded);
  renderSummary(s,full,mismatch);
  renderDetail(s,full);
  for(const button of el('weeklyData').querySelectorAll('[data-close],[data-cost]')){
    if(writing||dirty||stale)button.disabled=true;
  }
  el('ffStatus').className=mismatch?'pending':'ok';
  el('ffStatus').textContent=mismatch?'Платежи требуют сверки':'Суммы совпадают';
  el('ffFlow').innerHTML='<div>'+item('Kaspi после удержаний',s.kaspi)+item('Уже переведено 353',-s.paid)+
   item('После переводов до налога',s.kaspi-s.paid)+'</div><div>'+item('Начислено по '+stamp(last.end),s.fees)+item('Не оплачено на '+stamp(last.end),s.unpaid)+item('Начислено после отчёта',charged-s.fees)+
   item('К оплате на '+stamp(book.warehouse.at(-1).through),charged-allPaid)+'</div>';
  el('ffWarn').textContent=(mismatch?'В кабинете и ваших записях разные суммы. Сверьте переводы со складом до повторной оплаты. ':'')+
    'Данные кабинета по '+stamp(book.warehouse.at(-1).through)+'. Учитываются только подтверждённые вами переводы. Начисления сами по себе не уменьшают остаток.';
  if(invalid)for(const n of el('weeklyData').querySelectorAll('#weeklyTotals strong,#ffFlow b,#cashOverview strong,#cashMath b'))n.textContent='—';
  el('weekSaved').textContent=invalid?'Исправьте суммы':writing?'Сохраняю…':dirty?'Есть несохранённые изменения':writable?'Сохранено':'Только просмотр';
  for(const id of ['storeWeeks','saveWarehouse']){
    el(id).disabled=busy||invalid||!dirty;el(id).hidden=!writable;
  }
  for(const input of el('weeklyData').querySelectorAll('input[type=text]'))input.disabled=busy;
  el('attach').disabled=writing||(dirty&&!stale);
  el('syncBook').disabled=writing;
  for(const id of ['xlsx','shortReport','backupJSON']){
    el(id).hidden=false;el(id).disabled=writing||invalid||dirty||stale;
  }
  el('syncTools').hidden=!cloud||stale;
  el('fcsv').disabled=writing||invalid||dirty||stale;
}
function readWeeklyInputs(){
  if(!weekWrite()||writing)return;
  dirty=true;invalid=false;
  for(const input of el('weeklyData').querySelectorAll('input[data-field]')){
    const k=input.dataset.field;
    const v=parseCost(input.value);
    const target=book.warehouse[Number(input.dataset.idx)];
    const bad=v===null||!cents(v)||(k==='paid'&&!input.value.trim());
    input.setAttribute('aria-invalid',String(bad));
    if(bad)invalid=true;
    else target[k]=v;
  }
  renderWeekly(false);
}
function weekCSV(){
  const s=weeklySummary(book);
  const rows=s.weeks.map(w=>[w.start,w.end,w.wb,w.wbBank,w.oz,w.ozBank,w.kaspi,w.accrual,w.bank,w.ff,w.ads,w.other,w.tax,w.actual,w.result,w.used353,w.settled,w.left,w.zhanna,w.kanshai,w.payment?'Да':kaspiOnly(w)?'Оплачены WB и Ozon':w.installments?'Частично':'Нет',w.payment?.at||'']);
  return [['Начало','Конец','WB','WB банк','Ozon','Ozon банк','Kaspi нетто','Итого начислено','Итого по банку','353 начислено (справочно)','Реклама','Прочие','3% банк','По банку до переводов 353','По начислениям до переводов 353','Оплачено 353','Распределено','Остаток','Жанна 60%','Каншай 40%','Расчёт закрыт','Отметка UTC'],...rows.map(row=>row.map(v=>typeof v==='number'?(v/100).toFixed(2).replace('.',','):v??'')),[],
    ['Начислено 353',money(s.fees)],['Фактически оплачено 353',money(s.paid)],
    ['Осталось оплатить 353 (справочно)',money(s.unpaid)],
    ['Всего получено после расходов',money(s.actual)],['Уже распределено',money(s.settled)],['Осталось распределить',money(s.due)],['Жанна 60%',money(s.zhanna)],['Каншай 40%',money(s.kanshai)],
    ['Остаток с ожидаемыми выплатами после переводов 353',money(s.result-s.settled)]];
}

function calculate(full){
  if(isWeekly(book))return renderWeekly(full);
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
  el('weeklyData').hidden=!isWeekly(book)||stale;
  if(isWeekly(book)){
    el('financeData').hidden=true;el('emptyLedger').hidden=true;el('fcsv').hidden=false;el('syncBook').hidden=!file;
    return renderWeekly(true);
  }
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
function closures(b){
  const marks={};
  for(const r of isWeekly(b)?b.weekly:b.reports){
    if(r.payment)marks[isWeekly(b)?'week-'+r.start:r.id]=r.payment.at;
    for(const [i,p] of (r.installments??[]).entries())marks['part-'+r.start+'-'+i]=p.at;
  }
  return marks;
}
function load(text,handle){
  const candidate=verify(JSON.parse(text));
  if(isWeekly(book)&&(!isWeekly(candidate)||candidate.revision<book.revision))throw Error('old-journal');
  if(isWeekly(candidate)){
    const known=Number(localStorage.getItem('ecovelle-weekly-revision')||0);
    if(candidate.revision<known)throw Error('old-journal');
    const marks=closures(candidate);
    for(const [key,at] of Object.entries(JSON.parse(localStorage.getItem('ecovelle-closed-v1')||'{}'))){
      if((key.startsWith('week-')||key.startsWith('part-'))&&marks[key]!==at)throw Error('old-journal');
    }
  }
  if(handle){
    if(!isWeekly(candidate)&&localStorage.getItem('ecovelle-weekly-active'))throw Error('old-journal');
    const closed=JSON.parse(localStorage.getItem('ecovelle-closed-v1')||'{}');
    for(const [id,at] of Object.entries(closed)){
      if(closures(candidate)[id]!==at)throw Error('old-journal');
    }
    if(isWeekly(candidate)){
      localStorage.setItem('ecovelle-weekly-active','1');
      localStorage.setItem('ecovelle-weekly-revision',String(candidate.revision));
    }
    Object.assign(closed,closures(candidate));
    localStorage.setItem('ecovelle-closed-v1',JSON.stringify(closed));
  }
  book=candidate;raw=text;file=handle;index=(book.reports?.length||1)-1;el('weekDialog').close();
  dirty=stale=invalid=false;
  el('payDialog').close();el('expenseDialog').close();
  draw();
  msg(handle?.cloud?'Общий журнал · версия '+book.revision+' · изменения синхронизируются между устройствами':handle?'Основной журнал подключён. Изменения сохраняются в файл.':'Снимок для просмотра. При первом действии выберите «Журнал Ecovelle.json» и разрешите запись в Chrome.',!handle);
}
function lock(){
  stale=true;el('weekDialog').close();el('expenseDialog').close();el('payDialog').close();draw();
  el('fmessage').scrollIntoView({block:'center'});
  msg(cloud?'Журнал изменился на другом устройстве или пропала связь. Нажмите «Обновить» и проверьте отметку перед повторным действием.':'Файл изменился или стал недоступен. Обновите журнал и проверьте оплату. Повторно не платите.',true);
}
const read=async h=>(await h.getFile()).text();
async function fresh(){
  if(!file||stale)return false;
  try{if(await read(file)===raw)return true}catch{}
  lock();return false;
}
async function persist(paid,start){
  const weekly=isWeekly(book);
  if(!(weekly?weekWrite():editable())||invalid||writing||(paid&&dirty))return;
  writing=true;calculate(false);
  for(const i of el('weekTable').querySelectorAll('input'))i.disabled=true;
  try{
    const withLock=navigator.locks?fn=>navigator.locks.request('ecovelle-ledger-write',fn):fn=>fn();
    await withLock(async()=>{
      if(!await fresh())return;
      const copy=structuredClone(book),r=copy.reports?.[index];
      if(paid&&weekly&&start?.through)settlePair(copy,start.through,new Date().toISOString());
      else if(paid&&weekly)closeWeek(copy,start,new Date().toISOString());
      else if(paid)r.payment={at:new Date().toISOString(),amount:compute(r).total.result,snapshot:JSON.stringify(r.weeks)};
      copy.revision++;
      const text=JSON.stringify(verify(copy),null,2);
      const out=await file.createWritable({mode:'exclusive'});
      try{
        if(await read(file)!==raw)throw Error();
        await out.write(text);await out.close();
      }catch(e){await out.abort().catch(()=>{});throw e}
      if(await read(file)!==text)throw Error();
      raw=text;book=copy;dirty=false;
      if(weekly)localStorage.setItem('ecovelle-weekly-revision',String(book.revision));
      if(paid&&weekly){onlyOpen=true;selectedWeek='';switchView('summaryView');window.scrollTo(0,0)}
      if(paid){
        const closed=JSON.parse(localStorage.getItem('ecovelle-closed-v1')||'{}');
        Object.assign(closed,closures(copy));
        localStorage.setItem('ecovelle-closed-v1',JSON.stringify(closed));
      }
      msg(paid?(weekly?'Расчёт сохранён. Выплаченная сумма исключена из остатка.':'Оплата отмечена. Этот отчёт закрыт.'):'Изменения сохранены в журнале.');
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
el('onlyOpen').onclick=()=>{selectedWeek='';onlyOpen=!onlyOpen;renderWeekly(true)};
el('weeklyData').oninput=e=>{if(e.target.matches('input[data-field]'))readWeeklyInputs()};
el('storeWeeks').onclick=el('saveWarehouse').onclick=()=>persist(false);
let expenseStart='',rememberedHandle=null;
function actionMessage(text){
  msg(text,true);el('fmessage').scrollIntoView({block:'center'});
}
async function connect(action=false){
  if(cloud)return false;
  if(!window.showOpenFilePicker){
    if(action)actionMessage('Для записи откройте «Утро — Финансы.html» в Chrome на Mac и выберите «Журнал Ecovelle.json».');
    else el('readBook').click();
    return false;
  }
  try{
    const h=(action&&rememberedHandle)||(await showOpenFilePicker({types:[{description:'Журнал Ecovelle.json',accept:{'application/json':['.json']}}],multiple:false}))[0];
    if(h.name!=='Журнал Ecovelle.json')throw Error();
    if(await h.requestPermission({mode:'readwrite'})!=='granted'){
      actionMessage('Запись не разрешена. Откройте основной журнал с правом записи. Изменений нет.');return false;
    }
    const text=await read(h);
    if(isWeekly(book)&&JSON.parse(text).revision<book.revision)throw Error('old-journal');
    load(text,h);
    rememberedHandle=h;
    handleDB(h).catch(()=>{});
    return true;
  }catch(e){
    rememberedHandle=null;
    actionMessage(e.message==='old-journal'?'Выбранная копия устарела. Откройте основной журнал.':
      'Выберите «Журнал Ecovelle.json» в папке «Финансы Ecovelle» и разрешите запись. Изменений нет.');
    return false;
  }
}
el('attach').onclick=()=>connect();
async function weekAction(start,costs){
  if(cloud&&!weekWrite())return;
  if(!weekWrite()&&!await connect(true))return;
  if(!weekWrite()||dirty||writing||!await fresh()||dirty||writing||!weekWrite())return;
  const s=weeklySummary(book),w=s.weeks.find(r=>r.start===start);
  if(!w||w.payment){actionMessage('Неделя уже закрыта или отсутствует. Проверьте основной журнал.');return}
  if(costs){
    if(lockedCosts(w)){actionMessage('За эту неделю уже был расчёт. Расходы зафиксированы.');return}
    expenseStart=start;
    el('costWeek').textContent=title(w);
    el('adCost').value=w.ads?money(w.ads):'';
    el('otherCost').value=w.other?money(w.other):'';
    previewCosts();
    el('expenseDialog').showModal();return;
  }
  if(!w.payable||w.payable!==w.remaining){actionMessage('Нет доступной суммы для полного расчёта. Проверьте расходы.');return}
  closing=start;
  const r=w.outstanding;
  el('confirmWeek').textContent=title(w)+(kaspiOnly(w)?' · только Kaspi':w.installments?' · доплата по новым поступлениям':'');
  el('confirmMarkets').innerHTML=[['Wildberries',r.wbBank],['Ozon',r.ozBank],['Kaspi',r.kaspi],['Итого поступило',r.bank],
    ['Налог 3%',-r.tax],['Реклама',-r.ads],['Прочие расходы',-r.other],['Услуги 353 · оплачено',-r.used353],['Распределено за этот расчёт',w.payable]]
    .map(([k,v])=>v===null?'<div class="item"><span>'+k+'</span><b>Ожидается</b></div>':item(k,v)).join('')+
    '<div class="split">'+splitHTML(w)+'</div>';
  el('settleNote').textContent=(w.pending?'Ещё ждём '+money(w.pending)+' ₸. Позже к распределению попадёт только доплата. ':'')+
    'После отметки останется '+money(s.balance-w.payable)+' ₸. Подтвердите, если обе доли выплачены. Расходы будут зафиксированы.';
  el('weekDialog').showModal();
}
function previewCosts(){
  const ads=parseCost(el('adCost').value),other=parseCost(el('otherCost').value);
  const ok=cents(ads)&&cents(other);
  el('saveCost').disabled=!ok;
  if(!ok){el('costPreview').textContent='Укажите суммы от нуля, максимум два знака после запятой.';return}
  const copy=structuredClone(book),w=copy.weekly.find(r=>r.start===expenseStart);
  Object.assign(w,{ads,other});
  const s=weeklySummary(copy),row=s.weeks.find(r=>r.start===expenseStart);
  el('costPreview').innerHTML=item('Остаток недели',row.left)+'<div class="split">'+splitHTML(row)+'</div>'+
    (row.left<0?'<p class="error">Расходы превышают поступления недели. Разница уменьшит общий остаток.</p>':'');
  return {ads,other};
}
el('expenseForm').oninput=previewCosts;
el('cancelCost').onclick=()=>el('expenseDialog').close();
el('expenseForm').onsubmit=async e=>{
  e.preventDefault();
  if(!el('expenseDialog').open||writing||!weekWrite())return;
  const costs=previewCosts(),w=book.weekly.find(r=>r.start===expenseStart);
  if(!costs||!w||lockedCosts(w))return;
  el('expenseDialog').close();
  Object.assign(w,costs);dirty=true;
  await persist(false);
};
el('pairPreview').onclick=()=>{
  const through=el('pairEnd').value;
  if(!through||!weekWrite()||dirty||writing||invalid)return actionMessage('Выберите последнюю неделю расчёта.');
  try{
    const {rows,gross,tax,costs,paid,after}=settlePair(structuredClone(book),through,new Date().toISOString());
    el('confirmWeek').textContent='Только Wildberries и Ozon · '+stamp(rows[0].start)+' – '+stamp(through)+' включительно · недель '+rows.length;
    el('confirmMarkets').innerHTML=item('Wildberries',sumBy(rows,w=>w.wbBank))+item('Ozon',sumBy(rows,w=>w.ozBank))+
      item('Поступило по банку',gross)+item('Налог 3%',-tax)+item('Реклама и прочие',-costs)+
      item('Уже выплачено партнёрам',paid)+item('Останется распределить',after.due);
    el('settleNote').textContent='Kaspi остаётся открытым. Оплата 353 учтена в остатке Kaspi. Подтвердите только уже выполненные расчёты. Переводов денег не будет.';
    closing={through};el('weekDialog').showModal();
  }catch(e){actionMessage(e.message)}
};
el('noWeek').onclick=()=>{closing=null;el('weekDialog').close()};
el('yesWeek').onclick=()=>{
  if(!closing||!el('weekDialog').open)return;
  const start=closing;closing=null;el('weekDialog').close();persist(true,start);
};
el('readBook').onchange=async e=>{
  try{load(await e.target.files[0].text(),null)}catch{msg('Неверный формат журнала.',true)}
};
el('syncBook').onclick=async()=>{
  if(dirty&&!confirm('Открыть последнюю сохранённую версию и отменить несохранённый ввод?'))return;
  if(cloud)return reloadCloud(true);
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
  const weekly=isWeekly(book),r=current();
  const {rows,total}=weekly?{}:compute(r);
  const csv=weekly?weekCSV():[['Период отчёта',title(r)],['Оплата',r.payment?'Отмечено '+r.payment.at:file?'Нет отметки':'Проверить в журнале'],Object.values(columns),
    ...rows.concat(total).map(w=>keys.map(k=>k==='period'?w[k]:(w[k]/100).toFixed(2).replace('.',',')))];
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff'+csv.map(x=>x.join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download='Ecovelle_'+(weekly?'weekly-'+book.bankThrough:r.id)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
// WEEKLY_IMPORT
const sessionProof='__UTRO_SESSION__';
const cloud=location.origin==='https://ecovelle.github.io'&&location.pathname.startsWith('/utro/')&&/^[a-f0-9]{64}$/.test(sessionProof)
  ?financeStore(sessionProof,'__UTRO_PRIVATE__','__UTRO_PUBLIC__'):null;
let syncing=false;
const busyFinance=()=>writing||dirty||el('expenseDialog').open||el('weekDialog').open;
async function reloadCloud(force=false){
  if(!cloud||syncing||writing||(!force&&(busyFinance()||el('finance').hidden)))return;
  syncing=true;
  const initial=raw;
  try{
    if(!file)msg('Подключаю общий журнал…');
    const text=await read(cloud);
    if(!writing&&initial===raw&&(force||!busyFinance())&&(!file||stale||text!==raw||force))load(text,cloud);
  }catch(e){
    if(!writing&&!busyFinance()){
      stale=true;el('weeklyData').hidden=true;el('syncBook').hidden=false;el('emptyLedger').hidden=true;
      msg(e.message==='sync-401'?'Войдите в «Утро» заново.':'Не удалось проверить актуальную версию журнала. Нажмите «Обновить». Не повторяйте выплату до сверки.',true);
    }
  }finally{syncing=false}
}
function downloadBlob(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
for(const id of ['shortReport','xlsx','backupJSON'])el(id).onclick=async()=>{
  if(!isWeekly(book)||dirty||writing||stale||file&&!await fresh())return;
  const s=weeklySummary(verify(book)),name='Ecovelle_'+s.weeks[0].start+'_'+s.weeks.at(-1).end+'_v'+book.revision;
  if(id==='xlsx')downloadBlob(FinanceExport.excel(book,s),name+'.xlsx');
  if(id==='shortReport')downloadBlob(new Blob([FinanceExport.compact(book,s)],{type:'text/html;charset=utf-8'}),name+'.html');
  if(id==='backupJSON')downloadBlob(new Blob([JSON.stringify(book,null,2)],{type:'application/json'}),name+'.json');
};
el('deltaFile').onchange=async e=>{
  const input=e.target,upload=input.files[0];input.value='';
  if(!upload||!cloud||file!==cloud||busyFinance()||stale)return;
  try{
    const update=JSON.parse(await upload.text()),nextBook=merge(book,update);
    checkEvidence(book,nextBook,update);
    const summary=weeklySummary(nextBook);
    if(!confirm('Добавить недель — '+(nextBook.weekly.length-book.weekly.length)+'. Новых поступлений за прошлые недели — '+(update.receipts?.length||0)+'. Остаток после обновления '+money(summary.due)+' ₸. Сохранить сверку?'))return;
    if(!await fresh()||busyFinance()||stale||book.revision!==update.revision)return;
    writing=true;renderWeekly(false);
    const out=await cloud.createWritable();
    await out.write(JSON.stringify(nextBook));await out.close();
    const saved=await read(cloud);
    writing=false;load(saved,cloud);
  }catch{
    if(writing){writing=false;lock()}
    else actionMessage('Сверка не загружена. Проверьте версию, документы и суммы обновления.');
  }
};

function route(){
  const on=location.hash==='#finance'||!el('sales');
  document.body.classList.toggle('finance-open',on);
  el('finance').hidden=!on;
  if(el('sales')){
    el('sales').hidden=on;
    el('backSales').hidden=false;
    if(on){
      if(!dirty&&!writing)switchView('summaryView');
      window.scrollTo(0,0);
    }
  }
  if(on&&cloud)reloadCloud();
  else if(on&&file&&!writing)fresh();
}
window.addEventListener('hashchange',route);
window.addEventListener('beforeunload',e=>{if(dirty||writing){e.preventDefault();e.returnValue=''}});
window.addEventListener('focus',()=>{if(cloud)reloadCloud();else if(file&&!writing)fresh()});
window.addEventListener('pageshow',()=>{if(cloud)reloadCloud();else if(file&&!writing)fresh()});
window.financeBusy=busyFinance;
if(cloud){
  el('attach').hidden=true;el('emptyLedger').hidden=true;el('fcsv').textContent='CSV';
  el('syncBook').hidden=false;
  setInterval(()=>{if(!document.hidden)reloadCloud()},45000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)reloadCloud()});
}
route();
if(el('snapshot')){
  try{load(el('snapshot').textContent,null)}
  catch{msg('Снимок устарел или недоступен. Откройте «Журнал Ecovelle.json», чтобы увидеть актуальный остаток.',true)}
}
if(!cloud)handleDB().then(async h=>{
  if(h&&!file)rememberedHandle=h;
  if(h&&!file&&(await h.queryPermission({mode:'readwrite'}))==='granted'&&!file){
    const text=await read(h);
    if(!file&&(!isWeekly(book)||isWeekly(JSON.parse(text))))load(text,h);
  }
}).catch(()=>{});
})();
