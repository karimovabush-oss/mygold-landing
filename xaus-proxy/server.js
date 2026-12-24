const http = require("node:http");
const PORT = Number(process.env.PORT || 10000);
const SOURCES = {
  spot: "https://xaus.com/api/v1/spot?currency=USD&unit=gram&compact=1",
  intraday: "https://xaus.com/api/v1/intraday?symbol=xau&hours=48",
  gold: "https://linen-upright-programmingtool.replit.app/api/gold/price",
  fx: "https://cbu.uz/ru/arkhiv-kursov-valyut/json/USD/"
};
const ALLOWED_ORIGINS = new Set(["https://mygoldgroup.uz","https://www.mygoldgroup.uz","https://mygold-rates.onrender.com"]);
const TTL = { spot: 60000, intraday: 300000, gold: 60000, fx: 60000 };
const cache = new Map(), stale = new Map(), pending = new Map();
function send(req,res,status,data) {
  const origin=req.headers.origin||"";
  const headers={"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Cache-Control":"no-store","Vary":"Origin"};
  if(ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"]=origin;
  res.writeHead(status,headers);res.end(JSON.stringify(data));
}
async function upstream(kind) {
  const response=await fetch(SOURCES[kind],{headers:{Accept:"application/json","User-Agent":"MYGOLD-Rate-Proxy/2.0"},signal:AbortSignal.timeout(15000),cache:"no-store"});
  const raw=await response.text();let data;
  try{data=JSON.parse(raw)}catch{throw Error("Upstream returned non-JSON HTTP "+response.status+": "+raw.slice(0,180))}
  if(!response.ok)throw Error("Upstream HTTP "+response.status+": "+JSON.stringify(data).slice(0,220));
  if(kind==="spot"&&!(Number(data.per_gram_usd)>0||Number(data.xau?.price)>0))throw Error("XAUS spot response has no price");
  if(kind==="intraday"&&!Array.isArray(data.points))throw Error("XAUS intraday response has no points");
  if(kind==="gold"&&(!Array.isArray(data.prices)||!data.prices.length))throw Error("MYGOLD price response has no prices");
  if(kind==="fx"&&!Array.isArray(data)&&!Array.isArray(data.data))throw Error("CBU FX response is invalid");
  console.log(JSON.stringify({event:"rate_upstream_ok",kind,status:response.status,items:data.points?.length??data.prices?.length??data.length??data.data?.length}));
  return data;
}
async function getData(kind){
  const now=Date.now(),hit=cache.get(kind);
  if(hit&&now-hit.at<TTL[kind])return {...hit.data,proxy_cache:true,cache_ttl_seconds:Math.ceil((TTL[kind]-(now-hit.at))/1000)};
  if(pending.has(kind)){const data=await pending.get(kind);return {...data,proxy_cache:true};}
  const task=(async()=>{
    try{const data=await upstream(kind);cache.set(kind,{at:Date.now(),data});stale.set(kind,data);return data;}
    catch(e){console.error(JSON.stringify({event:"rate_upstream_error",kind,error:String(e.message||e)}));const previous=stale.get(kind);if(previous)return {...previous,proxy_stale:true,proxy_error:String(e.message||e)};throw e;}
    finally{pending.delete(kind);}
  })();
  pending.set(kind,task);return {...await task,proxy_cache:false};
}
http.createServer(async(req,res)=>{
  const path=req.url.split("?")[0];
  if(req.method==="OPTIONS"){send(req,res,204,{});return;}
  if(req.method!=="GET"){send(req,res,405,{error:"Method not allowed"});return;}
  if(path==="/healthz"){send(req,res,200,{ok:true,service:"mygold-rate-proxy",cache_seconds:60});return;}
  const kind={"/spot":"spot","/intraday":"intraday","/gold":"gold","/fx":"fx"}[path];
  if(!kind){send(req,res,404,{error:"Not found"});return;}
  try{send(req,res,200,await getData(kind));}
  catch(e){send(req,res,502,{error:"Rate source unavailable",source:kind,detail:String(e.message||e)});}
}).listen(PORT,"0.0.0.0",()=>console.log("MYGOLD rate proxy v2 listening on "+PORT+"; price and FX cache=60s"));
