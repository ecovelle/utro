const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),url=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1370,height:960}});
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 p.setDefaultTimeout(3500);
 const src=fs.readFileSync(process.argv[2],'utf8');
 await p.addInitScript(data=>{
  if(!sessionStorage.getItem('mockbook'))sessionStorage.setItem('mockbook',data);
  window.showOpenFilePicker=async()=>[{name:'Журнал Ecovelle.json',getFile:async()=>new Blob([sessionStorage.getItem('mockbook')]),requestPermission:async()=>'granted',createWritable:async()=>{let buf;return{write:s=>{buf=s},close:()=>{sessionStorage.setItem('mockbook',buf)}}}}];
 },src);
 const goto=f=>p.goto(url.pathToFileURL(path.resolve(f)).href);
 if(process.argv[4]){
   // Test just the footer on a synthetic sales document. No sign-in or password.
   const shell=fs.readFileSync(process.argv[4],'utf8');
   const footer=shell.split('document.write(html);document.close();')[1].split('if(location.search')[0];
   await p.setContent('<main><div id="sales"><footer>Sales</footer></div></main>');
   await p.addScriptTag({content:footer});
   const href=await p.getAttribute('#sales > a:last-child','href');
   assert.equal(path.resolve(path.dirname(process.argv[4]),href),path.resolve(process.argv[3]));
 }
 await goto(process.argv[3]);
 assert.ok(await p.evaluate(()=>document.querySelector('#backSales').getBoundingClientRect().bottom <= document.querySelector('#finance .f-label').getBoundingClientRect().top));
 const tab=id=>p.click('[data-view="'+id+'"]');
 const ledger=JSON.parse(src);
 assert.ok(await p.isVisible('#summaryView'));
 assert.equal(await p.locator('#trend button').count(),ledger.weekly.length);
 const summary=require('../agent/finance.js').weeklySummary(ledger);
 const tiyn=async sel=>Math.round(100*Number((await p.textContent(sel)).replace(/[₸\s]/g,'').replace(',','.')));
 assert.equal(await tiyn('#cashOverview strong:first-of-type >> nth=0'),summary.actual);
 assert.equal(await tiyn('#marketOverview tr:nth-child(2) td:last-child'),summary.weeks.reduce((n,w)=>n+w.bank,0));
 if(process.env.FINANCE_SCREENSHOT)await p.screenshot({path:process.env.FINANCE_SCREENSHOT});
 assert.ok(!(await p.isVisible('#weekPayments')));
 for(const {start,docs} of ledger.weekly){
   await p.click('#trend [data-week="'+start+'"]');
   assert.equal(await p.inputValue('#weekChoice'),start);
   const week=summary.weeks.find(w=>w.start===start);
   assert.equal(await tiyn('#oneCash .item:last-child b'),week.left);
   assert.equal(await tiyn('#oneKaspi .item:last-child b'),week.kaspi);
   assert.equal(await p.locator('#oneActions [data-close]').count(),1);
   assert.ok(await p.isVisible('#weekDetails'));
   for(const doc of docs)assert.ok((await p.textContent('#transferInfo')).includes(doc));
   await tab('summaryView');
 }
 await p.locator('#trend button').first().click();
 await p.click('#prevWeek');
 assert.equal(await p.inputValue('#weekChoice'),ledger.weekly.at(-2).start);
 await p.click('#nextWeek');assert.ok(await p.isDisabled('#nextWeek'));
 await p.click('#showAll');
 await tab('warehouseView');assert.ok(await p.isVisible('#ffFlow'));
 await tab('checkView');assert.ok(await p.isVisible('#bankWeeks'));
 await tab('weeksView');
 const first=ledger.weekly[0].start;
 const closeSel='#weekPayments [data-close="'+first+'"]';
 assert.ok(await p.isEnabled(closeSel));
 await p.click(closeSel);await p.waitForSelector('#weekDialog[open]');
 assert.match(await p.textContent('#confirmMarkets'),/Wildberries.*Ozon.*Kaspi.*Итого.*Жанна.*Каншай/);
 await p.click('#noWeek');
 await goto('preview/index.html');
 assert.ok(await p.isVisible('#sales > #finLink:last-child'));
 await p.click('#finLink');await p.click('#backSales');await p.click('#finLink');await p.click('#attach');await p.waitForSelector('#weeklyData');
 await tab('weeksView');
 const count=await p.locator('#weekPayments [data-close]').count();assert.ok(count>=16);
 assert.equal(await p.locator('#weekPayments tbody tr').first().locator('td').count(),13);
 await p.click('#weekPayments [data-cost="'+first+'"]');
 await p.fill('#adCost','-2');assert.ok(await p.isDisabled('#saveCost'));
 await p.fill('#adCost','1 000,21');await p.fill('#otherCost','10,00');
 await p.click('#saveCost');await p.waitForSelector(closeSel+':enabled');
 const current=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('mockbook')));
 const saved=await current();
 assert.equal(saved.weekly[0].ads,100021);assert.equal(saved.weekly[0].other,1000);
 assert.equal(await tiyn('#weeklyTotals .stat:first-child strong'),summary.due-101021);
 await p.click(closeSel);await p.click('#yesWeek');await p.waitForSelector('#summaryView');
 const expected=summary.due-summary.weeks[0].left;
 const checkBalance=async n=>{
   assert.equal(await tiyn('#cashOverview .stat:first-child strong'),n);
   assert.equal(await tiyn('#cashOverview .stat:nth-child(2) strong'),Math.round(n*0.6));
   assert.equal(await tiyn('#cashOverview .stat:nth-child(3) strong'),n-Math.round(n*0.6));
   assert.equal(await tiyn('#cashOverview .stat:last-child strong'),summary.pending);
 };
 await checkBalance(expected);
 assert.equal(await p.locator('#trend button').count(),count-1);
 await goto(process.argv[3]);await p.reload();
 assert.ok(!await p.isVisible('#weeklyData'));assert.match(await p.textContent('#fmessage'),/устарел/);
 await p.click('#attach');await p.waitForSelector('#summaryView');
 await checkBalance(expected);await tab('weeksView');
 assert.equal(await p.locator(closeSel).count(),0);
 await p.click('#onlyOpen');assert.equal(await p.locator('#weekPayments .closed-week').count(),1);
 assert.equal(await p.locator('#weekPayments .closed-week button[data-cost]').count(),0);
 await p.click('#onlyOpen');
 await tab('summaryView');await p.locator('#trend button').first().click();
 await p.click('#oneActions [data-close]');await p.click('#yesWeek');await p.waitForSelector('#summaryView');
 await checkBalance(expected-summary.weeks.at(-1).left);
 await p.locator('#trend button').first().click();assert.ok(await p.isDisabled('#oneActions [data-close]'));
 await p.click('#showAll');
 await p.setViewportSize({width:390,height:850});
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
 for(const v of ['summaryView','checkView','warehouseView','weeksView']){
   await tab(v);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390,v);
 }
 await p.locator('#weekPayments [data-week]').nth(1).click();assert.ok(await p.isVisible('#weekDetails'));
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
 await p.click('#showAll');
 await p.evaluate(t=>sessionStorage.setItem('mockbook',t),src);await p.click('#syncBook');await p.waitForSelector('#fmessage .error');assert.ok(await p.locator('#weekPayments [data-close]').first().isDisabled());
 assert.deepEqual(errors,[]);
 console.log('OK: snapshot, integrated tab, mock journal, paid week lock, reload, filter, stale file and mobile');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
