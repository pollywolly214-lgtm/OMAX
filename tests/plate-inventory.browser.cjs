"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const {openActiveBrowser,assertOnlyFieldsChanged}=require("./fixtures/mcap-active-browser.cjs");

test("plate inventory: issue, reuse, rack, recut and undo survive exact Storage reload",{timeout:150000},async t=>{
  const {page,state,reload,errors}=await openActiveBrowser(t);
  const model=(await state()).inventoryMaterials;
  const type=model.types[0], thickness=Number(model.sheets[type.id].rows[0].thickness);
  const cell=s=>s.inventoryMaterials.sheets[type.id].rows[0].values[0];
  const verified=result=>assert.ok(result.saved && result.verified && !result.requiresReload,result.error);
  verified(await page.evaluate(typeId=>inventoryMaterialMutationApi.run({kind:"cell",typeId,rowIndex:0,colIndex:0,value:"2"}),type.id));
  for(const id of ["plateA","plateB","plateC"]){
    verified(await page.evaluate(job=>createCuttingJob(job),{id,name:"Fixture "+id,cat:"mcap-project",projectNumber:"1241",
      startISO:"2026-11-21",dueISO:"2026-11-22",estimateHours:2,chargeRate:200,costRate:45,material:type.name,
      thickness,materialCost:10,materialQty:36,priority:1,manualLogs:[],files:[],notes:""}));
  }
  const before=await state();
  const jobs=async()=>page.locator("#tab-jobs").click();
  const dialog=page.locator("#plateDialog");
  const submit=async()=>{
    await dialog.locator('[type="submit"]').click();
    await page.waitForFunction(()=>!document.querySelector("#plateDialog")||document.querySelector(".plate-error")?.textContent);
    assert.equal(await dialog.count(),0,await page.locator(".plate-error").allTextContents().then(items=>items.join(" ")));
  };
  const start=async(id,pattern)=>{
    await page.locator('[data-plate-start="'+id+'"]').click();
    const select=dialog.locator("select");
    const choice=select.locator("option").filter({hasText:pattern});
    await select.selectOption(await choice.getAttribute("value"));
    await submit();
  };
  const finish=async id=>{
    await page.locator('[data-job-actions-toggle="'+id+'"]').click();
    await page.locator('[data-complete-job="'+id+'"]').click();
    await page.waitForSelector('[data-plate-manage="P-0001"]:has-text("Return / scrap")');
  };
  await jobs();
  await start("plateA",/2 available/);
  const first=await state();
  assertOnlyFieldsChanged(before,first,["inventoryMaterials","inventoryTransactions"]);
  assert.equal(cell(first),"1");
  assert.equal(first.inventoryTransactions.at(-1).jobId,"plateA");
  await reload(first);
  await jobs();
  await finish("plateA");
  await start("plateB",/On table P-0001/);
  assert.equal(cell(await state()),"1");
  await finish("plateB");
  await page.locator('[data-plate-manage="P-0001"]').click();
  await dialog.locator('[name="width"]').fill("12 1/2");
  await dialog.locator('[name="length"]').fill("32");
  await dialog.locator('[name="location"]').fill("Rack 4");
  await submit();
  const returned=await state();
  assert.equal(cell(returned),"1");
  assert.equal(returned.inventoryTransactions.at(-1).returns[0].width,12.5);
  await reload(returned);
  await page.locator("#tab-inventory").click();
  await page.locator('[data-inventory-section="material"]').click();
  assert.match(await page.locator(".plate-panel").innerText(),/R-0001-1[\s\S]*Rack 4/);
  await page.waitForFunction(()=>!hasPendingLocalChanges && OMAXFirebaseOperations.snapshot().pending===0);
  await jobs();
  await start("plateC",/Drop R-0001-1/);
  assert.equal(cell(await state()),"1");
  assert.equal(await page.evaluate(()=>OMAXPlateInventory.balances(window.__lastLoadedCloudState).drops.length),0);
  await page.locator("[data-plate-manage]").click();
  await dialog.locator('[name="uncut"]').check();
  await submit();
  const undone=await state();
  assert.equal(cell(undone),"1");
  await reload(undone);
  assert.equal(await page.evaluate(()=>OMAXPlateInventory.balances(window.__lastLoadedCloudState).drops.length),1);
  const attempt=async phase=>page.evaluate(phase=>{
    const source=window.__lastLoadedCloudState,job=source.cuttingJobs.find(row=>row.id==="plateC");
    const sheet=OMAXPlateInventory.options(source,job).find(item=>item.available===1 && !item.remnantId);
    if(phase) window.__mcapFailNext(phase);
    return window.savePlateMovement({revision:source.syncMeta.rev,action:"start",jobId:job.id,key:sheet.key});
  },phase);
  const denied=await attempt("upload_denied");
  assert.equal(denied.saved,false);
  assert.deepEqual(await state(),undone);
  await reload(undone);
  const interrupted=await attempt("lost_ack");
  const committed=await state();
  assert.equal(cell(committed),"0");
  assert.equal(committed.inventoryTransactions.length,undone.inventoryTransactions.length+1);
  assert.ok(interrupted.verified || interrupted.requiresReload);
  await reload(committed);
  const replay=await page.evaluate(()=>window.savePlateMovement({revision:window.__lastLoadedCloudState.syncMeta.rev,
    action:"start",jobId:"plateC",key:"R-0001-1"}));
  assert.equal(replay.saved,false);
  assert.deepEqual(await state(),committed);
  assert.deepEqual(errors,[]);
});
