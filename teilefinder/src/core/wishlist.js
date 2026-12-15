// Two fixed local lists share search results, URL hints and price history.
function wishlistListId(value){return value==='watch'?'watch':'buy';}
function wishlistListName(value){return wishlistListId(value)==='watch'?'Beobachten':'Einkaufsliste';}
function moveWishlistItem(items,id,list){return items.map(item=>item.id===id?{...item,list:wishlistListId(list)}:item);}
function parsePriceRange(value){
 const text=String(value??'').trim();if(!text)return {minPrice:null,maxPrice:null};
 const match=text.match(/^(\d+(?:[.,]\d{1,2})?)\s*(?:[-–]\s*(\d+(?:[.,]\d{1,2})?))?$/);
 if(!match)throw Error('Preis als Maximum oder Bereich eingeben, z. B. 10 oder 5-10.');
 const first=Number(match[1].replace(',','.')),second=match[2]===undefined?null:Number(match[2].replace(',','.'));
 if(!Number.isFinite(first)||second!==null&&(!Number.isFinite(second)||second<first))throw Error('Der Mindestpreis darf nicht über dem Maximum liegen.');
 return {minPrice:second===null?null:first,maxPrice:second===null?first:second};
}
function priceRangeText(item){return item.minPrice!=null?String(item.minPrice)+'-'+String(item.maxPrice):String(item.maxPrice??'');}
function withinPriceRange(price,item){return Number.isFinite(price)&&price>=(item.minPrice??0)&&price<=(item.maxPrice??Infinity);}
function priceFilteredSuggestions(suggestions,range){
 const bounded=range.minPrice!=null||range.maxPrice!=null;
 return suggestions.filter(o=>!bounded||withinPriceRange(o.price,range));
}
function inputPriceRange(input){try{const value=parsePriceRange(input.value);input.setCustomValidity('');return value;}catch(error){input.setCustomValidity(error.message);return null;}}
function verifiedWishlistItems(items){return items.map(item=>({...item,list:wishlistListId(item.list),shops:filterConflictingEANs(item.shops||[],item.useEAN===false?'':item.ean,item)}));}
// Use exactly the offers displayed in shop lists. This is presentation only:
// Completion flags and freshness do not hide rows; explicit EAN conflicts do.
function allShopsHaveDisplayedOffers(shops,item={}){
 return ['BIKE24','Bike-Discount','bike-components','r2-bike'].every(name=>
  (filterConflictingEANs(shops,item.useEAN===false?'':item.ean,item).find(shop=>shop.name===name)?.offers||[]).some(offer=>
   Number.isFinite(offer.price)&&withinPriceRange(offer.price,item)&&variantMatches(offer,item.variant)));
}

// Retain all candidates in storage; presentation follows the current filters.
function displayedShopOffers(shop,item={}){
 const rows=uniqueOffers(filterConflictingEANs([shop],item.useEAN===false?'':item.ean,item)[0].offers||[]).filter(offer=>Number.isFinite(offer.price)&&withinPriceRange(offer.price,item)&&variantMatches(offer,item.variant));
 if(shop.comparisonMode!=='cheapest')return rows;
 const exact=rows.filter(offer=>offer.priceKind==='exact');
 const available=exact.filter(offer=>deliverable(offer.stock));
 // Unavailable matches stay inspectable if this shop has no deliverable offer.
 return (available.length?available:exact).sort((a,b)=>a.price-b.price).slice(0,1);
}

function cheapestWishlist(items){
 const rows=items.map(item=>{
  const matching=filterConflictingEANs(item.shops||[],item.useEAN===false?'':item.ean,item).flatMap(shop=>(shop.stale?[]:shop.offers||[]).filter(o=>Number.isFinite(o.price)&&o.price>0&&o.priceKind==='exact'&&variantMatches(o,item.variant)).map(o=>({...o,shop:shop.name})));
  const inRange=matching.filter(o=>withinPriceRange(o.price,item));
  const candidates=inRange.filter(o=>deliverable(o.stock));candidates.sort((a,b)=>a.price-b.price);
  const missingMessage=inRange.length?(inRange.some(o=>!o.stock||/nicht auslesbar|unbekannt/i.test(o.stock))?'Lagerstatus unbekannt':'Nicht lieferbar'):matching.length?'Kein passendes Angebot im Preisbereich':item.checkedAt?'Kein passendes Angebot':'Noch nicht geprüft';
  return {item,best:candidates[0]||null,hasMatchingOffer:inRange.length>0,availableShops:new Set(candidates.map(offer=>offer.shop)).size,missingMessage};
 });
 const total=Math.round(rows.reduce((sum,row)=>sum+(row.best?.price||0),0)*100)/100;
 return {rows,total,complete:rows.length>0&&rows.every(row=>!!row.best),missing:rows.filter(row=>!row.best).length};
}

function validWishlistSort(value){return ['added','name','price','shop'].includes(value)?value:'added';}
function sortWishlistItems(items,mode='added'){
 mode=validWishlistSort(mode);if(mode==='added')return items.slice();
 const compare=new Intl.Collator('de',{sensitivity:'base',numeric:true,ignorePunctuation:true}).compare;
 const rows=cheapestWishlist(items).rows.map((row,index)=>({...row,index}));
 return rows.sort((a,b)=>{
  // Unmatched/unavailable articles and their suggestions form a stable tail.
  if(!a.best||!b.best)return a.best?-1:b.best?1:a.index-b.index;
  if(mode==='price'&&a.best?.price!==b.best?.price)return (a.best?.price??Infinity)-(b.best?.price??Infinity);
  if(mode==='shop'){
   const shop=compare(a.best?.shop||'',b.best?.shop||'');if(shop)return shop;
  }
  return compare(a.item.query,b.item.query)||a.index-b.index;
 }).map(row=>row.item);
}

function renameWishlistItem(items,id,query){
 const name=query.trim();
 if(!name||name.length>160)throw Error('Ungültiger Produktname');
 return items.map(item=>item.id===id&&item.query!==name?{...item,query:name,shops:[],checkedAt:null}:item);
}

function applyWishlistSearch(items,id,shops,checkedAt){
 return items.map(item=>{if(item.id!==id)return item;const shared=shareVariantEAN(mergeShopResults(item.shops||[],shops),item.variant,item.useEAN===false?'':item.ean);return {...item,ean:item.useEAN===false?(item.ean||shared.ean):shared.ean,shops:filterConflictingEANs(shared.shops,item.useEAN===false?'':shared.ean,item),checkedAt};});
}

function mergeShopResults(previous,incoming){
 const byName=new Map(previous.map(shop=>[shop.name,shop]));
 for(const shop of incoming){const old=byName.get(shop.name);byName.set(shop.name,!shop.offers?.length&&old?.offers?.length?{...old,stale:true,done:true,message:'Vorherige Ergebnisse · aktuell nicht bestätigt. '+(shop.message||'')}:shop);}
 return [...byName.values()];
}

function wishlistShopEntries(items,name,activeId='',live=new Map()){
 return items.map(item=>{const shop=(item.id===activeId?live.get(name):null)||(item.shops||[]).find(s=>s.name===name)||{name,offers:[],suggestions:[],message:'Noch nicht geprüft.'};return {item,shop:filterConflictingEANs([shop],item.useEAN===false?'':item.ean,item)[0]};});
}

// Reuse known product URLs for direct EAN searches as well as wishlist refreshes.
// These are hints only: the background reader verifies the EAN again on the page.
function knownSearchShops(current,items,ean){
 const groups=new Map(current.map(shop=>[shop.name,{name:shop.name,comparisonMode:shop.comparisonMode,offers:[...(shop.offers||[]),...(shop.suggestions||[]).filter(offer=>offer.identityStatus==='unverified'||offer.identityStatus==='checked-missing')]}]));
 if(validEAN(ean))for(const item of items)for(const shop of item.shops||[]){
  const offers=(shop.offers||[]).filter(o=>equivalentEANs(o.ean,ean));
  if(!offers.length)continue;
  if(!groups.has(shop.name))groups.set(shop.name,{name:shop.name,offers:[]});
  groups.get(shop.name).offers.push(...offers);
 }
 return [...groups.values()].map(shop=>({...shop,offers:uniqueOffers(shop.offers)}));
}


function wishlistPriceRows(entries,item){
 return entries.flatMap(({shop})=>displayedShopOffers(shop||{},item).map(offer=>({shop,offer}))).sort((a,b)=>a.offer.price-b.offer.price||a.shop.name.localeCompare(b.shop.name));
}


function shopWishlistSummary(entries){
 let total=0,available=0;
 for(const {item,shop} of entries){
  const prices=(shop.stale?[]:filterConflictingEANs([shop],item.useEAN===false?'':item.ean,item)[0].offers||[]).filter(offer=>offer.priceKind==='exact'&&withinPriceRange(offer.price,item)&&variantMatches(offer,item.variant)&&deliverable(offer.stock)).map(offer=>offer.price);
  if(prices.length){total+=Math.min(...prices);available++;}
 }
 return {total:Math.round(total*100)/100,available,count:entries.length};
}
