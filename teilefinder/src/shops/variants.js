// Runs on the product page; no cart or checkout actions.
// Saved choices are hints, matched only inside the shop's product controls.
function savedChoice(choices,saved,textKey='text'){
 if(!saved)return null;
 const textMatches=choice=>!saved.text||String(choice[textKey]||'').trim().toLowerCase()===saved.text.trim().toLowerCase();
 return choices.find(choice=>choice.id&&choice.id===saved.id&&textMatches(choice))||choices.find(choice=>choice.value===saved.value&&textMatches(choice))||(saved.text?choices.find(textMatches):null);
}
// Stop only on a freshly read exact variant identity, never on datasheet hints.
function confirmedVariantEAN(offer,ean,requested){
 return !!ean&&typeof equivalentEANs==='function'&&equivalentEANs(offer.ean,ean)&&offer.eanEvidence!=='datasheet'&&offer.priceKind==='exact'&&Number.isFinite(offer.price)&&offer.price>0&&!!offer.stock&&!/nicht auslesbar|unbekannt/i.test(offer.stock)&&variantMatches(offer,requested);
}
async function bikeDiscountVariants(fallback,requested,savedSelection=[],requestedEAN=''){
 const picker=document.querySelector('#productDetailConfiguratorOptions');
 if(!picker)return [];
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 if(picker.getAttribute('aria-expanded')!=='true')picker.click();
 const deadline=Date.now()+3000;
 while(!document.querySelector('.nele-product-detail-configurator-option input[type="radio"]')&&Date.now()<deadline)await pause(150);
 const variants=[...document.querySelectorAll('.nele-product-detail-configurator-option input[type="radio"]')].map(input=>({id:input.id,text:input.parentElement.querySelector('label')?.innerText.trim(),disabled:input.disabled})).filter(v=>v.id&&v.text);
 const color=typeof productColor==='function'?productColor():'';
 const rows=[];rows.inspectionComplete=variants.length>0;rows.readIssue=variants.length?'noMatchingOption':'optionsMissing';
 const matching=variants.filter(v=>!requested||variantMatches({...fallback,variant:[v.text,color].filter(Boolean).join(' · ')},requested)),saved=savedChoice(matching,savedSelection.find(s=>s.kind==='radio'));
 for(const variant of (saved?(requestedEAN?[saved,...matching.filter(v=>v!==saved)]:[saved]):matching).slice(0,8)){
  if(variant.disabled)continue;
  const livePicker=document.querySelector('#productDetailConfiguratorOptions');
  if(!livePicker)continue;
  if(livePicker.getAttribute('aria-expanded')!=='true')livePicker.click();
  const input=document.getElementById(variant.id);
  const label=input?.parentElement.querySelector('label');
  if(!label)continue;
  const selectedText=livePicker.innerText?.trim()||'';
  if(!input.checked||!(typeof variantMatches==='function'?variantMatches({name:'',variant:selectedText},variant.text):selectedText.toLowerCase().includes(variant.text.toLowerCase())))label.click();
  // Selection and price update asynchronously. Require a settled selected variant.
  await pause(700);
  let previous='',stable=0,current,reapplied=false;
  // Background tabs throttle timers: allow two matching observations to settle.
  const until=Date.now()+12000,reapplyAfter=Date.now()+1000;
  while(Date.now()<until){
   const selected=document.querySelector('#productDetailConfiguratorOptions')?.innerText.trim()||'';
   const price=document.querySelector('.product-detail-price')?.innerText.trim()||'';
   const stock=typeof bikeDiscountStock==='function'?bikeDiscountStock():document.querySelector('.nele-product-availability-info')?.innerText.trim()||'';
   const ean=typeof currentProductEAN==='function'?currentProductEAN():'';
   const signature=JSON.stringify([selected,price,stock,ean]);
   const liveInput=document.getElementById(variant.id);
   const chosen=liveInput?.checked&&(typeof variantMatches==='function'?variantMatches({name:'',variant:selected},variant.text):selected.toLowerCase().includes(variant.text.toLowerCase()));
   // A browser-restored checked radio does not prove the shop processed it.
   // Retry the label once if initialization swallowed the first choice event.
   if(!chosen&&liveInput?.checked&&!reapplied&&Date.now()>=reapplyAfter){
    reapplied=true;liveInput.parentElement.querySelector('label')?.click();previous='';stable=0;await pause(250);continue;
   }
   stable=chosen&&signature===previous?stable+1:0;previous=signature;
   const amount=bikeDiscountVariantPrice(price);
   rows.readIssue=!chosen?'selectionUnconfirmed':amount===null?'priceMissing':/^ab\s/i.test(price)?'fromPrice':!stock?'stockMissing':'selectionUnsettled';
   if(stable>=1&&amount!==null&&!/^ab\s/i.test(price)&&stock){current={price:amount,stock:stockText(stock),ean};break;}
   await pause(250);
  }
  if(current)rows.push({...fallback,ean:current.ean||'',name:document.querySelector('h1')?.innerText.trim()||fallback.name,variant:/^EAN/.test(fallback.variant)?'EAN im Shop prüfen · '+variant.text:[variant.text,color].filter(Boolean).join(' · '),price:current.price,priceKind:'exact',stock:current.stock,url:location.href,source:'Firefox · ausgewählte Produktvariante',selection:[{kind:'radio',id:variant.id,value:variant.id,text:variant.text}]});
  if(rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested)))break;
 }
 if(rows.length)rows.readIssue='';return rows;
}
function bikeDiscountVariantPrice(text){
 // Ignore tax/footnote text; never choose among multiple monetary amounts.
 const amounts=[...String(text||'').matchAll(/(\d{1,5}(?:\.\d{3})*,\d{2})\s*€/g)];
 return amounts.length===1?euro(amounts[0][1]):null;
}

// Native product selectors, including dependent size / color / capacity dropdowns.
function productDropdowns(){
 return [...document.querySelectorAll('select')].filter(select=>{
  if(select.id==='variant'&&select.closest('#add-to-cart'))return false;
  // BIKE24 can present product options as chips while retaining a hidden
  // native selector. Its option-dropdown identity excludes quantity controls.
  const bike24Option=location.hostname?.replace(/^www\./,'')==='bike24.de'&&select.matches?.('[data-testid^="option-dropdown"]');
  if(select.disabled||select.multiple||(!select.getClientRects().length&&!bike24Option))return false;
  const label=[...(select.labels||[])].map(l=>l.textContent).join(' ');
  const identity=[select.name,select.id,label,select.getAttribute?.('aria-label')||''].join(' ');
  if(/quantity|menge|sort|filter|country|land|shipping/i.test(identity)||/^anzahl$/i.test(label.trim()))return false;
  return select.matches?.('[data-testid^="option-dropdown"]')||/größe|groesse|size|farbe|color|colour|volumen|volume|capacity|inhalt|länge|laenge|length|breite|width|ausführung|ausfuehrung|variant|variation|eigenschaft/i.test(identity)||!!select.closest('.variations, .variation, .product-detail-configurator, [data-variation]');
 });
}
function selectProductOption(select,choice,bike24){
 // Use a visible semantic option when a chip interface hides the native select.
 // This lets the page's own handler update dependent options and availability.
 if(bike24&&!select.getClientRects().length){
  const label=(select.getAttribute?.('aria-label')||[...(select.labels||[])].map(l=>l.textContent.trim()).join(' ')).trim();
  const group=label&&[...document.querySelectorAll('[role="radiogroup"]')].find(g=>g.getAttribute('aria-label')?.trim()===label&&g.getClientRects().length);
  const chip=group&&[...group.querySelectorAll('button[role="radio"]')].find(b=>!b.disabled&&b.getClientRects().length&&(b.getAttribute('aria-label')||b.textContent).trim()===choice.text);
  if(chip){chip.click();return;}
 }
 select.value=choice.value;if(!bike24)select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));
}
async function dropdownVariants(fallback,requested='',savedSelection=[],requestedEAN=''){
 const bike24=typeof location.hostname==='string'&&location.hostname.replace(/^www\./,'')==='bike24.de';
 const release=bike24?guardBike24Purchase():()=>{};
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const rows=[];let attempted=0,savedApplied=false;
 const options=select=>[...select.options].filter(o=>!o.disabled&&o.value&&!/bitte|wählen|waehlen|choose|select|auswahl/i.test(o.textContent)).map(o=>({value:o.value,text:shopLabelText(o.textContent)}));
 async function visit(depth,labels,skuState={allowURLSKU:true,url:location.href},restore=false){
  if(attempted>=24||rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested)))return;
  const selects=productDropdowns();
  if(depth<selects.length){
   let choices=options(selects[depth]).filter(choice=>selects.length!==1||!requested||variantMatches({...fallback,variant:[fallback.baseVariant,choice.text].filter(Boolean).join(' · ')},requested));
   if(restore){const select=selects[depth],saved=savedSelection.find(s=>(!s.kind||s.kind==='select')&&((s.id&&s.id===select.id)||(s.name&&s.name===select.name)||(s.label&&s.label===(select.getAttribute?.('aria-label')||[...(select.labels||[])].map(l=>l.textContent.trim()).join(' '))))),choice=savedChoice(choices,saved);if(!choice)return;choices=[choice];}
   for(const choice of choices){
    if(attempted>=24||rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested)))break;
    const select=productDropdowns()[depth];
    if(!select||![...select.options].some(o=>o.value===choice.value&&!o.disabled))continue;
    const beforeURL=location.href,beforeSelection=JSON.stringify(productDropdowns().map(select=>[select.id,select.value]));
    selectProductOption(select,choice,bike24);
    await pause(700);
    const refreshed=productDropdowns()[depth];if(!refreshed||refreshed.value!==choice.value)continue;
    const label=[...(select.labels||[])].map(l=>l.textContent.trim()).join(' ')||select.getAttribute?.('aria-label')||'';
    const changed=beforeSelection!==JSON.stringify(productDropdowns().map(select=>[select.id,select.value]));
    await visit(depth+1,[...labels,(label?label+': ':'')+choice.text.replace(/\s*-\s*zzgl\..*$/i,'')],{allowURLSKU:location.href!==beforeURL||(!changed&&skuState.allowURLSKU),url:beforeURL},restore);
   }
   return;
  }
  if(!labels.length)return;
  if(bike24&&typeof openBike24DataSheet==='function')await openBike24DataSheet();
  attempted++;if(restore)savedApplied=true;
  let previous='',stable=0;
  for(let i=0;i<20;i++){
   const priceNode=location.hostname?.replace(/^www\./,'')==='bike-discount.de'?document.querySelector('.product-detail-price'):document.querySelector('#add-to-cart .price__value, .product-detail-price, [itemprop="offers"] [itemprop="price"], .product-info .price, #buy_form .price, #product-offer [itemprop="price"], .product-price');
   const priceText=(priceNode?.innerText||priceNode?.textContent||'').trim()||priceNode?.getAttribute('content')||'';
   const stockNode=document.querySelector('#add-to-cart .product-availability, .nele-product-availability-info, .delivery-status, .availability, .delivery-time, .delivery');
   const stock=stockText(stockNode?.innerText||stockNode?.textContent||'');
   const selection=productDropdowns().map(select=>[select.id,select.value]);
   const allowURLSKU=skuState.allowURLSKU||location.href!==skuState.url;
   const ean=typeof currentProductEAN==='function'?currentProductEAN({allowURLSKU}):'';
   const signature=JSON.stringify([priceText,stock,ean,selection]);stable=signature===previous?stable+1:0;previous=signature;
   const match=priceText.match(/(\d{1,5}(?:\.\d{3})*,\d{2})\s*€/);
   const price=match?euro(match[1]):priceNode?.getAttribute('content')?euro(priceNode.getAttribute('content')):null;
   if(stable>=2&&price!==null&&!/^ab\s/i.test(priceText)&&!document.querySelector(bike24?'#add-to-cart [aria-busy="true"]':'[aria-busy="true"]')&&!(bike24&&/Bitte Option wählen/i.test(stockNode?.textContent||stockNode?.innerText||''))){
    rows.push({...fallback,ean,eanEvidence:ean?'selected':undefined,variant:(/^EAN/.test(fallback.variant)?'EAN im Shop prüfen · ':'')+labels.join(' · '),price,priceKind:'exact',stock,url:location.href,source:'Firefox · ausgewählte Produktvariante',selection:productDropdowns().map(select=>({kind:'select',id:select.id,name:select.name||'',label:select.getAttribute?.('aria-label')||[...(select.labels||[])].map(l=>l.textContent.trim()).join(' '),value:select.value,text:shopLabelText([...select.options].find(option=>option.value===select.value)?.textContent||'')}))});break;
   }
   await pause(250);
  }
 }
 try{if(savedSelection.length)await visit(0,[],undefined,true);if(!savedApplied||(requestedEAN&&!rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested))))await visit(0,[]);return {offers:dedupe(rows),limited:attempted>=24,inspectionComplete:savedApplied};}finally{release();}
}

async function bikeComponentsVariants(fallback,requested,savedSelection=[],requestedEAN=''){
 const picker=document.querySelector('.pdp-variant-button[role="combobox"][aria-controls="options-list"]');
 if(!picker)return {offers:[],limited:false};
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const selectedLabel=[...document.querySelectorAll('.pdp-variant-button[aria-controls="options-list"] .pdp-variant-label')].map(n=>String(n.textContent||'').trim()).filter(Boolean).join(' | ');
 const selectedPrice=document.querySelector('[data-test="auto-product-price"]')?.innerText||'';
 const selectedStock=document.querySelector('.stock-status')?.innerText||'';
 const selectedAmount=selectedPrice.match(/(\d{1,5}(?:\.\d{3})*,\d{2})\s*€/);
 const savedOption=savedSelection.find(s=>s.kind==='option');
 if((requested||savedOption)&&(!savedOption||selectedLabel===savedOption.text)&&selectedLabel&&variantMatches({...fallback,variant:selectedLabel},requested)&&selectedAmount&&selectedStock&&!/^ab\s/i.test(selectedPrice)){
  const selectedOffer={...fallback,ean:typeof currentProductEAN==='function'?currentProductEAN():'',selection:[{kind:'option',id:picker.getAttribute('aria-activedescendant')||savedOption?.id||'',value:picker.getAttribute('aria-activedescendant')||savedOption?.value||'',text:selectedLabel}],variant:selectedLabel,price:euro(selectedAmount[1]),priceKind:'exact',stock:stockText(selectedStock),url:location.href,source:'Firefox · ausgewählte Produktvariante'};
  if(!requestedEAN||confirmedVariantEAN(selectedOffer,requestedEAN,requested))return {offers:[selectedOffer],limited:false};
 }
 if(picker.getAttribute('aria-expanded')!=='true')picker.click();
 const deadline=Date.now()+3000;
 while(!document.querySelector('#options-list [role="option"]')&&Date.now()<deadline)await pause(150);
 const choices=[...document.querySelectorAll('#options-list [role="option"]')].map(n=>({id:n.id,label:n.getAttribute('data-label')||n.innerText.trim(),disabled:n.getAttribute('aria-disabled')==='true'})).filter(v=>v.id&&v.label);
 const rows=[];
 const matching=choices.filter(v=>!requested||variantMatches({...fallback,variant:v.label},requested)),saved=savedChoice(matching,savedOption,'label');
 for(const choice of (saved?(requestedEAN?[saved,...matching.filter(v=>v!==saved)]:[saved]):matching).slice(0,24)){
  if(choice.disabled)continue;
  if(picker.getAttribute('aria-expanded')!=='true')picker.click();
  const option=document.getElementById(choice.id);if(!option)continue;if(picker.getAttribute('aria-activedescendant')!==choice.id||option.getAttribute('aria-selected')!=='true')option.click();
  await pause(700);
  let previous='',stable=0;
  for(let i=0;i<24;i++){
   const price=document.querySelector('[data-test="auto-product-price"]')?.innerText.trim()||'';
   const stock=document.querySelector('.stock-status')?.innerText.trim()||'';
   const selected=picker.getAttribute('aria-activedescendant')===choice.id&&document.getElementById(choice.id)?.getAttribute('aria-selected')==='true';
   const ean=typeof currentProductEAN==='function'?currentProductEAN():'';
   const signature=JSON.stringify([price,stock,ean,selected]);stable=selected&&signature===previous?stable+1:0;previous=signature;
   const match=price.match(/(\d{1,5}(?:\.\d{3})*,\d{2})\s*€/),amount=match?euro(match[1]):null;
   if(stable>=2&&amount!==null&&stock&&!/^ab\s/i.test(price)){
    rows.push({...fallback,ean,selection:[{kind:'option',id:choice.id,value:choice.id,text:choice.label}],name:document.querySelector('h1')?.innerText.trim()||fallback.name,variant:(/^EAN/.test(fallback.variant)?'EAN im Shop prüfen · ':'')+choice.label,price:amount,priceKind:'exact',stock:stockText(stock),url:location.href,source:'Firefox · ausgewählte Produktvariante'});break;
   }
   await pause(250);
  }
  if(rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested)))break;
 }
 return {offers:dedupe(rows),limited:choices.length>24&&!rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested))};
}

// Keep purchase events separate from BIKE24 variant change events. Installed
// only while inspecting options and always removed afterwards.
function guardBike24Purchase(){
 const block=event=>{
  const control=event.target?.closest?.('button, input[type="submit"], a');
  const purchase=event.type==='submit'||control&&/warenkorb|add.?to.?cart|basket/i.test([control.textContent,control.value,control.id,control.name,control.getAttribute?.('data-testid'),control.getAttribute?.('href')].join(' '));
  if(purchase){event.preventDefault();event.stopImmediatePropagation();}
 };
 document.addEventListener('submit',block,true);document.addEventListener('click',block,true);
 return ()=>{document.removeEventListener('submit',block,true);document.removeEventListener('click',block,true);};
}

// Current bike-components pages use Scayle variant keys and labelled radio
// options. Read the selected SKU's schema only, never a sibling's GTIN/price.
function bikeComponentsVariantKey(value){
 if(!value)return '';
 try{
  // Nuxt serialises explicit record fields as indexes into a flat data array.
  // Resolve only id/referenceKey primitives; do not infer IDs by array order.
  const data=JSON.parse(document.querySelector('#__NUXT_DATA__')?.textContent||'null');
  if(!Array.isArray(data))return '';
  const keys=new Set(data.filter(row=>row&&typeof row==='object'&&!Array.isArray(row)&&Number.isInteger(row.id)&&Number.isInteger(row.referenceKey)&&String(data[row.id])===String(value)&&typeof data[row.referenceKey]==='string').map(row=>data[row.referenceKey]));
  return keys.size===1?[...keys][0]:'';
 }catch{return '';}
}
// Resolve only explicit variants of this product family from the flat Nuxt
// payload. The sibling product ID selects colour; referenceKey selects size.
function bikeComponentsVariantIdentity(key='',ean=''){
 try{
  const family=location.pathname.match(/-(\d+)\/?$/)?.[1],a=JSON.parse(document.querySelector('#__NUXT_DATA__')?.textContent||'null');
  if(!family||!Array.isArray(a))return null;
  const values=(index,seen=new Set(),depth=0)=>{
   if(!Number.isInteger(index)||index<0||index>=a.length||depth>12||seen.has(index))return [];
   seen.add(index);const row=a[index];
   if(typeof row==='string'||typeof row==='number')return [String(row)];
   if(Array.isArray(row))return row.flatMap(n=>values(n,seen,depth+1));
   if(!row||typeof row!=='object')return [];
   return ['value','fieldSet','groupSet'].filter(k=>Number.isInteger(row[k])).flatMap(k=>values(row[k],seen,depth+1));
  };
  const found=[];
  for(const parent of a){
   if(!parent||typeof parent!=='object'||String(a[parent.masterKey])!==family||!Array.isArray(a[parent.variants]))continue;
   const productId=String(a[parent.id]);if(!/^\d+$/.test(productId))continue;
   for(const index of a[parent.variants]){
    const variant=a[index],variantKey=variant&&a[variant.referenceKey];if(typeof variantKey!=='string')continue;
    const attrs=a[variant.advancedAttributes],attribute=attrs&&a[attrs.stdEan],ids=attribute?values(attribute.values):[];
    if(ean?ids.some(id=>equivalentEANs(id,ean)):key&&variantKey===key)found.push({key:variantKey,productId});
   }
  }
  const unique=[...new Map(found.map(row=>[JSON.stringify(row),row])).values()];return unique.length===1?unique[0]:null;
 }catch{return null;}
}
function bikeComponentsVariantNavigation(data){
 const current=new URL(location.href),saved=new URL(data.url||location.href);
 const key=saved.searchParams.get('variantKey')||saved.searchParams.get('o')?.match(/^(\d+)/)?.[1]||'';
 const target=bikeComponentsVariantIdentity('',validEAN(data.query)||validEAN(data.expectedEAN))||bikeComponentsVariantIdentity(key);
 if(!target||target.key===current.searchParams.get('variantKey')&&target.productId===current.searchParams.get('productId'))return '';
 current.search='';current.searchParams.set('productId',target.productId);current.searchParams.set('variantKey',target.key);return current.href;
}
function bikeComponentsCurrentOffer(fallback,selection=[]){
 const selected=selection[0]?.value||document.querySelector('#select-variant-picker-listbox input:checked')?.value;
 const key=bikeComponentsVariantKey(selected)||new URL(location.href).searchParams.get('variantKey'),products=[];
 const visit=(value,group)=>{
  if(!value||typeof value!=='object')return;
  if(Array.isArray(value)){value.forEach(item=>visit(item,group));return;}
  if([].concat(value['@type']||[]).includes('ProductGroup'))group=value;
  if([].concat(value['@type']||[]).includes('Product')&&value.offers)products.push({product:value,group});
  for(const item of Object.values(value))visit(item,group);
 };
 for(const script of document.querySelectorAll('script[type="application/ld+json"]')){try{visit(JSON.parse(script.textContent),null);}catch{}}
 const chosen=key?products.filter(({product})=>String(product.sku)===key):products.length===1?products:[];
 if(chosen.length!==1)return null;
 const {product,group}=chosen[0],offers=[].concat(product.offers||[]),priced=offers.filter(o=>o.priceCurrency==='EUR'&&euro(o.price)!==null);
 if(priced.length!==1)return null;
 const offer=priced[0],price=euro(offer.price),status=String(offer.availability||'').split('/').pop();
 const stock={InStock:'Auf Lager',OutOfStock:'Ausverkauft',SoldOut:'Ausverkauft',PreOrder:'Vorbestellung',BackOrder:'Nachbestellung',LimitedAvailability:'Begrenzt verfügbar'}[status]||'Lagerstatus nicht auslesbar';
 const name=group?.name||product.name||fallback.name,url=new URL(location.href);if(key){url.searchParams.set('variantKey',key);const identity=bikeComponentsVariantIdentity(key);if(identity)url.searchParams.set('productId',identity.productId);}
 return {...fallback,name,ean:productEAN(product,offer),variant:[product.color||group?.color,...selection.map(s=>s.text)].filter(Boolean).join(' | ')||product.size||'',selection,price,priceKind:'exact',stock,url:url.href,source:'Produktseite'};
}
async function bikeComponentsModernVariants(fallback,requested,savedSelection=[],requestedEAN='',direct=false){
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const picker=()=>document.querySelector('#select-variant-picker');
 const initial=picker();
 // A saved variant URL already selects a concrete SKU. Confirm its current
 // schema and visible caption twice before doing any dropdown work.
 const urlKey=new URL(location.href).searchParams.get('variantKey');
 if(direct&&urlKey){
  const current=()=>{
   const offer=bikeComponentsCurrentOffer(fallback);
   if(!offer||new URL(offer.url).searchParams.get('variantKey')!==urlKey||offer.stock==='Lagerstatus nicht auslesbar')return null;
   const caption=(picker()?.textContent||'').replace(/\s+/g,' ').trim();
   const row={...offer,variant:[offer.variant,caption].filter(Boolean).join(' | ')};
   return variantMatches(row,requested)&&(!requestedEAN||equivalentEANs(row.ean,requestedEAN))?row:null;
  };
  const first=current();
  if(first){
   await pause(150);const second=current();
   const signature=row=>JSON.stringify([row.ean,row.variant,row.price,row.stock,row.url]);
   if(second&&signature(first)===signature(second))return {ready:true,offers:[second],inspectionComplete:true};
  }
 }
 if(!initial){const offer=bikeComponentsCurrentOffer(fallback);return {ready:!!offer,offers:offer&&variantMatches(offer,requested)&&(!requestedEAN||equivalentEANs(offer.ean,requestedEAN))?[offer]:[],inspectionComplete:!!offer};}
 const options=()=>{const id=picker()?.getAttribute('aria-controls');return id?[...document.getElementById(id)?.querySelectorAll('[role="option"]')||[]]:[];};
 const open=async()=>{if(picker()?.getAttribute('aria-expanded')!=='true')picker()?.click();for(let i=0;i<12&&!options().length;i++)await pause(100);};
 await open();
 const choices=options().map(node=>({value:node.querySelector('input[type="radio"]')?.value,text:(node.textContent||'').trim(),disabled:node.getAttribute('aria-disabled')==='true'})).filter(c=>c.value&&c.text);
 const color=bikeComponentsCurrentOffer(fallback)?.variant||'';
 const matching=choices.filter(c=>!requested||variantMatches({name:fallback.name,variant:color+' | '+c.text},requested));
 const saved=savedChoice(matching,savedSelection.find(s=>s.kind==='option'),'text');
 const ordered=saved?[saved,...matching.filter(c=>c!==saved)]:matching,rows=[];
 // The radio IDs explicitly map to SKU records; stable per-SKU schema data
 // needs no click on every size (including unavailable options).
 const mapped=()=>ordered.length&&ordered.length<=24?ordered.map(choice=>bikeComponentsVariantKey(choice.value)?bikeComponentsCurrentOffer(fallback,[{kind:'option',id:'select-variant-picker',value:choice.value,text:choice.text}]):null):[];
 const first=mapped();
 if(first.length&&first.every(Boolean)){
  await pause(150);const second=mapped();
  const signature=items=>JSON.stringify(items.map(o=>o&&[o.ean,o.variant,o.price,o.stock,o.url]));
  if(second.every(Boolean)&&signature(first)===signature(second))return {ready:true,offers:dedupe(second.filter(o=>variantMatches(o,requested)&&(!requestedEAN||equivalentEANs(o.ean,requestedEAN)))),inspectionComplete:true};
 }
 for(const choice of ordered.filter(c=>!c.disabled).slice(0,24)){
  await open();const node=options().find(n=>n.querySelector('input[type="radio"]')?.value===choice.value);if(!node)continue;
  const before=new URL(location.href).searchParams.get('variantKey'),wasSelected=node.getAttribute('aria-selected')==='true';
  node.click();await pause(350);
  let previous='',stable=0;
  for(let attempt=0;attempt<20;attempt++){
   const label=(picker()?.textContent||'').trim(),key=new URL(location.href).searchParams.get('variantKey');
   const selection=[{kind:'option',id:'select-variant-picker',value:choice.value,text:choice.text}];
   const offer=label===choice.text&&(wasSelected||key!==before||bikeComponentsVariantKey(choice.value))?bikeComponentsCurrentOffer(fallback,selection):null;
   const signature=offer?JSON.stringify([offer.ean,offer.price,offer.stock,offer.url]):'';
   stable=signature&&signature===previous?stable+1:0;previous=signature;
   if(offer&&stable>=2){if(variantMatches(offer,requested)&&(!requestedEAN||equivalentEANs(offer.ean,requestedEAN)))rows.push(offer);break;}
   await pause(150);
  }
  if(rows.some(row=>confirmedVariantEAN(row,requestedEAN,requested))||saved&&rows.length&&!requestedEAN)break;
 }
 return {ready:choices.length>0,offers:dedupe(rows),inspectionComplete:choices.length>0,limited:ordered.length>24};
}
