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
 assert.equal(result.offers.length,1);const offer=result.offers[0];assert.equal(offer.price,66.99);assert.equal(offer.stock,'Ausverkauft');assert.equal(offer.ean,'4019238283891');assert.match(offer.variant,/26-622/);assert.match(offer.url,/variantKey=1002/);assert.equal(offer.selection[0].value,'902');assert.deepEqual(clicks,['902']);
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
 assert.equal(result.offers[0].price,66.99);assert.equal(result.offers[0].ean,'4019238283891');assert.match(result.offers[0].url,/variantKey=1002/);assert.deepEqual(clicks,['902']);
 const wrong=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'29 mm',[],'4019238283891',true);assert.equal(wrong.offers.length,0);
});

test('A changing selected SKU price is not accepted by the direct shortcut',async()=>{
 const {c,clicks}=variantContext();
 const schema=c.document.querySelectorAll('script[type="application/ld+json"]')[0];
 let changed=false;c.setTimeout=fn=>setImmediate(()=>{if(!changed){changed=true;const data=JSON.parse(schema.textContent);data.hasVariant[0].offers.price='73.99';schema.textContent=JSON.stringify(data);}fn();});
 const result=await c.bikeComponentsModernVariants({name:'Brand Model 200'},'29 mm',[],'4019238283907',true);
 assert.equal(result.offers[0].price,73.99);assert.deepEqual(clicks,['901'],'Unsettled direct data must use the regular variant confirmation');
});
