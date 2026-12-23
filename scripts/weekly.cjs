// Local-only import of reconciled marketplace data. Owner fields never come from the import.
const fs=require('node:fs'),path=require('node:path');
const {verify}=require('../agent/finance.js');
function merge(book,update){
  verify(book);
  if(book.format!=='ecovelle-ledger-2'||book.revision!==update.revision||
     update.bankThrough<book.bankThrough)throw Error('Обновите журнал перед импортом');
  const next=structuredClone(book);
  next.bankThrough=update.bankThrough;
  for(const w of update.weekly||[]){
    if(['payment','partner','ads','other','installments'].some(k=>k in w))throw Error('Ручные поля запрещены');
    next.weekly.push({...w,ads:0,other:0,partner:null,payment:null});
  }
  for(const p of update.receipts||[]){
    const w=next.weekly.find(r=>r.start===p.start);
    if(!w||!['wb','oz'].includes(p.market)||w[p.market+'Bank']!==null||p.amount===null)
      throw Error('Неверная или повторная выплата');
    if(w.payment)throw Error('Неделя закрыта. Покажите позднее зачисление отдельно');
    w[p.market+'Bank']=p.amount;w[p.market+'Dates']=p.dates;
    if(p.market==='oz')w.docs=p.docs;
  }
  const months=new Set();
  for(const m of update.warehouse||[]){
    if(months.has(m.month))throw Error('Повтор месяца 353');
    months.add(m.month);
    const prev=next.warehouse.find(x=>x.month===m.month);
    if('paid' in m||prev&&m.through<prev.through)throw Error('Проверьте данные 353');
    const row={month:m.month,through:m.through,total:m.total,recorded:m.recorded,inPeriod:m.inPeriod};
    if(prev)Object.assign(prev,row);
    else next.warehouse.push({...row,paid:0});
  }
  next.revision++;
  return verify(next);
}
module.exports={merge};
if(require.main===module){
  const {inspect,checkEvidence}=require('./weekly_checks.cjs');
  const [journal,input,mode,...extra]=process.argv.slice(2);
  const original=fs.readFileSync(journal,'utf8'),book=JSON.parse(original);
  if(!input){console.log(JSON.stringify(inspect(book),null,2));return}
  if(!['--check','--apply'].includes(mode)||extra.length)throw Error('Выберите --check или --apply');
  const update=JSON.parse(fs.readFileSync(input,'utf8')),out=merge(book,update);
  const report=checkEvidence(book,out,update);
  console.log(JSON.stringify(report,null,2));
  if(mode==='--check')return;
  if(JSON.stringify({...out,revision:book.revision})===JSON.stringify(book))throw Error('Нет изменений');
  const dir=path.join(path.dirname(journal),'Архив');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const options={flag:'wx',mode:0o600};
  const temp=journal+'.'+Date.now()+'.new';
  fs.writeFileSync(temp,JSON.stringify(out,null,2),options);
  fs.writeFileSync(path.join(dir,'weekly-before-'+out.revision+'-'+Date.now()+'.bak'),original,options);
  if(fs.readFileSync(journal,'utf8')!==original)throw Error('Журнал изменён. Повторите сверку');
  fs.renameSync(temp,journal);
}
