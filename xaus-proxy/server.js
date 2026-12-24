const http = require("node:http");
const PORT = Number(process.env.PORT || 10000);
const ORIGIN = "https://xaus.com";
const ALLOWED_ORIGINS = new Set(["https://mygoldgroup.uz","https://www.mygoldgroup.uz","https://mygold-rates.onrender.com"]);
const cache = new Map();
const stale = new Map();
const pending = new Map();
// XAUS live gold: one upstream request per minute for each endpoint.
const TTL = { spot: 60000, intraday: 60000 };
function send(req,res,status,data) {
  const origin = req.headers.origin || "";
  const headers = {
    "Content-Type":"application/json; charset=utf-8",
    "Access-Control-Allow-Methods":"GET, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type",
    "Cache-Control":"no-store",
    "Vary":"Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  res.writeHead(status,headers);
  res.end(JSON.stringify(data));
}
async function upstream(kind) {
  const path = kind === "spot"
    ? "/api/v1/spot?currency=USD&unit=gram&compact=1&debug=1"
    : "/api/v1/intraday?symbol=xau&hours=48";
  let lastError;
  for (let attempt=1; attempt<=2; attempt++) {
    try {
      const response = await fetch(ORIGIN+path,{
        headers:{Accept:"application/json","User-Agent":"MYGOLD-XAUS-Proxy/1.1"},
        signal:AbortSignal.timeout(15000),
        cache:"no-store"
      });
      const raw = await response.text();
      let data;
      try { data=JSON.parse(raw); } catch { throw new Error("XAUS returned non-JSON HTTP "+response.status+" body="+raw.slice(0,180)); }
      if (!response.ok) throw new Error("XAUS HTTP "+response.status+" "+JSON.stringify(data).slice(0,250));
      if (kind==="spot" && !(Number(data.per_gram_usd)>0 || Number(data.xau?.price)>0)) throw new Error("XAUS spot payload missing price: "+JSON.stringify(data).slice(0,250));
      if (kind==="intraday" && !Array.isArray(data.points)) throw new Error("XAUS intraday payload missing points: "+JSON.stringify(data).slice(0,250));
      console.log(JSON.stringify({event:"xaus_upstream_ok",kind,status:response.status,attempt,points:data.points?.length,spot:data.per_gram_usd??data.xau?.price,data_state:data.data_state}));
      return data;
    } catch(e) {
      lastError=e;
      console.error(JSON.stringify({event:"xaus_upstream_error",kind,attempt,error:String(e.message||e)}));
      if (attempt<2) await new Promise(r=>setTimeout(r,700));
    }
  }
  throw lastError;
}
async function getData(kind) {
  const now=Date.now(), hit=cache.get(kind);
  if (hit && now-hit.at<TTL[kind]) return {...hit.data,proxy_cache:true,cache_ttl_seconds:Math.ceil((TTL[kind]-(now-hit.at))/1000)};
  // Coalesce simultaneous requests from TVs and browser tabs.
  if (pending.has(kind)) return {...await pending.get(kind),proxy_cache:true};
  const task=(async()=>{
    try {
      const data=await upstream(kind);
      cache.set(kind,{at:Date.now(),data});
      stale.set(kind,data);
      return data;
    } catch(e) {
      const last=stale.get(kind);
      if(last) return {...last,proxy_stale:true,proxy_error:String(e.message||e)};
      throw e;
    } finally {
      pending.delete(kind);
    }
  })();
  pending.set(kind,task);
  return {...await task,proxy_cache:false};
}
http.createServer(async(req,res)=>{
  const path=req.url.split("?")[0];
  if(req.method==="OPTIONS"){send(req,res,204,{});return;}
  if(req.method!=="GET"){send(req,res,405,{error:"Method not allowed"});return;}
  if(path==="/healthz"){send(req,res,200,{ok:true,service:"mygold-xaus-proxy"});return;}
  const kind=path==="/spot"?"spot":path==="/intraday"?"intraday":null;
  if(!kind){send(req,res,404,{error:"Not found"});return;}
  try { const data=await getData(kind); send(req,res,200,data); }
  catch(e){send(req,res,502,{error:"XAUS upstream unavailable",detail:String(e.message||e)});}
}).listen(PORT,"0.0.0.0",()=>console.log("MYGOLD XAUS proxy v1.1 listening on "+PORT));
