import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {profileSearch} from '../scripts/profile-search.mjs';

test('Ready listings avoid the redundant two-second stability wait without extra navigations or reads',async()=>{
 const result=await profileSearch();assert.equal(result.elapsedMs,2500);assert.equal(result.listingReads,8);assert.equal(result.navigations,4);assert.equal(result.createdTabs,4);assert.equal(result.maxInFlightPerTab,1);
 assert.equal(result.phases.length,1);assert.equal(result.phases[0].shops.bike24.wait.ms,2500);
});
test('Delayed listings still wait for real results; saved product pages skip listing searches',async()=>{
 const delayed=await profileSearch({loadMs:2500});assert.equal(delayed.elapsedMs,4500);assert.equal(delayed.listingReads,12);
 const saved=await profileSearch({cached:true});assert.equal(saved.elapsedMs,750);assert.equal(saved.listingReads,0);assert.equal(saved.detailReads,4);
});
test('Repeated checks reuse exactly four shop tabs, serialise each tab and bound local profiling history',async()=>{
 const result=await profileSearch({cached:true,runs:22});assert.equal(result.createdTabs,4);assert.equal(result.navigations,88);assert.equal(result.maxInFlightPerTab,1);assert.equal(result.phases.length,20);
 assert.equal(result.phases[0].productName,'Example Model 123');assert.doesNotMatch(JSON.stringify(result.phases),/https:/);
});
test('Content retries share the in-progress DOM read; different requests queue and failures release the queue',async()=>{
 const ctx=vm.createContext({});const reader=readFileSync(new URL('./src/shops/reader.js',import.meta.url),'utf8');vm.runInContext(reader.split('platform.runtime.onMessage')[0],ctx);
 const started=[],release=[];let active=0,max=0;
 const queue=ctx.createShopReadQueue(async data=>{started.push(data.query);active++;max=Math.max(max,active);try{await new Promise(resolve=>release.push(resolve));if(data.query==='fail')throw Error('Read failed');return data.query;}finally{active--;}});
 const first=queue({type:'detail',query:'first'}),duplicate=queue({type:'detail',query:'first'}),second=queue({type:'extract',query:'second'});
 assert.equal(first,duplicate);await new Promise(setImmediate);assert.deepEqual(started,['first']);release.shift()();assert.equal(await first,'first');await new Promise(setImmediate);assert.deepEqual(started,['first','second']);release.shift()();assert.equal(await second,'second');assert.equal(max,1);
 const failed=queue({type:'detail',query:'fail'});await new Promise(setImmediate);const rejection=assert.rejects(failed,/Read failed/);release.shift()();await rejection;
 const retry=queue({type:'detail',query:'first'});await new Promise(setImmediate);release.shift()();assert.equal(await retry,'first');assert.equal(queue({type:'other'}),undefined);
});
test('Security-check retries keep their slower interval and use the same four tabs',async()=>{
 const result=await profileSearch({blockedReads:2});assert.equal(result.minBlockedRetryMs,2000);assert.equal(result.elapsedMs,6500);assert.equal(result.createdTabs,4);assert.equal(result.maxInFlightPerTab,1);
});
test('Cancelled linked-variant checks stop after the pending wait instead of issuing more detail reads',async()=>{
 let active=true,reads=0;const ctx=vm.createContext({URL,validEAN:q=>/^\d+$/.test(q),jobActive:()=>active,async navigateShop(){},async shopPause(){active=false;},async shopMessage(){reads++;return {ready:false};}});
 const source=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');vm.runInContext(source.slice(source.indexOf('function checkedDetailOffers('),source.indexOf('function listingVariantConflict('))+source.slice(source.indexOf('async function bike24Linked(')),ctx);
 await ctx.bike24Linked({id:1},{id:'bike24',host:'www.bike24.de'},{query:'Example product'},{},{offers:[],linkedVariants:[{url:'https://www.bike24.de/p1.html'}]});assert.equal(reads,0);
});

test('A saved URL already checked in this shop run is not revisited by the empty-EAN fallback',async()=>{
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');
 const ctx=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}}}},setTimeout:(fn,ms)=>ms<10000?setImmediate(fn):setTimeout(fn,ms),clearTimeout,URL});
 vm.runInContext(readFileSync(new URL('./src/core/identifiers.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/products.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/variant-match.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/catalog.js',import.meta.url),'utf8')+controller,ctx);
 let navigations=0,details=0;const url='https://r2-bike.com/example-product',ean='1234567890128';
 const shop={id:'r2-bike',name:'r2-bike',host:'r2-bike.com',search:q=>'https://r2-bike.com/suchergebnisse#search?query='+q};
 const hint={url,name:'Example Model 123',ean,variant:'black',price:25,priceKind:'exact',stock:'Auf Lager'};
 const job={id:'check',source:99,query:ean,nameQuery:hint.name,variant:'black',knownShops:[{name:shop.name,offers:[hint]}],results:new Map(),counts:new Map()};
 ctx.job=job;vm.runInContext('jobs.set(job.source,job)',ctx);
 ctx.searchPlatform.tabs={async update(){navigations++;},async sendMessage(_tab,data){if(data.type==='extract')return {ready:true,empty:true,offers:[]};details++;return {ready:true,offers:[{...hint,ean:'9999999999999'}],productName:hint.name};}};
 ctx.shopTab=async()=>({id:1});ctx.searchPlatform.runtime.sendMessage=async()=>{};
 await ctx.runShop(job,shop,ean);
 assert.equal(details,1);assert.equal(navigations,1,'Only the move from the checked product to search is needed');assert.equal(job.results.get(shop.id).offers.length,0);
});

test('bike-components products without a selector read current price and stock instead of waiting for a nonexistent dropdown',async()=>{
 const url='https://www.bike-components.de/de/Example/Fixed-product-p123/';let priceAvailable=true;
 const document={readyState:'complete',body:{innerText:''},querySelectorAll:()=>[],querySelector(selector){
  if(selector==='h1')return {innerText:'Example Model 123'};
  if(selector==='main')return {innerText:'Example Model 123 Auf Lager'};
  if(selector.includes('[data-test="auto-product-price"]'))return priceAvailable?{innerText:'29,99 €',getAttribute:()=>null}:null;
  if(selector.includes('.stock-status'))return {innerText:'Auf Lager'};
  return null;
 }};
 const ctx=vm.createContext({URL,document,location:{hostname:'www.bike-components.de',href:url},platform:{runtime:{onMessage:{addListener(){}}}},dedupe:rows=>rows,productDropdowns:()=>[],currentProductEAN:()=> '1234567890128',productColor:()=>'',fixedProductProperties:()=>''});
 vm.runInContext(readFileSync(new URL('./src/core/identifiers.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/products.js',import.meta.url),'utf8')+readFileSync(new URL('./src/shops/reader.js',import.meta.url),'utf8'),ctx);
 const result=await ctx.readShopPage({type:'detail',query:'Example Model 123',shopId:'bike-components',host:'www.bike-components.de',url,direct:true,fallback:{name:'Old product',price:999,variant:'Old variant',ean:'9999999999999'}});
 assert.equal(result.ready,true);assert.equal(result.offers[0].price,29.99);assert.equal(result.offers[0].ean,'1234567890128');assert.equal(result.offers[0].stock,'Auf Lager');
 priceAvailable=false;const missing=await ctx.readShopPage({type:'detail',query:'Example Model 123',shopId:'bike-components',host:'www.bike-components.de',url,direct:true,fallback:{name:'Old product',price:999}});assert.equal(missing.ready,false);assert.equal(missing.offers[0].price,null);
});

test('Runtime profiling distinguishes pending, blocked and failed reads without retaining product identifiers',async()=>{
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');let result;
 const ctx=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}}}},setTimeout,clearTimeout});vm.runInContext(controller,ctx);
 const job={},shop={id:'r2-bike'};ctx.boundedMessage=async()=>{if(result instanceof Error)throw result;return result;};
 for(const response of [{ready:false,pageMatchesRequested:false},{blocked:true},{ready:true},undefined,Error('Failure')]){
  result=response;try{ctx.testJob=job;ctx.testShop=shop;await vm.runInContext("shopMessage(testJob,testShop,1,{type:'detail'})",ctx);}catch{}
 }
 assert.deepEqual(JSON.parse(JSON.stringify(job.profile.shops['r2-bike'].outcomes)),{notReady:1,pageMismatch:1,blocked:1,ready:1,noResponse:1,errors:1});
});
test('Finished profiling snapshots stay unchanged when timed-out background work completes later',()=>{
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');
 const ctx=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}}}},setTimeout,clearTimeout});vm.runInContext(controller,ctx);
 const job={profile:{started:Date.now(),shops:{'r2-bike':{detail:{calls:1,ms:10},outcomes:{notReady:1}}}}};
 ctx.finishSearchProfile(job);job.profile.shops['r2-bike'].detail.ms=99999;job.profile.shops['r2-bike'].outcomes.notReady++;
 const saved=ctx.getSearchProfiles()[0];assert.equal(saved.shops['r2-bike'].detail.ms,10);assert.equal(saved.shops['r2-bike'].outcomes.notReady,1);
});

test('Profiles classify transport failures, timeouts and reader exceptions without raw messages or stacks',()=>{
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');
 const ctx=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}}}},setTimeout,clearTimeout});vm.runInContext(controller,ctx);
 const entry={};
 for(const message of ['Could not establish connection. Receiving end does not exist.','Message port closed','Antwort dauert zu lange','Secret 1234567890128 https://shop.example/product'])ctx.recordReadError(entry,Error(message));
 ctx.recordReadError(entry,{code:'REMOTE_SCRIPT_ERROR',info:{name:'ReferenceError',site:'shops/reader.js:52:19',signature:'missingReader is not defined'}});
 assert.deepEqual(JSON.parse(JSON.stringify(entry.errorKinds)),{noReceiver:1,disconnected:1,timeout:1,other:1,readerError:1});
 assert.equal(entry.readerErrors['ReferenceError · shops/reader.js:52:19 · missingReader is not defined'],1);
 assert.doesNotMatch(JSON.stringify(entry),/Secret|1234567890128|https:/);
});

test('Early shop receiver accepts requests before DOMContentLoaded and postpones DOM reads without duplicating retries',async()=>{
 let listener,release,reads=0;const doc={readyState:'loading',addEventListener(type,fn,options){assert.equal(type,'DOMContentLoaded');assert.equal(options.once,true);release=fn;}};
 const ctx=vm.createContext({document:doc,platform:{runtime:{onMessage:{addListener(fn){listener=fn;}}}}});
 vm.runInContext(readFileSync(new URL('./src/shops/reader.js',import.meta.url),'utf8'),ctx);
 ctx.readShopPage=async()=>{reads++;return {ready:true,offers:[]};};
 const request={type:'extract',query:'Example product'},first=listener(request),retry=listener({...request});assert.equal(first,retry);
 await new Promise(setImmediate);assert.equal(reads,0);doc.readyState='interactive';release();assert.equal((await first).ready,true);assert.equal(reads,1);
 await listener(request);assert.equal(reads,2,'A new completed request reads fresh data');
});
test('Already interactive and complete documents can be read immediately',async()=>{
 const ctx=vm.createContext({platform:{runtime:{onMessage:{addListener(){}}}}});vm.runInContext(readFileSync(new URL('./src/shops/reader.js',import.meta.url),'utf8'),ctx);
 for(const readyState of ['interactive','complete'])await ctx.waitForShopDocument({readyState,addEventListener(){throw Error('No extra wait required');}});
 for(const name of ['firefox','chrome']){const manifest=JSON.parse(readFileSync(new URL('./manifests/'+name+'.json',import.meta.url),'utf8'));assert.ok(manifest.content_scripts.every(group=>group.run_at==='document_start'));}
});


test('Profiles keep the requested product identity through query refinement and distinguish a disabled EAN',async()=>{
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');let listener;
 const ctx=vm.createContext({searchPlatform:{runtime:{getURL:path=>'extension://unit/'+path,onMessage:{addListener(fn){listener=fn;}}}},setTimeout,clearTimeout});
 vm.runInContext(readFileSync(new URL('./src/core/identifiers.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/products.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/variant-match.js',import.meta.url),'utf8')+controller,ctx);
 ctx.searchAll=async job=>{job.query='internally refined query';job.nameQuery='normalized name';};
 for(const useEAN of [true,false]){
  await listener({type:'search',id:'identity-'+useEAN,query:'  Example Model 123  ',ean:'1234567890128',variant:' black ',useEAN},{url:'extension://unit/ui/home.html',tab:{id:99}});
  await new Promise(setImmediate);
 }
 const profiles=ctx.getSearchProfiles();assert.equal(profiles.length,2);
 for(const [index,useEAN] of [true,false].entries()){
  const profile=profiles[index];assert.equal(profile.productName,'Example Model 123');assert.equal(profile.ean,'1234567890128');assert.equal(profile.variant,'black');assert.equal(profile.useEAN,useEAN);
 }
});

test('A completed but unconfirmed saved variant is checked once, retains its diagnostic and never starts wishlist search',async()=>{
 const ctx=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}},async sendMessage(){}}},URL,setTimeout,clearTimeout});
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');
 vm.runInContext(readFileSync(new URL('./src/core/identifiers.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/products.js',import.meta.url),'utf8')+readFileSync(new URL('./src/core/variant-match.js',import.meta.url),'utf8')+controller,ctx);
 const url='https://www.bike-discount.de/de/generic-liquid',ean='1234567890128',shop={id:'bike-discount',name:'Bike-Discount',host:'www.bike-discount.de',search(){throw Error('Known URL must not start search');}};
 const job={id:'one',source:99,refreshKnown:true,query:ean,variant:'1000 ml',knownShops:[{name:shop.name,offers:[{url,name:'Generic liquid',ean}]}],results:new Map(),counts:new Map()};
 ctx.job=job;vm.runInContext('jobs.set(job.source,job)',ctx);ctx.shopTab=async()=>({id:1});ctx.shopPause=async()=>{};
 let details=0;ctx.searchPlatform.tabs={async sendMessage(_id,data){assert.equal(data.type,'detail');details++;return {ready:true,offers:[],readIssue:'selectionUnconfirmed'};}};
 // Result metadata can expose a search link without navigating to it.
 shop.search=()=> 'https://www.bike-discount.de/de/search';
 await ctx.runShop(job,shop,ean);assert.equal(details,1);assert.equal(job.results.get(shop.id).offers.length,0);assert.equal(job.profile.shops[shop.id].readIssues.selectionUnconfirmed,1);
});

test('Known variants sharing one URL are restored separately without revisiting the product page or trusting cached prices',async()=>{
 const ctx=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}}}},URL,setTimeout:(fn,ms)=>ms<10000?setImmediate(fn):setTimeout(fn,ms),clearTimeout});
 for(const file of ['core/identifiers.js','core/products.js','core/variant-match.js','core/search-controller.js'])vm.runInContext(readFileSync(new URL('./src/'+file,import.meta.url),'utf8'),ctx);
 const url='https://www.bike-discount.de/de/generic-product',shop={id:'bike-discount',name:'Bike-Discount',host:'www.bike-discount.de'};
 const hints=['A','B'].map(value=>({url,name:'Generic product',variant:value,price:999,selection:[{kind:'radio',id:value,value,text:value}]}));
 const job={source:99,query:'Generic product',nameQuery:'Generic product',variant:'',knownShops:[{name:shop.name,offers:hints}]};ctx.job=job;vm.runInContext('jobs.set(job.source,job)',ctx);ctx.matches=(name,query)=>name===query;
 let navigations=0;const selected=[];
 ctx.searchPlatform.tabs={async update(){navigations++;},async sendMessage(_id,data){assert.equal(data.fallback.price,null);assert.equal(data.fallback.selection.length,0);const value=data.savedSelection[0].value;selected.push(value);return {ready:true,productName:'Generic product',offers:[{url,name:'Generic product',variant:value,price:value==='A'?10:20,priceKind:'exact',selection:data.savedSelection}]};}};
 const offers=await ctx.readKnownProducts(job,shop,{id:1},job.query);assert.deepEqual(selected,['A','B']);assert.equal(navigations,0);assert.deepEqual(Array.from(offers,row=>row.price),[10,20]);
});

test('Known product URLs survive slow reused-tab navigation without consuming all six product-read attempts',async()=>{
 const c=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}},async sendMessage(){}}},URL,setTimeout,clearTimeout});
 const files=['identifiers.js','products.js','variant-match.js','catalog.js','search-controller.js'];for(const file of files)vm.runInContext(readFileSync(new URL('./src/core/'+file,import.meta.url),'utf8'),c);
 const url='https://www.bike-discount.de/de/known-product',ean='4029679672666',shop={id:'bike-discount',name:'Bike-Discount',host:'www.bike-discount.de',search(){throw Error('Known refresh must not navigate to a search');}};
 const job={id:'slow-known',source:99,refreshKnown:true,query:ean,variant:'Cola',knownShops:[{name:shop.name,offers:[{name:'Old title',url,ean,price:99,variant:'Cola'}]}],results:new Map(),counts:new Map()};
 c.job=job;vm.runInContext('jobs.set(job.source,job)',c);c.shopPause=async()=>{};
 let reads=0;c.searchPlatform.tabs={async sendMessage(_id,data){assert.equal(data.url,url);assert.equal(data.direct,true);assert.equal(data.fallback.price,null);reads++;return reads<10?{ready:false,pageMatchesRequested:false,offers:[]}:{ready:true,pageMatchesRequested:true,productName:'Fresh title',offers:[{name:'Fresh title',url,ean,variant:'Cola',price:44.99,priceKind:'exact',stock:'Auf Lager'}]};}};
 const offers=await c.readKnownProducts(job,shop,{id:1},ean);assert.equal(reads,10);assert.equal(offers.length,1);assert.equal(offers[0].price,44.99);assert.ok(job.checkedKnownUrls.has(url));
});

test('Product document readiness skips the fixed pause, wakes on navigation and always removes event listeners',async()=>{
 const controller=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');
 const source=controller.slice(controller.indexOf('async function waitForProductDocument('),controller.indexOf('function recordReadError('));
 for(const initiallyReady of [true,false]){
  const listeners=new Set();let ready=initiallyReady,calls=0;
  const c=vm.createContext({setTimeout,clearTimeout,profileNow:()=>Date.now(),jobActive:()=>true,boundedOperation:p=>p,searchPlatform:{tabs:{onUpdated:{addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn)},async sendMessage(){calls++;return {ready};}}}});
  vm.runInContext(source,c);const pending=c.waitForProductDocument({}, {host:'bike24.de'}, {tab:3,url:'https://www.bike24.de/p1.html'},500);
  await new Promise(setImmediate);
  if(!initiallyReady){ready=true;for(const fn of listeners)fn(3);}
  await pending;assert.equal(listeners.size,0);assert.equal(calls,initiallyReady?1:2);
 }
});

test('Wishlist finishes all four parallel shop checks and EAN follow-ups before advancing to the next article',async()=>{
 const {readSource}=await import('./test-sources.mjs');let listener,releaseSlow,finish;const complete=new Promise(resolve=>finish=resolve),slow=new Promise(resolve=>releaseSlow=resolve);
 const messages=[],started=[],active=new Map(),max=new Map(),tabs=new Map();let created=0;
 const api={runtime:{getURL:p=>'extension://unit/'+p,onMessage:{addListener(fn){listener=fn;}},async sendMessage(d){messages.push(d);if(d.type==='batch-complete')finish();}},tabs:{onRemoved:{addListener(){}},async create(o){const tab={id:++created,...o};tabs.set(tab.id,tab);return tab;},async get(id){return tabs.get(id);},async update(id,o){Object.assign(tabs.get(id),o);return tabs.get(id);}}};
 const c=vm.createContext({platform:api,URL,setTimeout,clearTimeout});vm.runInContext(readSource('products.js')+readSource('variant-match.js')+readSource('wishlist.js')+readSource('background.js'),c);
 c.runShop=async(job,shop,q)=>{
  const tab=await c.shopTab(job.source,shop,'https://'+shop.host+'/product');assert.ok(tab.id);
  const count=(active.get(shop.id)||0)+1;active.set(shop.id,count);max.set(shop.id,Math.max(max.get(shop.id)||0,count));started.push([job.itemId,shop.id,q]);
  try{
   if(job.itemId==='first'&&shop.id==='bike24'&&!/^\d+$/.test(q))await slow;
   const ean=job.itemId==='first'?'1234567890128':'9999999999999';
   const offer={name:job.productName,ean,variant:'black',price:25,priceKind:'exact',stock:'Auf Lager',url:'https://'+shop.host+'/product'};
   job.counts.set(shop.id,job.itemId==='first'&&!/^\d+$/.test(q)?2:1);
   job.results.set(shop.id,{type:'result',target:job.source,id:job.id,query:q,shop:shop.name,url:shop.search(q),offers:[offer]});
  }finally{active.set(shop.id,count-1);}
 };
 await listener({type:'wishlist-search',id:'batch',items:[{itemId:'first',query:'First product',variant:'black'},{itemId:'second',query:'Second product',ean:'9999999999999',variant:'black'}]},{url:'extension://unit/ui/home.html',tab:{id:99}});
 for(let i=0;i<20;i++)await new Promise(setImmediate);
 assert.equal(new Set(started.map(([,shop])=>shop)).size,4,'All four shops run concurrently for the first article');
 assert.ok(started.every(([item])=>item==='first'),'No later article starts while any first-article shop is unfinished');
 releaseSlow();await complete;
 assert.equal(created,4);assert.ok([...max.values()].every(n=>n===1));
 assert.equal(started.filter(([item,,q])=>item==='first'&&q==='1234567890128').length,4,'Cross-shop EAN refinement still runs in each shop lane');
 const final=messages.filter(m=>m.type==='result');assert.equal(final.length,8);
 for(const message of final){assert.equal(message.batchId,'batch');assert.equal(message.offers[0].ean,message.itemId==='first'?'1234567890128':'9999999999999');}
 assert.equal(messages.filter(m=>m.type==='batch-item-done').length,2);
 const firstDone=messages.findIndex(m=>m.type==='batch-item-done'&&m.itemId==='first');
 const secondStart=messages.findIndex(m=>m.type==='batch-shop-active'&&m.itemId==='second');
 assert.ok(firstDone>=0&&secondStart>firstDone,'All reconciliation completes before the next row starts');
});

test('Readiness profiling avoids unused navigation wait without extra product reads or shop tabs',async()=>{
 const ready=await profileSearch({cached:true,readySignals:true});assert.equal(ready.elapsedMs,0);assert.equal(ready.detailReads,4);assert.equal(ready.createdTabs,4);
 const loading=await profileSearch({cached:true,readySignals:true,loadMs:100});assert.equal(loading.elapsedMs,100);assert.equal(loading.detailReads,4);assert.equal(loading.maxInFlightPerTab,1);
});

test('Cancelling a wishlist batch prevents queued shop work and discards late lane events',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),events=[];
 const c=vm.createContext({URL,setTimeout,clearTimeout,searchPlatform:{runtime:{onMessage:{addListener(){}},async sendMessage(data){events.push(data);}}}});
 vm.runInContext(readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8'),c);
 const root={source:99,id:'batch',batch:true,lanes:new Map()},shop={id:'bike24',name:'BIKE24'},started=[];
 c.root=root;vm.runInContext('jobs.set(root.source,root)',c);
 c.runInShopLane=async job=>{started.push(job.itemId);await gate;};
 const one=c.run({root,source:99,batchId:'batch',itemId:'one'},shop),two=c.run({root,source:99,batchId:'batch',itemId:'two'},shop);
 await new Promise(setImmediate);assert.deepEqual(started,['one']);
 vm.runInContext('jobs.delete(root.source)',c);release();await Promise.all([one,two]);
 assert.deepEqual(started,['one']);assert.equal(events.length,1);assert.equal(events[0].active,true);
});

test('Product readiness validates the target document and does not perform product extraction',async()=>{
 const {readSource}=await import('./test-sources.mjs');let listener,loaded;
 const document={readyState:'loading',addEventListener(type,fn){assert.equal(type,'DOMContentLoaded');loaded=fn;}};
 const c=vm.createContext({URL,document,location:{hostname:'www.bike24.de',href:'https://www.bike24.de/p1.html'},platform:{runtime:{onMessage:{addListener(fn){listener=fn;}}}}});
 vm.runInContext(readSource('shop.js'),c);c.readShopPage=()=>{throw Error('Readiness must not inspect products');};
 assert.equal((await listener({type:'ready',host:'bike24.de',url:'https://www.bike24.de/p2.html'})).ready,false);
 assert.equal((await listener({type:'ready',host:'r2-bike.com',url:'https://r2-bike.com/p1.html'})).ready,false);
 const pending=listener({type:'ready',host:'bike24.de',url:'https://www.bike24.de/p1.html'});await new Promise(setImmediate);assert.ok(loaded);loaded();assert.equal((await pending).ready,true);
});

test('BIKE24 linked product reads retain the requested dropdown variant and EAN query',async()=>{
 const reads=[],navigations=[];const ctx=vm.createContext({URL,validEAN:q=>/^\d+$/.test(q),jobActive:()=>true,async navigateShop(_job,_shop,_tab,url){navigations.push(url);},async shopPause(){},async shopMessage(_job,_shop,_tab,data){reads.push(data);return {ready:true,offers:[]};}});
 const source=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');vm.runInContext(source.slice(source.indexOf('function checkedDetailOffers('),source.indexOf('function listingVariantConflict('))+source.slice(source.indexOf('async function bike24Linked(')),ctx);
 await ctx.bike24Linked({id:1},{id:'bike24',host:'www.bike24.de'},{query:'1234567890128',nameQuery:'Generic gel pack',variant:'Citrus'}, {url:'https://www.bike24.de/p1.html'}, {offers:[],linkedVariants:[{url:'https://www.bike24.de/p2.html',variant:'8x40ml'}]});
 assert.equal(navigations.length,1);assert.equal(reads.length,1);assert.equal(reads[0].query,'1234567890128');assert.equal(reads[0].variant,'Citrus');assert.equal(reads[0].followLinked,false);
});


test('Linked names keep an explicitly requested pack count instead of choosing a cheaper different pack',async()=>{
 const rows=[{name:'Generic Gel 2x40ml',price:5,url:'https://www.bike24.de/p2.html'},{name:'Generic Gel 8x40ml',price:18,url:'https://www.bike24.de/p8.html'}];
 const ctx=vm.createContext({URL,jobActive:()=>true,async navigateShop(){},async shopPause(){},async shopMessage(_job,_shop,_tab,data){return {ready:true,offers:rows.filter(row=>row.url===data.url)};}});
 for(const file of ['identifiers','products','variant-match'])vm.runInContext(readFileSync(new URL('./src/core/'+file+'.js',import.meta.url),'utf8'),ctx);
 const source=readFileSync(new URL('./src/core/search-controller.js',import.meta.url),'utf8');vm.runInContext(source.slice(source.indexOf('function checkedDetailOffers('),source.indexOf('function listingVariantConflict('))+source.slice(source.indexOf('async function bike24Linked(')),ctx);
 const result=await ctx.bike24Linked({id:1},{id:'bike24',host:'www.bike24.de'},{query:'Generic Gel 8er',nameQuery:'Generic Gel 8er',variant:'Citrus'},rows[0],{offers:[rows[0]],linkedVariants:rows.map(row=>({url:row.url}))});
 assert.equal(result.offers.length,1);assert.equal(result.offers[0].price,18);assert.equal(result.offers[0].name,'Generic Gel 8x40ml');
});

test('Saved product refresh accepts uppercase sharp-s headings twice without losing fresh prices or navigating to search',async()=>{
 const c=vm.createContext({searchPlatform:{runtime:{onMessage:{addListener(){}},async sendMessage(){}}},URL,setTimeout,clearTimeout});
 for(const name of ['identifiers','products','variant-match','catalog','search-controller'])vm.runInContext(readFileSync(new URL('./src/core/'+name+'.js',import.meta.url),'utf8'),c);
 const shop={id:'bike-components',name:'bike-components',host:'bike-components.de',search:q=>'https://www.bike-components.de/search?q='+encodeURIComponent(q)};
 const url='https://www.bike-components.de/de/Example/generic-adapter-p123/',name='Example Außenführung Adapter';
 const job={id:'casefold',source:99,refreshKnown:true,query:name,nameQuery:name,variant:'',knownShops:[{name:shop.name,offers:[{name,url,price:999,priceKind:'exact'}]}],results:new Map(),counts:new Map()};
 c.job=job;vm.runInContext('jobs.set(job.source,job)',c);c.shopTab=async()=>({id:1});c.shopPause=async()=>{};
 let reads=0,heading='EXAMPLE AUSSENFÜHRUNG ADAPTER';
 c.searchPlatform.tabs={async sendMessage(_id,data){assert.equal(data.type,'detail');assert.equal(data.url,url);assert.equal(data.fallback.price,null);reads++;return {ready:true,pageMatchesRequested:true,productName:heading,offers:[{name,url,price:3+reads,priceKind:'exact',stock:'Auf Lager'}]};}};
 for(let run=1;run<=2;run++){await c.runShop(job,shop);assert.equal(job.results.get(shop.id).offers.length,1);assert.equal(job.results.get(shop.id).offers[0].price,3+run);}
 assert.equal(reads,2);
 heading='EXAMPLE INNENFÜHRUNG ADAPTER';await c.runShop(job,shop);assert.equal(job.results.get(shop.id).offers.length,0,'A genuinely different current product heading still fails validation');
});
