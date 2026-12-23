// Only reconciled amounts and document references, never full bank statements.
const {verify,weeklySummary}=require('../agent/finance.js');
const day=(iso,n)=>new Date(Date.parse(iso)+86400000*n).toISOString().slice(0,10);
const total=(rows,key)=>rows.reduce((sum,row)=>sum+row[key],0);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Almaty'}).format(new Date());
function inspect(book,asOf=today()){
  if(book.format!=='ecovelle-ledger-2')throw Error('Требуется недельный журнал');
  const s=weeklySummary(verify(book)),last=s.weeks.at(-1);
  const sunday=day(asOf,-(new Date(asOf).getUTCDay()||7));
  const pending=[],reconciliation={};
  for(const k of ['wb','oz']){
    const paid=s.weeks.filter(w=>w[k+'Bank']!==null);
    reconciliation[k]={bank:total(paid,k+'Bank'),matched:total(paid,k),difference:total(paid,k+'Bank')-total(paid,k)};
    for(const w of s.weeks)if(w[k+'Bank']===null&&w[k]){
      pending.push({start:w.start,market:k,amount:w[k],locked:!!w.payment});
    }
  }
  if(total(pending,'amount')!==s.pending||reconciliation.wb.bank+reconciliation.oz.bank+s.kaspi
    -total(s.weeks,'tax')-total(s.weeks,'ads')-total(s.weeks,'other')-s.paid!==s.actual)
    throw Error('Не сходится итог по банку');
  return {unit:'тиын',revision:book.revision,weeks:s.weeks.length,closed:s.weeks.length-s.open.length,
    bankThrough:book.bankThrough,nextStart:day(last.end,1),lastCompleteSunday:sunday,
    statementFrom:[day(last.end,1),book.bankThrough].sort()[0],pending,reconciliation,
    kaspiNet:s.kaspi,bank:total(s.weeks,'bank'),tax:total(s.weeks,'tax'),confirmed353:s.paid,
    charged353:s.fees,recorded353:total(book.warehouse,'recorded'),actual:s.actual,expected:s.result,settled:s.settled,balance:s.balance,due:s.due,zhanna:s.zhanna,kanshai:s.kanshai};
}
function checkEvidence(before,after,update,asOf=today()){
  const plan=inspect(before,asOf);
  if(after.bankThrough>asOf||after.weekly.at(-1).end>plan.lastCompleteSunday)throw Error('Период ещё не завершён');
  if(after.weekly.length>before.weekly.length&&after.warehouse.at(-1).through<after.weekly.at(-1).end)
    throw Error('Нет начислений 353 до конца периода');
  const evidence=update.evidence??[],seen=new Set(),used=new Set();
  const key=(k,doc)=>k+'|'+doc;
  for(const w of before.weekly){
    for(const doc of w.docs)seen.add(key('oz',doc));
    for(const doc of w.wbDocs??[])seen.add(key('wb',doc));
  }
  const prior=new Map(before.weekly.map(w=>[w.start,w]));
  for(const w of after.weekly){
    const prev=prior.get(w.start);
    const entries=k=>evidence.filter(x=>x.market===k&&x.start===w.start);
    if(!prev){
      const controls=entries('kaspi');
      if(controls.length!==1||controls[0].bank!==w.sales-w.fees-w.delivery-w.refunds)
        throw Error('Сверьте нетто Kaspi с выпиской за '+w.start);
      used.add(controls[0]);
      if('wbDocs' in w)throw Error('Номера WB берутся из сверки');
    }
    for(const k of ['wb','oz']){
      if(prev&&prev[k+'Bank']!==null||w[k+'Bank']===null)continue;
      const rows=entries(k);
      if(rows.length!==w[k+'Dates'].length||total(rows,'bank')!==w[k+'Bank']||total(rows,'report')!==w[k])
        throw Error('Не сходятся документы '+k+' за '+w.start);
      rows.forEach((r,i)=>{
        const id=key(k,r.doc);
        if(typeof r.doc!=='string'||!r.doc.trim()||seen.has(id)||r.date!==w[k+'Dates'][i]||k==='oz'&&r.doc!==w.docs[i])
          throw Error('Проверьте дату или повтор документа '+k+' за '+w.start);
        if(!Number.isSafeInteger(r.bank)||r.bank<=0||!Number.isSafeInteger(r.report)||r.report<=0||
          Math.abs(r.bank-r.report)>(k==='oz'?50:0))
          throw Error('Расхождение по выплате '+k+' за '+w.start);
        seen.add(id);used.add(r);
      });
      if(k==='wb')w.wbDocs=rows.map(r=>r.doc);
    }
  }
  if(used.size!==evidence.length)throw Error('Остались несопоставленные операции');
  return inspect(after,asOf);
}
module.exports={inspect,checkEvidence};
