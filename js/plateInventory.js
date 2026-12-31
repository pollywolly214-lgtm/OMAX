(function(root, factory){
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.OMAXPlateInventory = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  "use strict";
  const KIND = "plate-cut-v1";
  const text = value => String(value ?? "").trim();
  const grade = value => text(value).replace(/\s+/g," ").toLowerCase();
  const fail = message => { throw Error(message); };
  const records = state => (Array.isArray(state?.inventoryTransactions) ? state.inventoryTransactions : [])
    .filter(entry => entry?.kind === KIND);

  function inches(value){
    const input = text(value).replace(/["″]$/, "").trim();
    const fraction = input.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
    const number = fraction ? Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3])
      : /^(?:\d+\.?\d*|\.\d+)$/.test(input) ? Number(input) : NaN;
    return Number.isFinite(number) && number > 0 && number < 1e6 ? number : null;
  }

  // The existing material matrix uses feet for stock sizes and inches for thickness.
  // A blank, a note or a fractional count is not a whole plate.
  function sheets(state,includeZero=false){
    const model = state?.inventoryMaterials;
    if (!Array.isArray(model?.types)) return [];
    const candidates = [], counts = new Map();
    for (const type of model.types){
      const sheet = model.sheets?.[type?.id];
      if (!type?.id || !text(type.name) || !Array.isArray(sheet?.rows) || !Array.isArray(sheet.columns)) continue;
      sheet.rows.forEach((row,rowIndex) => {
        const thickness = inches(row?.thickness);
        if (!thickness || !Array.isArray(row.values)) return;
        sheet.columns.forEach((column,colIndex) => {
          const size = text(column).match(/^(?:qty\s*)?(\d+(?:\.\d+)?)\s*['′]?\s*[x×]\s*(\d+(?:\.\d+)?)\s*['′]?$/i);
          if (!size) return;
          const width = inches(size[1])*12, length = inches(size[2])*12;
          if (!width || !length) return;
          const key = JSON.stringify([type.id, thickness, Math.min(width,length), Math.max(width,length)]);
          counts.set(key,(counts.get(key) || 0) + 1);
          const raw = text(row.values[colIndex]), available = Number(raw);
          if (!/^\d+$/.test(raw) || !Number.isSafeInteger(available) || available < (includeZero ? 0 : 1)) return;
          candidates.push({key, typeId:type.id, material:type.name, thickness, width, length,
            rowIndex, colIndex, available, size:text(column).replace(/^qty\s*/i,"")});
        });
      });
    }
    return candidates.filter(item => counts.get(item.key) === 1);
  }

  // Replay a plate's lifecycle from append-only movements. A job can be
  // archived without losing the plate, and a drop can only be pulled once.
  function balances(state){
    const history = records(state);
    const reversed = new Set(history.filter(row => row.action === "undo").map(row => row.reverses));
    const table = new Map(), drops = new Map(), byJob = new Map();
    for (const row of history){
      if (reversed.has(row.id) || row.action === "undo") continue;
      const {source, plateId} = row;
      if (row.action === "start"){
        if (source.remnantId) drops.delete(source.remnantId);
        table.set(plateId, row);
        byJob.set(row.jobId,row);
      } else if (row.action === "reuse"){
        table.set(plateId,row);
        byJob.set(row.jobId,row);
      } else if (row.action === "return" || row.action === "scrap"){
        table.delete(plateId);
        const {typeId,material,thickness} = source;
        for (const piece of row.returns || []){
          drops.set(piece.id,{key:piece.id,remnantId:piece.id,typeId,material,thickness,
            width:piece.width,length:piece.length,location:piece.location,available:1});
        }
      }
    }
    const active = new Set((state.cuttingJobs || []).map(job => job.id));
    return {history,byJob,table:[...table.values()].map(row => ({...row,active:active.has(row.jobId)})),
      drops:[...drops.values()]};
  }

  function options(state,job){
    const thickness = inches(job.thickness);
    const {table,drops} = balances(state);
    const knownGrade = grade(job.material) && !job.importProvenance?.materialWasAssumed &&
      (state.inventoryMaterials?.types || []).some(type=>grade(type?.name)===grade(job.material));
    const held = table.filter(row => !row.active).map(row => ({
      ...row.source,key:row.plateId,plateId:row.plateId,available:1,lastJob:row.jobName
    }));
    // Offer an explicit grade check when the job and stock use different labels.
    // Never assume that two alloy specifications are interchangeable.
    return [...held,...drops,...sheets(state)]
      .filter(item => !thickness || item.thickness === thickness)
      .filter(item => !knownGrade || grade(item.material) === grade(job.material))
      .map(item => ({...item,confirmSpec:!grade(job.material) || grade(item.material)!==grade(job.material)
        || !thickness || job.importProvenance?.materialWasAssumed === true}))
      .sort((a,b) => Number(a.confirmSpec)-Number(b.confirmSpec));
  }

  function returnsFor(source,plateId,pieces){
    if (!Array.isArray(pieces) || !pieces.length || pieces.length > 50) fail("Enter at least one usable drop.");
    const area = source.width * source.length;
    let total = 0;
    return pieces.map((piece,i) => {
      const width = inches(piece?.width), length = inches(piece?.length), location = text(piece?.location);
      if (!width || !length) fail("Enter each drop’s usable width and length in inches.");
      if (location.length > 60) fail("Use a shorter rack or location.");
      if (Math.min(width,length) > Math.min(source.width,source.length) ||
          Math.max(width,length) > Math.max(source.width,source.length))
        fail("Each drop must fit inside the original plate.");
      total += width * length;
      if (total >= area) fail("The returned pieces must total less than the original plate.");
      return {id:"R-" + plateId.slice(2) + "-" + (i+1),width,length,location};
    });
  }

  function prepare(state,operation,{audit}={}){
    try {
      const {action,revision} = operation;
      if (!Number.isSafeInteger(revision) || revision !== state?.syncMeta?.rev)
        fail("Stock or jobs changed. Reload and check the plate again.");
      if (!Array.isArray(state.inventoryTransactions) || !Array.isArray(state.cuttingJobs) ||
          !Array.isArray(state.completedCuttingJobs) || !audit?.operationId || !audit?.actorUid || !audit?.atISO)
        fail("Stock history or operator information is unavailable. Reload before changing stock.");
      const id = "plate_" + audit.operationId;
      if (state.inventoryTransactions.some(row => row?.id === id)) fail("This plate movement was already recorded.");
      const {table,byJob,history} = balances(state);
      const nextState = structuredClone(state);
      const entry = {id,kind:KIND,action,atISO:audit.atISO,actorUid:audit.actorUid,operationId:audit.operationId};
      if (action === "start"){
        const matches = state.cuttingJobs.filter(job => job.id === operation.jobId);
        if (!operation.jobId || matches.length !== 1 || state.completedCuttingJobs.some(job => job.id === operation.jobId))
          fail("Select a single active cutting job.");
        const job = matches[0];
        if (byJob.has(job.id)) fail("This job has already started. Check the plate on the table.");
        const item = options(state,job).find(source => source.key === operation.key);
        if (!item) fail("That plate is unavailable or no longer matches. Check Inventory → Material.");
        if (item.confirmSpec && operation.specChecked !== true) fail("Verify the physical grade and thickness against the job.");
        const {typeId,material,thickness,width,length} = item;
        entry.jobId = job.id;
        entry.jobName = job.name || "";
        entry.cutNumber = job.cutNumber || "";
        entry.source = {typeId,material,thickness,width,length,remnantId:item.remnantId || null,location:item.location || ""};
        entry.plateId = item.plateId || "P-" + String(history.length + 1).padStart(4,"0");
        if (item.plateId){
          entry.action = "reuse";
        } else if (!item.remnantId){
          entry.source.sheetKey = item.key;
          entry.before = item.available;
          entry.after = item.available - 1;
          nextState.inventoryMaterials.sheets[typeId].rows[item.rowIndex].values[item.colIndex] = String(entry.after);
        }
      } else {
        const plate = table.find(row => row.plateId === operation.plateId);
        if (!plate) fail("This plate is no longer on the table.");
        entry.plateId = plate.plateId;
        entry.source = structuredClone(plate.source);
        entry.jobId = plate.jobId;
        entry.jobName = plate.jobName;
        entry.cutNumber = plate.cutNumber;
        if (action === "undo"){
          if (!plate.active || operation.startId !== plate.id || operation.uncut !== true)
            fail("Only an uncut start on the current job can be undone.");
          entry.reverses = plate.id;
          if (plate.action === "start" && plate.source.sheetKey){
            const row = sheets(nextState,true).find(item => item.key===plate.source.sheetKey);
            if (!row || row.material !== plate.source.material || !Number.isSafeInteger(row.available+1))
              fail("The original stock cell changed. Review the material grid.");
            entry.before = row.available;
            entry.after = row.available + 1;
            nextState.inventoryMaterials.sheets[row.typeId].rows[row.rowIndex].values[row.colIndex] = String(entry.after);
          }
        } else {
          if (plate.active) fail("Complete the current job before clearing this plate.");
          if (action === "return") entry.returns = returnsFor(plate.source,plate.plateId,operation.pieces);
          else if (action !== "scrap" || operation.discard !== true) fail("Confirm that no usable material remains.");
        }
      }
      nextState.inventoryTransactions.push(entry);
      return {ok:true,nextState,hasChanges:true,renumbering:{ok:true,changed:[]},chronologyChanges:[]};
    } catch(error) {
      return {ok:false,blocked:true,error:error.message};
    }
  }
  return Object.freeze({inches,balances,options,returnsFor,prepare});
});
