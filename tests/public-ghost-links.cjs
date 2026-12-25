// 分享链接不携带身份、成绩或撤销凭证；接收端核对服务端返回的赛题元数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const src=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('每日挑战云端模块'));
const end=src.lastIndexOf('})();');const injected=src.slice(0,end)+'globalThis.t={publicGhostFromUrl,publicGhostUrl,validPublicGhostMetadata};'+src.slice(end);
const el=()=>({addEventListener(){},replaceChildren(){}}),s={document:{getElementById:el,addEventListener(){},readyState:'loading'},window:{addEventListener(){}},location:{href:'https://example.test/?sharecode=PLATFORM&access_token=SECRET&player_key=SECRET',search:''},URL,URLSearchParams,console,setTimeout(){},clearTimeout(){}};
vm.createContext(s);vm.runInContext(injected,s);const t=s.t,ref='0123456789abcdef0123456789abcdef';
const u=new URL(t.publicGhostUrl(ref));assert.deepEqual([...u.searchParams.keys()],['sharecode','ghost']);assert.equal(u.searchParams.get('ghost'),ref);
s.location.search='?ghost='+ref;assert.equal(t.publicGhostFromUrl(),ref);s.location.search+='&ghost='+ref;assert.equal(t.publicGhostFromUrl(),null);
const challenge={id:4,version:1,map_code:'R1-0000001',climate:'clear'},good={valid:true,ref,challenge_id:4,version:1,map_code:challenge.map_code,climate:'clear',time_ms:200,expires_at:'2026-12-25T00:00:00Z',samples:[[0,0,0,0],[200,0,0,0]]};
assert.equal(t.validPublicGhostMetadata(good,ref,challenge),true);
for(const m of [{ref:'bad'},{challenge_id:5},{version:2},{climate:'rain'},{map_code:'R1-0000002'},{time_ms:0},{expires_at:'invalid'},{samples:null}])assert.equal(t.validPublicGhostMetadata({...good,...m},ref,challenge),false);
console.log('通过：公开影子链接白名单、重复参数拒绝与赛题元数据核对');
