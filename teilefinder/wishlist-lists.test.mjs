import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readSource} from './test-sources.mjs';
const home=readSource('home.js');
function context(values={}){const c=vm.createContext({URL,crypto:{randomUUID:()=> 'imported'},...values});vm.runInContext(readSource('variant-match.js')+readSource('wishlist.js')+readSource('price-history.js')+readSource('wishlist-file.js'),c);return c;}
const item=(id,list)=>({id,query:'Product '+id,variant:'black',ean:'1234567890128',useEAN:false,minPrice:5,maxPrice:30,list,checkedAt:'2026-12-14T20:00:00Z',shops:[{name:'BIKE24',offers:[{name:'Product '+id,ean:'1234567890128',price:20,priceKind:'exact',stock:'Auf Lager',url:'https://www.bike24.de/p123.html',selection:[{kind:'select',id:'size',value:'M',text:'M'}]}]}]});

test('Legacy local items default to shopping and moving preserves identity, results, timestamps and original order',()=>{
 const c=context(),items=[item('one'),item('two','watch'),item('three','buy')],before=JSON.stringify(items);
 const normalized=c.verifiedWishlistItems(items);assert.equal(normalized[0].list,'buy');assert.equal(normalized[1].list,'watch');
 const moved=c.moveWishlistItem(items,'one','watch');assert.deepEqual(Array.from(moved,i=>i.id),['one','two','three']);assert.equal(moved[0].list,'watch');assert.equal(moved[0].shops,items[0].shops);assert.equal(moved[0].ean,items[0].ean);assert.equal(moved[0].checkedAt,items[0].checkedAt);assert.equal(moved[0].minPrice,5);
 const back=c.moveWishlistItem(moved,'one','buy');assert.deepEqual(Array.from(back.filter(i=>c.wishlistListId(i.list)==='buy'),i=>i.id),['one','three']);assert.equal(JSON.stringify(items),before);
 assert.equal(c.wishlistListId('unknown'),'buy');assert.equal(c.wishlistListName('watch'),'Beobachten');
});

test('Both lists and selected tab roundtrip with results; same products in different lists do not overwrite each other on import',()=>{
 const c=context(),items=[item('one','buy'),{...item('two','watch'),query:'Product one'}],screen={query:'',variant:'',maxPrice:null,shops:[],wishlistList:'watch'};
 const imported=c.parseWishlistFile(c.wishlistFile(items,screen));assert.deepEqual(Array.from(imported,i=>i.list),['buy','watch']);assert.equal(imported.screen.wishlistList,'watch');assert.equal(imported[1].shops[0].offers[0].selection[0].value,'M');
 const merged=c.mergeWishlistFile([items[0]],imported);assert.equal(merged.length,2);assert.equal(merged[0].id,'one');assert.deepEqual(Array.from(merged,i=>i.list),['buy','watch']);
 const legacy=c.parseWishlistFile(JSON.stringify({format:'teilefinder-wishlist',version:1,items:[{query:'Legacy',variant:'',maxPrice:null}]}));assert.equal(legacy[0].list,'buy');
});

test('Visible results filter only the chosen list while keeping hidden results and live progress intact',()=>{
 const items=[item('one','buy'),item('two','watch')],live=new Map([['BIKE24',{name:'BIKE24',checkedAt:'2026-12-15T10:00:00Z',offers:[{...items[1].shops[0].offers[0],price:18}]}]]);
 const c=context({wishlist:items,activeWishlistList:'buy',wishlistDisplayItems:()=>items,wishlistBatch:{states:new Map([['two',live]])},checkingList:true,activeWishlistId:'',names:['BIKE24'],state:new Map()});
 vm.runInContext(home.slice(home.indexOf('function wishlistResultItems('),home.indexOf('function queueResultRender(')),c);
 assert.deepEqual(Array.from(c.wishlistResultItems(),i=>i.id),['one']);c.activeWishlistList='watch';assert.equal(c.wishlistResultItems()[0].shops[0].offers[0].price,18);assert.equal(items[1].shops[0].offers[0].price,20);assert.equal(items.length,2);
});

function node(tag='div',text=''){return {tag,textContent:text,children:[],dataset:{},attrs:{},listeners:{},focusCount:0,append(...nodes){for(const n of nodes){if(n.parent)n.parent.children=n.parent.children.filter(old=>old!==n);n.parent=this;this.children.push(n);}},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,fn){this.listeners[k]=fn;},focus(){this.focusCount++;}};}

test('Two compact tabs expose linked panels, roving keyboard focus and per-list counts, including during a batch',()=>{
 const nodes={},get=s=>nodes[s]||(nodes[s]=node()),writes=[],items=[item('one','buy'),item('two','watch')];let totals=0,details=0;
 const c=context({wishlist:items,activeWishlistList:'buy',wishlistEditor:{id:'one'},document:{querySelector:get},platform:{storage:{local:{set:async value=>{writes.push(value);}}}},renderTotal(){totals++;},render(){details++;}});
 vm.runInContext(home.slice(home.indexOf('function syncWishlistLists('),home.indexOf('function wishlistActionIcon(')),c);
 const wiring=home.indexOf("for(const list of ['buy','watch']){\n const tab=document.querySelector('#wishlist-tab-'+list);");vm.runInContext(home.slice(wiring,home.indexOf('const el=(tag,text)=>')),c);
 c.syncWishlistLists();assert.equal(get('#wishlist-tab-buy').attrs['aria-selected'],'true');assert.equal(get('#wishlist-tab-watch').tabIndex,-1);assert.equal(get('[data-list-count="buy"]').textContent,'1');assert.equal(get('#wishlist-panel-watch').hidden,true);
 get('#wishlist-tab-buy').listeners.keydown({key:'ArrowRight',preventDefault(){}});assert.equal(c.activeWishlistList,'watch');assert.equal(get('#wishlist-tab-watch').tabIndex,0);assert.equal(get('#wishlist-tab-watch').focusCount,1);assert.equal(get('#wishlist-panel-watch').hidden,false);assert.equal(get('#wishlist-panel-buy').hidden,true);assert.equal(get('#wishlist-panel-watch').children.length,2);assert.equal(get('#wishlist-panel-buy').children.length,0);assert.equal(get('#wishlist-panel-watch').tabIndex,0);
 assert.equal(c.wishlistEditor,null);assert.equal(writes.at(-1).wishlistList,'watch');assert.equal(get('#add-wish').textContent,'Zu „Beobachten“ hinzufügen');
 c.checkingList=true;get('#wishlist-tab-watch').listeners.keydown({key:'Home',preventDefault(){}});assert.equal(c.activeWishlistList,'buy');assert.ok(totals&&details);assert.equal(items.length,2);
 const html=readSource('home.html'),css=readSource('home.css');assert.match(html,/role="tablist" aria-label="Artikellisten"/);for(const list of ['buy','watch']){assert.ok(html.includes('aria-controls="wishlist-panel-'+list+'"'));assert.ok(html.includes('aria-labelledby="wishlist-tab-'+list+'"'));}assert.match(css,/\.wishlist-tabs \[role="tab"\][^{]*\{[^}]*min-height:30px/);assert.match(css,/\.move-list-button\{[^}]*height:32px/);
});

test('One-click transfer saves once without searching, keeps data on failure and locks during shared-tab work',async()=>{
 const items=[item('one','buy'),item('two','watch')],writes=[],status=node(),tab=node();let renders=0,fail=false;
 const c=context({wishlist:items,activeWishlistList:'buy',checkingList:false,searchRunning:false,wishlistEditor:null,isWishlistItemActive:()=>false,el:node,wishlistActionIcon:()=>node('svg'),wishlistResultItems:()=>c.wishlist.filter(i=>c.wishlistListId(i.list)===c.activeWishlistList),cleanSavedUrls:v=>v,document:{querySelector:s=>s==='#status'?status:tab},platform:{storage:{local:{async set(value){if(fail)throw Error('Storage failed');writes.push(value);}}}},renderWishlist(){renders++;}});
 vm.runInContext(home.slice(home.indexOf('function wishlistRowActions('),home.indexOf('function appendWishlistEditor(')),c);
 const action=c.wishlistRowActions(items[0]).children[1];assert.match(action.attrs['aria-label'],/Beobachten/);await action.listeners.click();assert.equal(writes.length,1);assert.equal(c.wishlist[0].list,'watch');assert.equal(c.wishlist[0].shops,items[0].shops);assert.equal(renders,1);assert.equal(tab.focusCount,1);
 c.activeWishlistList='watch';fail=true;const back=c.wishlistRowActions(c.wishlist[0]).children[1];await back.listeners.click();assert.equal(c.wishlist[0].list,'watch');assert.equal(back.disabled,false);assert.match(status.textContent,/nicht verschoben/);
 c.checkingList=true;const locked=c.wishlistRowActions(c.wishlist[0]).children[1];assert.equal(locked.disabled,true);await locked.listeners.click();assert.equal(writes.length,1);
});
