import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";

const project = dirname(fileURLToPath(import.meta.url));
const savePath = process.env.GAME_DATA_FILE ? resolve(process.env.GAME_DATA_FILE) : join(project, "game-data.json");
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 4173);
const password = process.env.GAME_PASSWORD || "";
const publicOrigin = process.env.GAME_ORIGIN ? new URL(process.env.GAME_ORIGIN) : null;
const loopback = new Set(["127.0.0.1", "localhost", "::1"]);
const isConfiguredOrigin = publicOrigin?.protocol === "https:" || publicOrigin?.protocol === "http:";
if ((!loopback.has(host) || publicOrigin) && (!password || !isConfiguredOrigin)) {
 throw new Error("远程访问需要设置 HTTP 或 HTTPS 的 GAME_ORIGIN 和 GAME_PASSWORD。");
}
const origins = new Set(publicOrigin ? [publicOrigin.origin]
 : ["http://127.0.0.1:"+port, "http://localhost:"+port, "http://[::1]:"+port]);
const allowedHosts = new Set([...origins].map(origin=>new URL(origin).host));
const maxSaveBytes = 8*1024*1024;
const contentTypes = {
 ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
 ".css":"text/css; charset=utf-8", ".webp":"image/webp", ".gif":"image/gif",
 ".svg":"image/svg+xml", ".mp4":"video/mp4"
};
const staticPages = new Set(["/index.html", "/parent.html", "/battle.css", "/battle-motion.js", "/habit-tasks.js"]);
const assetPath = /^\/assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|gif|svg|mp4)$/i;
const fileMode = 0o600;
const initialSave = await readFile(join(project,"game-data.initial.json"));
if(!validSave(JSON.parse(initialSave)))throw new Error("Invalid initial save file");
const initialRevision=revision(initialSave);

try {
 await writeFile(savePath,initialSave,{flag:"wx",mode:fileMode});
} catch(error) {
 if(error.code!=="EEXIST")throw error;
 if((await readFile(savePath,"utf8")).trim()==="null")await replaceSave(initialSave);
}

function record(value) {
 return value!==null&&typeof value==="object"&&!Array.isArray(value);
}

function validSave(save) {
 return record(save)&&save.format==="digimon-family-save"&&save.schemaVersion===1
  &&Array.isArray(save.tasks)&&save.tasks.every(name=>typeof name==="string")
  &&record(save.records)&&Object.entries(save.records).every(([day,item])=>
   /^\d{4}-\d{2}-\d{2}$/.test(day)&&record(item)
   &&Array.isArray(item.names)&&Array.isArray(item.done)
   &&(item.entries===undefined||Array.isArray(item.entries)))
  &&Array.isArray(save.evolutions)&&Array.isArray(save.battles)
  &&(save.taskSettings===undefined||Array.isArray(save.taskSettings))
  &&(save.bosses===undefined||record(save.bosses));
}

function revision(bytes) {
 return '"'+createHash("sha256").update(bytes).digest("hex")+'"';
}

async function readSave() {
 const bytes=await readFile(savePath);
 if(bytes.length>maxSaveBytes||!readableSave(bytes))throw new Error("Invalid save file");
 return {bytes,tag:revision(bytes)};
}

function readableSave(bytes) {
 const value=JSON.parse(bytes);
 return value===null||validSave(value);
}

async function replaceSave(bytes) {
 const temp=savePath+"."+randomUUID()+".tmp";
 try {
  const file=await open(temp,"wx",fileMode);
  try {
   await file.writeFile(bytes);
   await file.sync();
  } finally {
   await file.close();
  }
  await rename(temp,savePath);
 } finally {
  await rm(temp,{force:true});
 }
}

let writes=Promise.resolve();
function saveWithRevision(expected,bytes) {
 const pending=writes.then(async()=>{
  const current=await readSave();
  if(expected!==current.tag)return {status:412,...current};
  await replaceSave(bytes);
  return {status:200,bytes,tag:revision(bytes)};
 });
 writes=pending.catch(()=>{});
 return pending;
}

function json(res,status,body,tag) {
 const bytes=Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body));
 if(tag)res.setHeader("ETag",tag);
 res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Content-Length":bytes.length,"Cache-Control":"no-store"});
 res.end(bytes);
}

function authorized(req) {
 if(!password)return true;
 const expected=createHash("sha256").update("family:"+password).digest();
 const header=req.headers.authorization||"";
 if(!/^Basic [A-Za-z0-9+/]+=*$/i.test(header))return false;
 const supplied=createHash("sha256").update(Buffer.from(header.slice(6),"base64")).digest();
 return timingSafeEqual(expected,supplied);
}

async function saveApi(req,res) {
 if(req.method==="GET"){
  const {bytes,tag}=await readSave();
  if(tag===initialRevision)res.setHeader("X-Initial-Save","1");
  if(req.headers["if-none-match"]===tag){
   res.writeHead(304,{"ETag":tag,"Cache-Control":"no-store"}).end();
  }else json(res,200,bytes,tag);
  return;
 }
 if(req.method!=="PUT"){
  res.setHeader("Allow","GET, PUT");
  return json(res,405,{error:"不支持的请求方式。"});
 }
 if(!origins.has(req.headers.origin)||req.headers["sec-fetch-site"]==="cross-site"){
  return json(res,403,{error:"请从游戏页面保存。"});
 }
 if(!/^"[a-f0-9]{64}"$/.test(req.headers["if-match"]||"")){
  return json(res,428,{error:"请先读取最新存档。"});
 }
 if(req.headers["content-type"]?.split(";")[0].trim()!=="application/json"){
  return json(res,415,{error:"需要 JSON 存档。"});
 }
 const length=Number(req.headers["content-length"]||0);
 if(length>maxSaveBytes){
  req.resume();
  return json(res,413,{error:"存档超过 8 MB。"});
 }
 const chunks=[];
 let size=0;
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length;
  if(size>maxSaveBytes){
   req.resume();
   return json(res,413,{error:"存档超过 8 MB。"});
  }
  chunks.push(chunk);
 }
 let data;
 try{data=JSON.parse(Buffer.concat(chunks));}catch{return json(res,400,{error:"无法读取 JSON 存档。"});}
 if(!validSave(data))return json(res,400,{error:"存档格式不受支持。"});
 const bytes=Buffer.concat([Buffer.concat(chunks),Buffer.from("\n")]);
 if(bytes.length>maxSaveBytes)return json(res,413,{error:"存档超过 8 MB。"});
 const result=await saveWithRevision(req.headers["if-match"],bytes);
 json(res,result.status,result.bytes,result.tag);
}

async function serveStatic(req,res,pathname) {
 if(req.method!=="GET"&&req.method!=="HEAD"){
  res.setHeader("Allow","GET, HEAD");
  return json(res,405,{error:"不支持的请求方式。"});
 }
 if(!staticPages.has(pathname)&&!assetPath.test(pathname))return json(res,404,{error:"页面不存在。"});
 const file=join(project,pathname.slice(1));
 const info=await stat(file).catch(error=>{if(error.code==="ENOENT")return null;throw error;});
 if(!info?.isFile())return json(res,404,{error:"页面不存在。"});
 const headers={"Content-Type":contentTypes[extname(file)],"Content-Length":info.size,"Cache-Control":"no-cache"};
 let start=0,end=info.size-1,status=200;
 if(pathname.endsWith(".mp4")){
  headers["Accept-Ranges"]="bytes";
  const range=req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if(range&&(range[1]||range[2])){
   start=range[1]?Number(range[1]):Math.max(0,info.size-Number(range[2]));
   end=range[1]&&range[2]?Math.min(Number(range[2]),end):end;
   if(!Number.isSafeInteger(start)||start<0||start>end){
    return res.writeHead(416,{"Content-Range":"bytes */"+info.size}).end();
   }
   status=206;
   headers["Content-Range"]="bytes "+start+"-"+end+"/"+info.size;
   headers["Content-Length"]=end-start+1;
  }
 }
 res.writeHead(status,headers);
 if(req.method==="HEAD"||info.size===0)return res.end();
 await pipeline(createReadStream(file,{start,end}),res);
}

const server=createServer({requestTimeout:20000},async(req,res)=>{
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("X-Frame-Options","DENY");
 res.setHeader("Referrer-Policy","same-origin");
 if(!allowedHosts.has(req.headers.host))return json(res,403,{error:"访问地址未配置。"});
 if(!authorized(req)){
  res.setHeader("WWW-Authenticate",'Basic realm="Digimon Family", charset="UTF-8"');
  return json(res,401,{error:"请输入家庭访问密码。"});
 }
 try {
  const pathname=new URL(req.url,"http://localhost").pathname;
  if(pathname==="/api/save")await saveApi(req,res);
  else await serveStatic(req,res,pathname==="/"?"/index.html":pathname);
 } catch(error) {
  if(!res.headersSent)json(res,503,{error:"存档服务暂时不可用。"});
  else if(!res.destroyed)res.destroy();
  if(error.code!=="ERR_STREAM_PREMATURE_CLOSE")console.error("Request failed:",error.code||error.name);
 }
});
server.listen(port,host,()=>console.log("游戏存档服务监听 "+host+":"+port));
