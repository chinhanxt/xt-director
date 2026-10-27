const fs=require("fs"),os=require("os"),path=require("path");const wt=process.argv[2];
const { Store } = require(path.join(wt,"src/store")); const { MuseServer } = require(path.join(wt,"src/server"));
(async()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),"qa48r-"));
const s=new MuseServer({rootDir:wt,dataDir:d,port:0,store:new Store(d),engine:{startKeepaliveLoop(){},keepaliveTimer:null},aiProxy:{port:18639,status:()=>({on:true,port:18639}),stop:async()=>{}}});
const base=await s.start(); s.flowfit={status:()=>({running:true,port:1}),stop:async()=>{}};
const r=await fetch(`${base}/admin/ai/generate-script`,{method:"POST",body:JSON.stringify({provider:"agy",topic:"Son",count:1})});
console.log(r.status, JSON.stringify(await r.json())); await s.stop();})();
