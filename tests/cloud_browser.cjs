// Two browser contexts, an isolated encrypted build and an in-memory server.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const {createHash,randomBytes}=require('node:crypto');
(async()=>{
 const tmp=fs.mkdtempSync(path.resolve('preview','qa-')),pw=randomBytes(24).toString('hex');
 const py=process.env.PYTHON||'python3';
 const sales='https://ecovelle.github.io/utro/',api='https://utro-ecovelle-sync.orazbaev-zafar.chatgpt.site/api/ledger';
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{
   const build=()=>{
     execFileSync(py,['encrypt_page.py','demo.html','gate.html'],{env:{...process.env,GITHUB_ACTIONS:'true',PAGE_PASS:pw},cwd:tmp});
     return fs.readFileSync(tmp+'/gate.html','utf8');
   };
   for(const name of ['history.py','finance_keys.py','encrypt_page.py'])fs.copyFileSync('agent/'+name,tmp+'/'+name);
   fs.copyFileSync('preview/index.html',tmp+'/demo.html');
   let gate=build();
   const dummy={format:'ecovelle-ledger-2',revision:1,bankThrough:'2026-11-30',
   weekly:[{start:'2026-11-16',end:'2026-11-22',wb:50000,wbBank:50000,wbDates:['2026-11-24'],oz:2000,ozBank:2000,ozDates:['2026-11-25'],docs:['123'],sales:10000,delivery:1000,fees:1000,refunds:0,ff:1000,ads:0,other:0,partner:null,payment:null}],
   warehouse:[{month:'2026-11',through:'2026-11-30',total:1000,inPeriod:1000,recorded:0,paid:0}]};
   fs.writeFileSync(tmp+'/journal.json',JSON.stringify(dummy));
   let current=JSON.parse(execFileSync(py,['scripts/seal_ledger.py',tmp+'/gate.html',tmp+'/journal.json'],{encoding:'utf8'}));
   const load=async (width,direct=true)=>{
     const page=await browser.newPage({viewport:{width,height:850}});
     page.on('pageerror',e=>console.log(e.message.slice(0,125)));
     page.setDefaultTimeout(8000);
     await page.route('**/*',async route=>{
       const req=route.request();
       if(req.url()===sales)return route.fulfill({body:'<!doctype html><html><body>'+gate+'</body></html>',contentType:'text/html'});
       if(req.url()!==api)return route.abort();
       const token=req.headers()['x-utro-session'];
       const verifier=createHash('sha256').update(token).digest('hex');
       assert.ok(gate.includes('name="utro-sync" content="'+verifier+'"'));
       if(req.method()==='PUT'){
         assert.equal(req.headers()['if-match'],'"'+current.revision+'"');
         current=req.postDataJSON();assert.deepEqual(Object.keys(current).sort(),['ct','iv','revision','wrapped']);
       }
       return route.fulfill({json:current,headers:{'Access-Control-Allow-Origin':'https://ecovelle.github.io'}});
     });
     await page.goto(sales+(direct?'#finance':''));
     assert.ok(await page.isVisible('#gate'));
     assert.equal(await page.locator('#weeklyData').count(),0);
     await page.fill('#pw',pw);await page.click('#btn');
     if(!direct)await page.click('#finLink');
     await page.waitForSelector('#summaryView');
     assert.equal(page.url(),sales+'#finance');
     assert.ok(!await page.isVisible('#attach'));
     assert.ok(!await page.isVisible('#gate'));
     return page;
   };
   const mac=await load(1350,false),phone=await load(390);
   const weeks='[data-view="weeksView"]';
   await mac.click(weeks);await mac.click('#weekPayments [data-cost]');
   await mac.fill('#adCost','25,50');await mac.click('#saveCost');await mac.waitForSelector('#weekPayments [data-close]:enabled');
   assert.equal(current.revision,2);
   await phone.click(weeks);await phone.click('#weekPayments [data-close]');
   await phone.waitForSelector('#fmessage .error');await phone.click('#syncBook');
   await phone.waitForSelector('#weekPayments [data-close]:enabled');
   await phone.click('#pairTools summary');
   await phone.selectOption('#pairEnd','2026-11-22');
   await phone.click('#pairPreview');
   assert.match(await phone.textContent('#confirmWeek'),/Только Wildberries и Ozon/);
   await phone.click('#yesWeek');await phone.waitForSelector('#summaryView');
   assert.equal(current.revision,3);
   const remaining=await load(390);
   assert.equal((await remaining.textContent('#cashOverview strong')).replace(/\s/g,''),'77,60₸');
   await remaining.click(weeks);
   assert.match(await remaining.textContent('#weekPayments'),/остался Kaspi/);
   assert.ok(!await remaining.isVisible('#pairTools'));
   await remaining.click('#weekPayments [data-close]');
   await remaining.waitForSelector('#weekDialog[open]');
   assert.match(await remaining.textContent('#confirmWeek'),/только Kaspi/);
   await remaining.click('#yesWeek');await remaining.waitForSelector('#summaryView');
   assert.equal(current.revision,4);
   gate=build();
   const reopened=await load(390);
   assert.equal((await reopened.textContent('#cashOverview strong')).replace(/\s/g,''),'0,00₸');
   for(const [id,ext] of [['xlsx','xlsx'],['shortReport','html'],['backupJSON','json']]){
     const result=reopened.waitForEvent('download');await reopened.click('#'+id);
     await (await result).saveAs(tmp+'/result.'+ext);
   }
   assert.equal(JSON.parse(fs.readFileSync(tmp+'/result.json')).weekly[0].ads,2550);
   assert.ok(fs.readFileSync(tmp+'/result.html','utf8').includes('Закрыто'));
   execFileSync(py,['-c',`import openpyxl,sys,zipfile
f=sys.argv[1]
assert zipfile.ZipFile(f).testzip() is None
b=openpyxl.load_workbook(f,read_only=True)
assert len(b.worksheets)==5
assert b['Обзор']['B4'].value==0 and b['Недели']['H4'].value==25.5
assert b['Расчёты']['C4'].value==478.9 and b['Расчёты']['C5'].value==77.6 and b['Расчёты']['F4'].value=='WB и Ozon' and b['Недели']['B4'].value=='Закрыто'`,tmp+'/result.xlsx']);
   console.log('OK · encrypted login, cross-device expenses, stale lock, payout, rebuild, Excel, HTML, backup');
 }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1});
