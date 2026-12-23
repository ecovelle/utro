// Offline report snapshots. No third-party scripts or external workbook links.
const FinanceExport=(()=>{
const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=d=>d.split('-').reverse().join('.');
const period=w=>date(w.start)+' – '+date(w.end);
const state=w=>w.payment?'Закрыто':w.installments?.at(-1)?.scope==='wb-oz'?'Остался Kaspi':w.installments?'Частично':w.pending?'Ждём выплату':'Открыто';
const cash=x=>(x/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const sum=(a,k)=>a.reduce((v,r)=>v+(r[k]??0),0);
function sheets(b,s){
 const weeks=s.weeks, total=k=>sum(weeks,k);
 const info=period({start:weeks[0].start,end:weeks.at(-1).end})+' · выписка по '+date(b.bankThrough)+' · версия '+b.revision;
 const money=[
 ['Осталось распределить',s.due],['Жанна · 60%',s.zhanna],['Каншай · 40%',s.kanshai],
 ['Ожидается до налога',s.pending],['Поступило за весь период',total('bank')],
 ['Налог 3%',total('tax')],['Реклама',total('ads')],['Прочие расходы',total('other')],
 ['Переведено 353',s.paid],['После расходов',s.actual],['Уже распределено',s.settled],
 ['Остаток с учётом дефицита',s.balance],['Начислено 353 за период',s.fees],['Долг 353 на конец периода',s.unpaid]
 ];
 const markets=['wb','oz'].map((k,i)=>{
   const matched=weeks.filter(w=>w[k+'Bank']!==null);
   return [i?'Ozon':'Wildberries',total(k),total(k+'Bank'),total(k)-sum(matched,k),matched.length?total(k+'Bank')-sum(matched,k):null];
 });
 markets.push(['Kaspi · нетто',s.kaspi,s.kaspi,null,null]);
 const cols=(name,widths,header,rows,caption=info)=>({name,widths,header,rows,caption});
 return [
  cols('Обзор',[39,24,24,22,22],['Показатель','Сумма, ₸'],[...money,[],['Площадка','Начислено','Банк','Ожидается','Банк − отчёт'],...markets,[],
   ['Kaspi — по детализации Ecovelle. Разница показана только по сопоставленным платежам WB и Ozon.'],
   ['Источник — журнал Ecovelle. Суммы до себестоимости. Ожидаемые выплаты в доли не включены.']]),
  cols('Недели',[29,19,18,18,18,19,16,16,16,16,18,19,19,19,19],
   ['Неделя','Статус','Wildberries','Ozon','Kaspi','Получено','Налог 3%','Реклама','Прочие','Оплата 353','Распределено','Остаток','Жанна 60%','Каншай 40%','Ожидается'],
   weeks.map(w=>[period(w),state(w),w.wbBank,w.ozBank,w.kaspi,w.bank,w.tax,w.ads,w.other,w.used353,w.settled,w.left,w.zhanna,w.kanshai,w.pending])),
  cols('Расчёты',[29,26,21,21,21,25],['Неделя','Отметка · Алматы','Всего','Жанна 60%','Каншай 40%','Площадки'],
   weeks.flatMap(w=>(w.installments??(w.payment?[w.payment]:[])).map(p=>[period(w),new Date(p.at).toLocaleString('ru-RU',{timeZone:'Asia/Almaty'}),p.amount,p.zhanna,p.kanshai,p.scope==='wb-oz'?'WB и Ozon':w.installments?.[0]?.scope==='wb-oz'?'Kaspi':'По поступлениям']))),
  cols('Сверка',[29,18,18,29,18,18,29,18,18,18,18,18],
   ['Неделя','WB отчёт','WB банк','Даты WB','Ozon отчёт','Ozon банк','Даты Ozon','Kaspi продажи','Комиссии','Доставка','Возвраты','Kaspi нетто'],
   weeks.map(w=>[period(w),w.wb,w.wbBank,w.wbDates.map(date).join(', '),w.oz,w.ozBank,w.ozDates.map(date).join(', '),w.sales,w.fees,w.delivery,w.refunds,w.kaspi])),
  cols('Склад 353',[32,21,25,25,25],['Период','Услуги в отчёте','Всего начислено','Оплата в кабинете','Ваши переводы'],
   [...(b.warehouseOpening?[['Ранее по '+date(b.warehouseOpening.through),null,null,null,s.opening]]:[]),
   ...b.warehouse.map(m=>[m.month+' по '+date(m.through),m.inPeriod,m.total,m.recorded,m.paid])])
 ];
}
function compact(b,s){
 const [a,w]=sheets(b,s);
 const cell=v=>typeof v==='number'?cash(v):escape(v??'—');
 const table=(h,rows)=>'<table><thead><tr>'+h.map(t=>'<th>'+cell(t)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(t=>'<td>'+cell(t)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Финансы Ecovelle</title><style>body{font:14px system-ui;color:#183e34;margin:3% auto;padding:0 14px;max-width:1100px}h1{margin-bottom:4px}p{color:#516561}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}article{background:#e8f4ee;border-radius:10px;padding:12px}b{display:block;font-size:1.3em}div{overflow:auto}table{width:100%;border-collapse:collapse;font:inherit;font-variant-numeric:tabular-nums}td,th{white-space:nowrap;border-bottom:1px solid #d6e3df;text-align:right;padding:6px 4px}th{background:#edf1f0}td:first-child,th:first-child{text-align:left}tr{break-inside:avoid}@page{size:A4 landscape;margin:9mm}@media print{body{font-size:9pt;margin:0;padding:0}h2,p{margin:6px 0}td,th{padding:3px}div{overflow:visible}}</style><h1>Утро Ecovelle · Финансы, ₸</h1><p>'+a.caption+'</p><section>'+
 a.rows.slice(0,4).map(r=>'<article>'+r[0]+'<b>'+cash(r[1])+'</b></article>').join('')+'</section><p>'+
 a.rows.slice(4,11).map(r=>r[0]+' '+cash(r[1])).join(' · ')+'</p><h2>Недели</h2><div>'+
 table(['Неделя','WB','Ozon','Kaspi','Остаток','Жанна','Каншай','В пути','Статус'],w.rows.map(r=>[0,2,3,4,11,12,13,14,1].map(i=>r[i])))+
 '</div><h2>Сверка за период</h2><div>'+table(a.rows[15],a.rows.slice(16,19))+'</div><p>'+a.rows[20][0]+' Остаток указан до себестоимости. Начисления 353 без оплаты не вычитаются.</p></html>';
}
// Minimal ZIP archive with UTF-8 XML files, stored without compression.
function zip(files){
 const enc=new TextEncoder(),chunks=[],directory=[];
 let offset=0;
 const n=(x,len=4)=>Array.from({length:len},(_,i)=>(x>>>(8*i))&255);
 const short=x=>n(x,2);
 for(const [path,xml] of Object.entries(files)){
   const data=enc.encode(xml),name=enc.encode(path);
   let c=-1;
   for(const byte of data){c^=byte;for(let bit=0;bit<8;bit++)c=c&1?(c>>>1)^0xedb88320:c>>>1}
   const h=[20,0,0,0,0,0,0,0,33,0,...n(~c),...n(data.length),...n(data.length),...short(name.length),0,0];
   const entry=Uint8Array.from([80,75,3,4,...h,...name]);
   directory.push(Uint8Array.from([80,75,1,2,20,0,...h,...Array(10).fill(0),...n(offset),...name]));
   chunks.push(entry,data);offset+=entry.length+data.length;
 }
 const count=short(directory.length),size=directory.reduce((s,r)=>s+r.length,0);
 return new Blob([...chunks,...directory,Uint8Array.from([80,75,5,6,0,0,0,0,...count,...count,...n(size),...n(offset),0,0])],
   {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function excel(b,s){
 const all=sheets(b,s);
 const base='http://schemas.openxmlformats.org/',main=base+'spreadsheetml/2006/main',rel=base+'officeDocument/2006/relationships';
 const relations=items=>'<Relationships xmlns="'+base+'package/2006/relationships">'+items.map(([type,target],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>';
 const part=(p,t)=>'<Override PartName="/xl/'+p+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+t+'+xml"/>';
 const fills=['none','gray125','FF184A3B','FFE3F2EB'].map((c,i)=>i<2?'<fill><patternFill patternType="'+c+'"/></fill>':'<fill><patternFill patternType="solid"><fgColor rgb="'+c+'"/></patternFill></fill>').join('');
 const formats=[[0,0,0],[1,2,0],[2,3,0],[0,0,4],[2,3,4]].map(([font,fill,fmt])=>'<xf fontId="'+font+'" fillId="'+fill+'" borderId="0" numFmtId="'+fmt+'" xfId="0" applyNumberFormat="1" applyFill="1" applyFont="1"/>').join('');
 const files={'[Content_Types].xml':'<Types xmlns="'+base+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+part('workbook','sheet.main')+part('styles','styles')+all.map((_,i)=>part('worksheets/sheet'+(i+1),'worksheet')).join('')+'</Types>',
 '_rels/.rels':relations([['officeDocument','xl/workbook.xml']]),
 'xl/_rels/workbook.xml.rels':relations([...all.map((_,i)=>['worksheet','worksheets/sheet'+(i+1)+'.xml']),['styles','styles.xml']]),
 'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+all.map((a,i)=>'<sheet name="'+a.name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
 'xl/styles.xml':'<styleSheet xmlns="'+main+'"><fonts count="3"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF184A3B"/><name val="Calibri"/></font></fonts><fills count="4">'+fills+'</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">'+formats+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'};
 all.forEach((a,i)=>{
  const letter=j=>String.fromCharCode(65+j),end=letter(a.widths.length-1),merges=[];
  const rows=[['Ecovelle · '+a.name+' · ₸'],[a.caption],a.header,...a.rows];
  const data=rows.map((r,y)=>{
    if(r.length===1)merges.push('<mergeCell ref="A'+(y+1)+':'+end+(y+1)+'"/>');
    const band=y===2||(!i&&(y===3||y===18));
    return '<row r="'+(y+1)+'" ht="'+(y===0?26:19)+'" customHeight="1">'+r.map((v,j)=>{
      const num=typeof v==='number',style=y===0?1:num?(band?4:3):band?2:0;
      return v==null?'':'<c r="'+letter(j)+(y+1)+'" s="'+style+'" '+(num?'t="n"><v>'+(v/100).toFixed(2)+'</v>':'t="inlineStr"><is><t>'+escape(v)+'</t></is>')+'</c>';
    }).join('')+'</row>';
  }).join('');
  files['xl/worksheets/sheet'+(i+1)+'.xml']='<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="1" ySplit="3" topLeftCell="B4" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>'+a.widths.map((wid,j)=>'<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+wid+'" customWidth="1"/>').join('')+'</cols><sheetData>'+data+'</sheetData>'+(i&&a.rows.length?'<autoFilter ref="A3:'+end+rows.length+'"/>':'')+'<mergeCells count="'+merges.length+'">'+merges.join('')+'</mergeCells><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
 });
 return zip(files);
}
return {excel,compact};
})();
if(typeof module!=='undefined')module.exports=FinanceExport;
