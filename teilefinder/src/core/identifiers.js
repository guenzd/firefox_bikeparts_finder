// Shop identity survives the bike-components domain migration; other hosts stay strict.
function shopHost(value){const host=String(value||'').toLowerCase().replace(/^www\./,'');return host==='bike-components.de'?'bike-components.com':host;}
function sameShopHost(a,b){return !!a&&!!b&&shopHost(a)===shopHost(b);}
function sameShopProductUrl(a,b){
 try{
  const left=new URL(a),right=new URL(b);if(!sameShopHost(left.hostname,right.hostname))return false;
  if(left.pathname===right.pathname)return true;
  if(shopHost(left.hostname)!=='bike-components.com')return false;
  const productId=path=>path.match(/-p(\d+)\/?$/i)?.[1]||path.match(/^\/[a-z]{2}-[a-z]{2}\/p\/[^/]+-(\d+)\/?$/i)?.[1];
  const id=productId(left.pathname);return !!id&&id===productId(right.pathname);
 }catch{return false;}
}
// JSON-LD labels sometimes contain HTML/encoded presentation snippets.
// Keep this independent of DOM APIs so stored results use the same cleanup.
function shopLabelText(value){
 const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',auml:'ä',ouml:'ö',uuml:'ü',Auml:'Ä',Ouml:'Ö',Uuml:'Ü',szlig:'ß',ndash:'–',mdash:'—',hellip:'…',deg:'°',times:'×',micro:'µ',plusmn:'±',reg:'®',copy:'©',trade:'™'};
 let text=String(value??'');
 for(let pass=0;pass<2;pass++)text=text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi,(encoded,key)=>{
  if(key[0]!=='#')return entities[key]??encoded;
  const code=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
  return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):encoded;
 });
 return text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<([a-z][\w:-]*)\b[^>]*\bclass\s*=\s*["'][^"']*\b(?:delivery-status|stock-status|availability)\b[^"']*["'][^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<\/?[a-z][^>]*>/gi,' ').replace(/\s+/g,' ').trim();
}
// GS1 GTIN identity: zero padding changes representation, not the product.
// Keep original strings for display, shop queries and stored user input.
function gtinKey(value){
 const text=String(value||'').trim();
 if(!/^\d{8,14}$/.test(text))return '';
 return [8,12,13,14].includes(text.length)?text.padStart(14,'0'):'raw:'+text;
}
function equivalentEANs(a,b){const key=gtinKey(a);return !!key&&key===gtinKey(b);}
function distinctEANs(values){
 const byIdentity=new Map();
 for(const value of values){const key=gtinKey(value);if(key&&!byIdentity.has(key))byIdentity.set(key,String(value).trim());}
 return [...byIdentity.values()];
}
// Try only an equivalent retail representation; never strip a packaging digit.
function alternateEAN(value){
 const text=String(value||'').trim();
 if(/^\d{12}$/.test(text))return '0'+text;
 if(/^0\d{12,13}$/.test(text))return text.slice(1);
 return '';
}
function eanRepresentations(value){
 const text=String(value||'').trim(),key=gtinKey(text);
 if(!key)return [];
 if(key.startsWith('raw:'))return [text];
 return [...new Set([text,key,...[13,12,8].filter(length=>key.slice(0,14-length)==='0'.repeat(14-length)).map(length=>key.slice(-length))])];
}
