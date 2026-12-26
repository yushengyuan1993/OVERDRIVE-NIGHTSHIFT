// 世界巡回积分与存档校验：直接执行组装后的生产逻辑，不访问玩家数据。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
const a=html.indexOf('// WORLD TOUR RULES'),b=html.indexOf('// WORLD TOUR RULES END',a);
assert(a>=0&&b>a,'世界巡回规则必须存在');
const api=vm.runInNewContext(html.slice(a,b)+`\n({tourNew,tourValid,tourAdd,tourStandings,tourRoutes})`);
const season=api.tourNew(1),order=[0,1,2,3,4,5];
assert(api.tourValid(season));assert.equal(api.tourRoutes.join(','),'shanghai-dawn,altay-snowforest,mist-descent');
assert(api.tourAdd(season,order,60));assert.equal(season.rounds.length,1);
assert(!api.tourAdd(season,[0,0,2,3,4,5],60));assert.equal(season.rounds.length,1);
assert(api.tourAdd(season,[1,0,2,3,4,5],61));
assert.equal(api.tourStandings(season)[0].id,1,'同分按最近一站顺序');
assert(api.tourAdd(season,order,62));assert(!api.tourAdd(season,order,63),'完成后不能再次计分');
assert(!api.tourValid({version:2,level:1,rounds:[]}));
assert(!api.tourValid({version:1,level:1,rounds:[{order:[0,0,2,3,4,5],time:60}]}));
assert(!api.tourValid({version:1,level:9,rounds:[]}));
console.log('通过：世界巡回站序、积分、同分、坏数据及完赛后去重');
