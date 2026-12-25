import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {readSource} from './test-sources.mjs';
const read=path=>readFileSync(new URL('./src/'+path,import.meta.url),'utf8');
const context=extra=>{const c=vm.createContext({URL,...extra});vm.runInContext(readSource('products.js')+readSource('variant-match.js'),c);return c;};

test('Both browsers can read new bike-components pages and follow old saved URLs',()=>{
 for(const browser of ['firefox','chrome']){
  const manifest=JSON.parse(readFileSync(new URL('./manifests/'+browser+'.json',import.meta.url),'utf8'));
  for(const host of ['www.bike-components.com','bike-components.com','www.bike-components.de']){
   assert.ok((manifest.host_permissions||manifest.permissions).includes('https://'+host+'/*'));
   assert.ok(manifest.content_scripts[0].matches.includes('https://'+host+'/*'));
  }
 }
 const c=context();vm.runInContext(readSource('catalog.js'),c);
 assert.equal(vm.runInContext("shops.find(s=>s.id==='bike-components').search('Model 200')",c),'https://www.bike-components.com/de-de/search?filters%5Bterm%5D=Model%20200');
 assert.ok(c.sameShopProductUrl('https://www.bike-components.de/de/Brand/Model-p123/?o=456-black','https://www.bike-components.com/de-de/p/model-123?variantKey=456'));
 assert.equal(c.sameShopProductUrl('https://www.bike-components.de/de/Brand/Model-p123/','https://www.bike-components.com/de-de/p/model-124'),false);
 assert.equal(c.sameShopProductUrl('https://www.bike-components.de/de/s/','https://www.bike-components.com/de-de/p/model-123'),false);
 assert.equal(c.safeUrl('https://bike-components.com.evil.example/p','www.bike-components.com'),null);
});

test('Redirected and briefly unreadable owned tabs are reused rather than abandoned',async()=>{
 let created=0,updates=0;const tabs=new Map();
 const c=context({searchPlatform:{tabs:{async create(){const tab={id:++created};tabs.set(tab.id,tab);return tab;},async get(id){return tabs.get(id);},async update(id){updates++;tabs.set(id,{id,url:'https://www.bike-components.com/de-de/p/model-123'});return tabs.get(id);}}},reloadHashNavigation:async()=>{}});
 const source=read('core/search-controller.js');vm.runInContext(source.slice(source.indexOf('const jobs=new Map()'),source.indexOf('async function closeShopTabs(')),c);
 const shop={id:'bike-components',host:'www.bike-components.com'};
 const first=await c.shopTab(9,shop,'https://www.bike-components.de/de/Brand/Model-p123/');
 await c.shopTab(9,shop,'https://www.bike-components.de/de/Brand/Other-p124/');
 await c.shopTab(9,shop,'https://www.bike-components.com/de-de/p/other-124');
 assert.equal(first.id,1);assert.equal(created,1);assert.equal(updates,2);
});

test('Current cards use the current price, not UVP or the previous thirty-day price',()=>{
 const card={getAttribute:()=>'/de-de/p/model-123?productId=44',querySelector:s=>({textContent:s.includes('product-name')?'Brand Model 200':s.includes('current-price')?'abreduzierter Preis: 36,99 €':'schwarz'})};
 const c=context({location:{hostname:'www.bike-components.com'},document:{querySelectorAll:s=>s.includes('product-card-link')?[card]:[]}});
 vm.runInContext(read('shops/reader.js').split('function confirmBike24ProductMatch(')[0],c);
 const rows=c.bcCards('Brand Model 200');assert.equal(rows.length,1);assert.equal(rows[0].price,36.99);assert.equal(rows[0].priceKind,'from');assert.equal(rows[0].url,'https://www.bike-components.com/de-de/p/model-123?productId=44');
});

function variantContext({urlKey=true}={}){
 let selected=0,expanded=false,clicks=[];
 const variants=[{key:'1001',value:'901',label:'29-622',ean:'4019238283907',price:'71.99',stock:'InStock'},{key:'1002',value:'902',label:'26-622',ean:'4019238283891',price:'66.99',stock:'OutOfStock'}];
 const location={hostname:'www.bike-components.com',href:'https://www.bike-components.com/de-de/p/model-123'+(urlKey?'?variantKey=1001':'?productId=44')};
 const hydration={textContent:JSON.stringify([{id:1,referenceKey:2},901,'1001',{id:4,referenceKey:5},902,'1002'])};
 const picker={get textContent(){return variants[selected].label;},getAttribute:k=>k==='aria-controls'?'select-variant-picker-listbox':String(expanded),click(){expanded=true;}};
 const options=variants.map((v,i)=>({textContent:v.label,getAttribute:k=>k==='aria-selected'?String(selected===i):null,querySelector:()=>({value:v.value}),click(){clicks.push(v.value);selected=i;if(urlKey)location.href='https://www.bike-components.com/de-de/p/model-123?variantKey='+v.key;expanded=false;}}));
 const schema={textContent:JSON.stringify({'@type':'ProductGroup',name:'Brand Model 200',color:'schwarz',hasVariant:variants.map(v=>({'@type':'Product',name:'Brand Model 200 – schwarz',sku:v.key,gtin13:v.ean,offers:{priceCurrency:'EUR',price:v.price,availability:'https://schema.org/'+v.stock}}))})};
 const document={querySelector:s=>s==='#select-variant-picker'?picker:s==='#__NUXT_DATA__'?hydration:s.includes('input:checked')?{value:variants[selected].value}:null,getElementById:()=>({querySelectorAll:()=>expanded?options:[]}),querySelectorAll:s=>s.includes('ld+json')?[schema]:[]};
 const c=context({document,location,setTimeout:fn=>setImmediate(fn)});vm.runInContext(readSource('extract.js')+read('shops/variants.js'),c);return {c,clicks,location};
}

test('Modern dropdowns bind width, EAN, price and availability to the selected variant key and save the selection',async()=>{
 const {c,clicks}=variantContext();
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'26 mm',[],'4019238283891');
 assert.equal(result.offers.length,1);const offer=result.offers[0];assert.equal(offer.price,66.99);assert.equal(offer.stock,'Ausverkauft');assert.equal(offer.ean,'4019238283891');assert.match(offer.variant,/26-622/);assert.match(offer.url,/variantKey=1002/);assert.equal(offer.selection[0].value,'902');assert.deepEqual(clicks,[]);
});

test('Modern saved variants restore by label and never use the sibling EAN or stale fallback price',async()=>{
 const {c}=variantContext();
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200',price:999},'26 mm',[{kind:'option',value:'obsolete-id',text:'26-622'}]);
 assert.equal(result.offers[0].price,66.99);assert.equal(result.offers[0].selection[0].value,'902');
 const wrong=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'29 mm',[],'4019238283891');assert.equal(wrong.offers.length,0);
});

test('New .com results and old .de results survive wishlist exports and price history imports',()=>{
 const c=context({crypto:{randomUUID:()=> 'item'}});vm.runInContext(readSource('wishlist-file.js')+readSource('price-history.js'),c);
 for(const host of ['www.bike-components.de','www.bike-components.com']){
  const url='https://'+host+'/product',shop={name:'bike-components',url,offers:[{name:'Brand Model 200',url,price:20,ean:'4019238283907'}]};
  assert.equal(c.snapshotShops([shop])[0].offers.length,1);
  assert.equal(c.cleanPriceHistory([{ean:'4019238283907',at:'2026-12-14T12:00:00Z',offers:[{shop:'bike-components',url,price:20}]}])[0].offers[0].url,url);
 }
});

 test('First listing visits without a URL variant key resolve the selected radio ID explicitly and save a variant URL',async()=>{
 const {c}=variantContext({urlKey:false});
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'26 mm',[],'4019238283891');
 assert.equal(result.offers.length,1);assert.equal(result.offers[0].price,66.99);assert.match(result.offers[0].url,/variantKey=1002/);
 });


test('Direct saved variant URLs refresh their selected SKU without reopening dropdowns or reading siblings',async()=>{
 const {c,clicks}=variantContext();
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200',price:999,ean:'0000000000000'},'29 mm',[{kind:'option',value:'old-id',text:'29-622 | schwarz'}],'4019238283907',true);
 assert.equal(result.offers.length,1);assert.equal(result.offers[0].price,71.99);assert.equal(result.offers[0].ean,'4019238283907');assert.match(result.offers[0].variant,/29-622/);assert.match(result.offers[0].url,/variantKey=1001/);assert.deepEqual(clicks,[]);
});

test('Direct SKU refresh retains variant and EAN filters and falls back to dropdowns when selection differs',async()=>{
 const {c,clicks}=variantContext();
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'26 mm',[],'4019238283891',true);
 assert.equal(result.offers[0].price,66.99);assert.equal(result.offers[0].ean,'4019238283891');assert.match(result.offers[0].url,/variantKey=1002/);assert.deepEqual(clicks,[]);
 const wrong=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'29 mm',[],'4019238283891',true);assert.equal(wrong.offers.length,0);
});

test('A changing selected SKU price is not accepted by the direct shortcut',async()=>{
 const {c,clicks}=variantContext();
 const schema=c.document.querySelectorAll('script[type="application/ld+json"]')[0];
 let changed=false;c.setTimeout=fn=>setImmediate(()=>{if(!changed){changed=true;const data=JSON.parse(schema.textContent);data.hasVariant[0].offers.price='73.99';schema.textContent=JSON.stringify(data);}fn();});
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'29 mm',[],'4019238283907',true);
 assert.equal(result.offers[0].price,73.99);assert.deepEqual(clicks,[],'Unsettled direct data must be confirmed again through explicit SKU mapping');
});

function familyContext(){
 const a=[],encode=value=>{const index=a.length;a.push(null);a[index]=Array.isArray(value)?value.map(encode):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)])):value;return index;};
 const variant=(key,ean)=>({referenceKey:key,advancedAttributes:{stdEan:{values:[{fieldSet:[[{value:ean}]],groupSet:[]}]}}});
 encode([{masterKey:'123',id:41,variants:[variant('1001','1234567890128')]},{masterKey:'123',id:42,variants:[variant('1002','9876543210982')]},{masterKey:'999',id:43,variants:[variant('other','9876543210982')]}]);
 const location={href:'https://www.bike-components.com/de-de/p/brand-model-123?variantKey=1001',pathname:'/de-de/p/brand-model-123'};
 const c=context({location,document:{querySelector:()=>({textContent:JSON.stringify(a)})}});vm.runInContext(readSource('extract.js')+read('shops/variants.js'),c);return {c,a,location};
}

test('EAN and legacy SKU resolve both colour product ID and size key only within the current product family',()=>{
 const {c,location}=familyContext();
 assert.equal(JSON.stringify(c.bikeComponentsVariantIdentity('','9876543210982')),JSON.stringify({key:'1002',productId:'42'}));
 let url=new URL(c.bikeComponentsVariantNavigation({query:'9876543210982',url:location.href}));assert.equal(url.searchParams.get('productId'),'42');assert.equal(url.searchParams.get('variantKey'),'1002');
 url=new URL(c.bikeComponentsVariantNavigation({query:'Brand Model',url:'https://www.bike-components.de/de/Brand/Model-p123/?o=1002-black-medium'}));assert.equal(url.searchParams.get('productId'),'42');assert.equal(url.searchParams.get('variantKey'),'1002');
 location.href=url.href;assert.equal(c.bikeComponentsVariantNavigation({query:'9876543210982',url:url.href}),'');
 assert.equal(c.bikeComponentsVariantIdentity('','0000000000000'),null);
});

test('Ambiguous family EANs never invent a colour or variant URL',()=>{
 const {c,a}=familyContext();
 const source=a.find(row=>row&&typeof row==='object'&&a[row.masterKey]==='123'&&String(a[row.id])==='42');
 const copy={...source,id:a.length};a.push(44);a.push(copy);
 assert.equal(c.bikeComponentsVariantIdentity('','9876543210982'),null);
 assert.equal(c.bikeComponentsVariantNavigation({query:'9876543210982',url:'https://www.bike-components.com/de-de/p/brand-model-123'}),'');
});

test('Controller follows only bounded same-product colour/size navigation, retaining expected EAN during name fallback',async()=>{
 const navigations=[],requests=[];let calls=0;
 const c=context({setTimeout:fn=>setImmediate(fn),clearTimeout:clearImmediate,searchPlatform:{runtime:{onMessage:{addListener(){}}},tabs:{async get(){return {url:'https://www.bike-components.com/de-de/p/brand-model-123'};},async update(_id,{url}){navigations.push(url);return {id:7,url};}}}});vm.runInContext(read('core/search-controller.js'),c);
 c.jobActive=()=>true;
 c.boundedMessage=async(_tab,data)=>{requests.push(data);return ++calls===1?{variantNavigation:'https://www.bike-components.com/de-de/p/brand-model-123?productId=42&variantKey=1002'}:{ready:true,offers:[{ean:'9876543210982',price:25}]};};
 const data={type:'detail',query:'Brand Model',url:'https://www.bike-components.de/de/Brand/Model-p123/'};
 const shop={id:'bike-components',host:'www.bike-components.com'};
 const result=await c.shopMessage({expectedEAN:'9876543210982'},shop,7,data,20000);
 assert.equal(result.offers[0].ean,'9876543210982');assert.equal(navigations.length,1);assert.equal(requests[1].expectedEAN,'9876543210982');assert.equal(requests[1].query,'Brand Model');
 c.boundedMessage=async()=>({variantNavigation:'https://www.bike-components.com/de-de/p/wrong-999?productId=42&variantKey=1002'});await c.shopMessage({},shop,7,data,20000);assert.equal(navigations.length,1,'A sibling of a different product is rejected');
 c.boundedMessage=async()=>({variantNavigation:'https://www.bike-components.com/de-de/p/brand-model-123?productId=42&variantKey=1002'});await c.shopMessage({},shop,7,data,20000);assert.equal(navigations.length,3,'A broken redirect cannot loop indefinitely');
});


test('Generic count notation normalizes navigation and matching without mixing different counts, models or pack quantities',()=>{
 const c=context();
 assert.ok(c.matches('Brand Record 13-fach Kassette','Brand Record Kassette 13s'));
 assert.equal(c.matches('Brand Record 12-fach Kassette','Brand Record Kassette 13s'),false);
 assert.equal(c.productSearchQuery('Brand Record Kassette 13s','10-33'),'Brand Record Kassette 13-fach');
 assert.equal(c.productNavigationQuery('Brand Model MK2 Ventile 60mm | schwarz'),'Brand Model MK2 Ventile schwarz');
 assert.equal(c.productNavigationQuery('Brand Gel 24x67ml 24er'),'Brand Gel 24x67ml 24er');
 assert.equal(c.productNavigationQuery('Brand CN-M9100 Kette 12-fach'),'Brand CN-M9100 Kette 12-fach');
 assert.ok(c.matches('Brand AX-13S','Brand AX-13S'));assert.equal(c.productCountNotation('AX-13S'),'AX-13S');
});


test('Known-EAN name listings keep dimensional candidates for detail verification instead of discarding their shorter card titles',()=>{
 const card={getAttribute:()=>'/de-de/p/flow-ventil-123',querySelector:s=>({textContent:s.includes('product-name')?'Acme Flow Ventil':s.includes('current-price')?'19,99 €':'schwarz'})};
 const unrelated={getAttribute:()=>'/de-de/p/other-wheel-999',querySelector:s=>({textContent:s.includes('product-name')?'Other Wheel':s.includes('current-price')?'9,99 €':'schwarz'})};
 const c=context({location:{hostname:'www.bike-components.com'},document:{querySelectorAll:s=>s.includes('product-card-link')?[card,unrelated]:[]}});
 vm.runInContext(read('shops/reader.js').split('function confirmBike24ProductMatch(')[0],c);
 assert.equal(c.bcCards('Acme Flow Ventil 60mm').length,0);
 const rows=c.bcCards('Acme Flow Ventil 60mm',8,'1234567890128');assert.equal(rows.length,1);assert.equal(rows[0].ean,undefined,'An expected EAN must not be assigned to an unverified card');
});


test('Completed reads without EAN still require a related product name and cannot make unrelated cheap items the best offer',()=>{
 const c=context();vm.runInContext(readSource('wishlist.js'),c);
 const shop={name:'bike-components',matchMode:'name-fallback',offers:[{name:'Gift voucher',price:1.99,priceKind:'exact',ean:'',identityStatus:'checked-missing',stock:'Auf Lager',url:'https://www.bike-components.com/de-de/p/gift-999'},{name:'Acme Flow Ventil',variant:'60 mm',price:25,priceKind:'exact',ean:'',identityStatus:'checked-missing',stock:'Auf Lager',url:'https://www.bike-components.com/de-de/p/flow-123'}]};
 const item={id:'one',query:'Acme Flow Ventil 60mm',ean:'1234567890128',useEAN:true,variant:'',shops:[shop]};
 shop.offers.push({...shop.offers[1],price:2,variant:'40 mm'});
 const checked=c.filterConflictingEANs([shop],item.ean,item)[0];assert.equal(checked.offers.length,1);assert.equal(checked.offers[0].price,25);assert.equal(checked.suggestions.length,1);assert.equal(checked.suggestions[0].variant,'40 mm','A related different size remains a suggestion, unrelated vouchers do not');
 const saved=c.verifiedWishlistItems([item]);assert.equal(saved[0].shops[0].offers.length,1,'Old saved false positives must be removed without another search');
});


test('Stored URL hints without EAN cannot reintroduce unrelated products after saved-result cleanup',async()=>{
 let cache;
 const api={runtime:{onMessage:{addListener(){}}},storage:{local:{async get(){return {productUrlCache:cache};}}}};
 const c=context({platform:api,setTimeout,clearTimeout});vm.runInContext(readSource('background.js'),c);
 const job={query:'Acme Flow Ventil 60mm',nameQuery:'Acme Flow Ventil 60mm',knownEAN:'',variant:'60 mm',knownShops:[]};
 cache={[c.productCacheKey(job)]:{'bike-components':[{name:'Gift voucher',price:1.99,priceKind:'exact',variant:'60 mm',url:'https://www.bike-components.com/de-de/p/gift-999'},{name:'Acme Flow Ventil',price:25,priceKind:'exact',variant:'60 mm',url:'https://www.bike-components.com/de-de/p/flow-123'}]}};
 await c.loadProductHints(job);assert.equal(job.knownShops.length,1);assert.equal(job.knownShops[0].offers.length,1);assert.equal(job.knownShops[0].offers[0].name,'Acme Flow Ventil');
});


test('Search parsing excludes recently viewed and recommendation cards, including on an empty results page',()=>{
 const card=(id,name)=>({getAttribute:()=>'/de-de/p/'+id,querySelector:s=>({textContent:s.includes('product-name')?name:s.includes('current-price')?'19,99 €':'schwarz'})});
 const real=card('actual-123','Acme Flow Ventil'),recent=card('recent-456','Acme Flow Ventil');let present=true;
 const c=context({location:{hostname:'www.bike-components.com',pathname:'/de-de/search'},document:{querySelector:()=>present?{querySelectorAll:()=>[real]}:null,querySelectorAll:()=>[recent,real]}});
 vm.runInContext(read('shops/reader.js').split('function confirmBike24ProductMatch(')[0],c);
 assert.equal(c.bcCards('Acme Flow Ventil',8,'1234567890128').length,1);assert.match(c.bcCards('Acme Flow Ventil')[0].url,/actual-123/);
 present=false;assert.equal(c.bcCards('Acme Flow Ventil',8,'1234567890128').length,0,'A matching recent item is still not a search result');
});


test('The same explicit bike-components SKU is one offer regardless of listing labels, preserving the more detailed selection',()=>{
 const c=context();
 const base={name:'Acme Flow Ventil',ean:'1234567890128',price:25,priceKind:'exact',stock:'Auf Lager',source:'Produktseite',url:'https://www.bike-components.com/de-de/p/flow-123?productId=42&variantKey=1002'};
 const specific={...base,variant:'schwarz | 60 mm',selection:[{kind:'option',id:'select-variant-picker',value:'902',text:'60 mm'}]};
 const simple={...base,variant:'schwarz',selection:[]};
 const rows=c.uniqueOffers([simple,specific]);assert.equal(rows.length,1);assert.equal(rows[0].variant,'schwarz | 60 mm');
 assert.equal(c.uniqueOffers([specific,{...simple,url:base.url.replace('1002','1003')}]).length,2,'Distinct explicit SKUs must remain separate even with the same GTIN');
 assert.equal(c.uniqueOffers([specific,{...simple,ean:'9876543210982'}]).length,2,'A contradictory GTIN must survive until the identity filter rejects it');
});
