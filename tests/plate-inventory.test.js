"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const plate=require("../js/plateInventory.js");
const fixture=()=>({
  syncMeta:{rev:10}, inventoryTransactions:[{id:"old",kind:"purchase",details:{keep:true}}],
  inventoryMaterials:{types:[{id:"a36",name:"A36 Steel"}],sheets:{a36:{
    columns:["QTY 4x8","QTY 4x10","QTY 5x10","QTY 2x4","notes"],
    rows:[{thickness:"1/4",values:["1","2","1.5","","12"]},{thickness:"0.5",values:["5","0","4","1",""]}]
  }}},
  cuttingJobs:["a","b","c"].map(id=>({id,name:"Job "+id,material:"A36 steel",thickness:0.25,materialQty:12,materialCost:120})),
  completedCuttingJobs:[],unrelated:{notes:["preserve"]}
});
const issue=(state,id="a",index=0)=>({action:"start",jobId:id,key:plate.options(state,state.cuttingJobs.find(j=>j.id===id))[index]?.key});
function prepare(state,op){
  const audit={actorUid:"fixture",operationId:"op-"+state.syncMeta.rev,atISO:"2026-12-20T18:00:00.000Z"};
  const original=structuredClone(state);
  const result=plate.prepare(state,{revision:state.syncMeta.rev,...op},{audit});
  assert.deepEqual(state,original);
  return result;
}
function apply(state,op){
  const result=prepare(state,op);
  assert.equal(result.ok,true,result.error);
  result.nextState.syncMeta.rev++;
  return result.nextState;
}
const finish=(s,id)=>s.completedCuttingJobs.push(...s.cuttingJobs.splice(s.cuttingJobs.findIndex(j=>j.id===id),1));
const cell=s=>s.inventoryMaterials.sheets.a36.rows[0].values;
const drop={width:"16 1/2",length:"28",location:"Rack C"};
test("start uses one selected sheet and keeps costing, jobs and old transactions intact",()=>{
  const s=fixture(),choices=plate.options(s,s.cuttingJobs[0]);
  assert.deepEqual(choices.map(c=>[c.width,c.length,c.available,c.confirmSpec]),[[48,96,1,false],[48,120,2,false]]);
  const next=apply(s,issue(s,"a",1));
  assert.deepEqual(cell(next),["1","1","1.5","","12"]);
  assert.deepEqual(next.cuttingJobs,s.cuttingJobs);
  assert.deepEqual(next.unrelated,s.unrelated);
  assert.deepEqual(next.inventoryTransactions[0],s.inventoryTransactions[0]);
  assert.equal(plate.balances(next).table[0].active,true);
  assert.equal(prepare(next,issue(next)).ok,false);
  assert.equal(prepare(next,{...issue(s,"b"),revision:10}).ok,false);
});
test("one sheet serves successive jobs and its drop goes back to stock exactly once",()=>{
  let s=fixture();
  const oldKey=issue(s).key;
  s=apply(s,issue(s));
  assert.equal(prepare(s,{action:"start",jobId:"b",key:oldKey}).ok,false);
  assert.equal(prepare(s,{action:"start",jobId:"b",key:"P-0001"}).ok,false);
  const back={action:"return",plateId:"P-0001",pieces:[drop]};
  assert.equal(prepare(s,back).ok,false);
  finish(s,"a");
  s=apply(s,issue(s,"b"));
  assert.equal(s.inventoryTransactions.at(-1).action,"reuse");
  assert.deepEqual(cell(s).slice(0,2),["0","2"]);
  finish(s,"b");
  s=apply(s,back);
  assert.equal(prepare(s,back).ok,false);
  assert.equal(plate.balances(s).drops[0].width,16.5);
  assert.equal(plate.balances(s).drops[0].location,"Rack C");
  s=apply(s,issue(s,"c"));
  assert.equal(plate.balances(s).drops.length,0);
  assert.deepEqual(cell(s).slice(0,2),["0","2"]);
  assert.equal(plate.balances(s).table[0].source.remnantId,"R-0001-1");
  finish(s,"c");
  s=apply(s,{action:"scrap",plateId:"P-0004",discard:true});
  assert.equal(plate.balances(s).table.length,0);
  assert.equal(plate.balances(s).drops.length,0);
});
test("uncut undo restores the exact cell, including zero, or reopens the previous table link",()=>{
  let s=fixture();s=apply(s,issue(s));
  const undo={action:"undo",plateId:"P-0001",startId:"plate_op-10",uncut:true};
  assert.equal(prepare(s,{...undo,uncut:false}).ok,false);
  const restored=apply(s,undo);
  assert.deepEqual(restored.inventoryMaterials,fixture().inventoryMaterials);
  assert.equal(prepare(restored,undo).ok,false);
  finish(s,"a");
  assert.equal(prepare(s,undo).ok,false);
  s=apply(s,issue(s,"b"));
  s=apply(s,{...undo,startId:"plate_op-11"});
  assert.equal(plate.balances(s).table[0].jobId,"a");
  assert.equal(cell(s)[0],"0");
});
test("invalid cuts, uncounted cells and unverified specifications do not post",()=>{
  const s=fixture(),op=issue(s);
  s.cuttingJobs[0].material="Grade 572-50 steel";
  assert.equal(prepare(s,op).ok,false);
  s.inventoryMaterials.types.push({id:"grade50",name:"Grade 572-50 steel"});
  assert.equal(prepare(s,{...op,specChecked:true}).ok,false,"Do not substitute an unrelated grade when matching stock runs out");
  s.cuttingJobs[0].thickness=1.25;
  assert.equal(prepare(s,{...op,specChecked:true}).ok,false);
  for(const raw of ["","0","-2","0.1","2 pieces","NaN","9007199254740992"]){
    const sample=fixture();cell(sample)[0]=raw;
    assert.equal(prepare(sample,op).ok,false);
  }
  const duplicate=fixture();duplicate.inventoryMaterials.sheets.a36.columns[1]="QTY 8×4";
  assert.equal(prepare(duplicate,op).ok,false);
  const archived=fixture();finish(archived,"a");assert.equal(prepare(archived,op).ok,false);
});
test("reject missing or impossible drops and require positive confirmation before scrap",()=>{
  const s=apply(fixture(),issue(fixture()));finish(s,"a");
  for (const pieces of [[],[{}],[{width:"1/0",length:1}],[{width:52,length:53}],[{width:48,length:96}],[{width:45,length:60},{width:45,length:60}]]){
    assert.equal(prepare(s,{action:"return",plateId:"P-0001",pieces}).ok,false);
  }
  assert.equal(prepare(s,{action:"scrap",plateId:"P-0001"}).ok,false);
  const back=apply(s,{action:"return",plateId:"P-0001",pieces:[drop,{width:72,length:12}]});
  assert.deepEqual(plate.balances(back).drops.map(d=>d.key),["R-0001-1","R-0001-2"]);
});
