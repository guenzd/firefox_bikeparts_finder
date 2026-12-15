import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readSource} from './test-sources.mjs';
const context=vm.createContext({URL});vm.runInContext(readSource('extract.js'),context);
const {euro,stockText,structuredOffers,safeUrl}=context;

test('Shared price parser handles EUR formatting and rejects missing or negative amounts',()=>{
 assert.equal(euro('1.249,99'),1249.99);assert.equal(euro('27.99'),27.99);assert.equal(euro(''),null);assert.equal(euro(-1),null);
});
test('Shared availability parser keeps missing, negative and future stock distinct from available stock',()=>{
 assert.equal(stockText('Nicht lieferbar'),'Nicht lieferbar');assert.equal(stockText('Lagernd, Lieferzeit 1-3 Tage'),'Lagernd, Lieferzeit 1-3 Tage');assert.equal(stockText('Verfügbar in 2-4 Wochen'),'in 2-4 Wochen');assert.equal(stockText('In den Warenkorb'),'Lagerstatus nicht auslesbar');
});
test('Shared schema parser distinguishes exact and starting prices, rejects other models and unsafe URLs',()=>{
 const rows=structuredOffers([
  {'@type':'Product',name:'Example AD-120',offers:{'@type':'AggregateOffer',lowPrice:'27.99',priceCurrency:'EUR',url:'https://r2-bike.com/adapter'}},
  {'@type':'Product',name:'Example AD-121',offers:{price:10,priceCurrency:'EUR',url:'https://r2-bike.com/other'}},
  {'@type':'Product',name:'Example AD-120',offers:{price:20,priceCurrency:'EUR',url:'https://r2-bike.com/exact'}}
 ],'r2-bike.com','https://r2-bike.com/search','AD-120');
 assert.equal(rows.length,2);assert.equal(rows[0].price,27.99);assert.equal(rows[0].priceKind,'from');assert.equal(rows[0].stock,'Lagerstatus nicht auslesbar');assert.equal(rows[1].priceKind,'exact');
 assert.equal(safeUrl('https://evil.example/product','r2-bike.com'),null);assert.equal(safeUrl('javascript:alert(1)','r2-bike.com'),null);
});

test('Structured offer labels decode entities and remove nested availability HTML without losing variant dimensions',()=>{
 const rows=structuredOffers([{'@type':'Product',name:'Generic cassette',gtin13:'1234567890128',offers:{name:'10-33 Z&auml;hne <span class="delivery-status detail"><span class="status status-2">ab Lager verfügbar</span></span>',price:'157.50',priceCurrency:'EUR',availability:'https://schema.org/InStock'}}],'r2-bike.com','https://r2-bike.com/generic-cassette','Generic cassette');
 assert.equal(rows.length,1);assert.equal(rows[0].variant,'10-33 Zähne');assert.equal(rows[0].stock,'Auf Lager');assert.equal(rows[0].ean,'1234567890128');assert.equal(rows[0].price,157.5);
 assert.equal(context.shopLabelText('A &amp; B &#xD7; 2 &#228; &amp;lt;b&amp;gt;Test&amp;lt;/b&amp;gt;'),'A & B × 2 ä Test');
 assert.equal(context.shopLabelText('10 < 12 mm / 29-622'),'10 < 12 mm / 29-622');
 assert.equal(context.shopLabelText('<script>alert(1)</script><style>body{}</style>Black'),'Black');
});
