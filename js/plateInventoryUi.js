(function(){
  "use strict";
  const stock = window.OMAXPlateInventory;
  const state = () => window.__lastLoadedCloudState || {};
  let previous, summary;
  function balances(){
    const current = state();
    if (current !== previous || previous?.syncMeta?.rev !== summary?.revision){
      previous = current;
      summary = {...stock.balances(current),revision:current.syncMeta?.rev};
    }
    return summary;
  }
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const spec = item => item.material + " · " + item.thickness + "″ · " + item.width + " × " + item.length + " in";
  function jobLabel(row){
    const current = row.jobId && [...(state().cuttingJobs || []),...(state().completedCuttingJobs || [])]
      .find(job=>job.id===row.jobId);
    return [current?.cutNumber || row.cutNumber,current?.name || row.jobName || row.name].filter(Boolean).join(" · ");
  }
  const readonly = () => !!(window.__autosaveDisabled || window.__recoveryInspectMode);
  function startButton(id){
    const entry = balances().byJob.get(id);
    if (entry) return '<span class="plate-tag">On table · ' + escape(entry.plateId) + '</span>';
    return '<button type="button" class="plate-start" data-plate-start="' + escape(id) + '" ' +
      (readonly() ? "disabled" : "") + '>Start cut</button>';
  }
  function historyLabel(id){
    const entry = balances().byJob.get(id);
    return entry ? '<span class="plate-tag">' + escape(entry.plateId + " · " + spec(entry.source)) + '</span>' : "";
  }
  function confirmCompletion(id){
    if (balances().byJob.has(id)) return true;
    return window.confirm("No plate has been issued for this job. Complete without deducting stock? Choose Cancel to use Start cut first.");
  }
  function completionMessage(id){
    const issued = balances().byJob.get(id);
    return issued ? "Job complete. " + issued.plateId + " stays on the table for reuse or return." : "Job complete. Stock unchanged.";
  }
  function movement(row){
    const verb = {start:"Started",reuse:"Reused",undo:"Start reversed",return:"Drops returned",scrap:"Used up / scrapped"}[row.action];
    const change = row.before != null ? " · Sheets " + row.before + " → " + row.after : "";
    const drops = (row.returns || []).map(piece => piece.id + " (" + piece.width + " × " + piece.length + " in)").join(", ");
    return `<li><strong>${escape(row.plateId)} · ${escape(verb)}</strong> · ${escape(jobLabel(row))}
      <small>${escape(new Date(row.atISO).toLocaleString())} · ${escape(spec(row.source))}${escape(change)}
      ${row.source.remnantId ? " · From " + escape(row.source.remnantId) : ""}${drops ? " · " + escape(drops) : ""}</small></li>`;
  }
  function panel(inventory){
    const {table,drops,history} = balances();
    if (!inventory && !table.length) return "";
    return `<section class="plate-panel" aria-label="Plate tracking">
      <div class="plate-heading"><strong>On the table · ${table.length}</strong>
        <span>${table.length ? "Already deducted from stock" : "Use Start cut on a cutting job to issue a plate."}</span></div>
      ${table.map(row=>`<div class="plate-line"><div><strong>${escape(row.plateId)}</strong> · Original stock · ${escape(spec(row.source))}
        <small>${row.active ? "In use" : "Ready to reuse"} · ${escape(jobLabel(row))}${row.source.remnantId ? " · From "+escape(row.source.remnantId) : ""}</small></div>
        <button type="button" data-plate-manage="${escape(row.plateId)}" ${readonly()?"disabled":""}>${row.active?"Undo start":"Return / scrap"}</button></div>`).join("")}
      ${inventory ? `<div class="plate-heading"><strong>Reusable drops · ${drops.length}</strong><span>Separate from whole sheets</span></div>
        ${drops.map(item=>`<div class="plate-line"><div><strong>${escape(item.remnantId)}</strong> · ${escape(spec(item))}
        <small>${escape(item.location || "No rack recorded")}</small></div></div>`).join("")}
        ${history.length ? `<details><summary>Plate movements (${history.length})</summary><ol>${history.slice().reverse().map(movement).join("")}</ol></details>` : ""}
        <small>Grid sizes are in feet. Use whole counts for available sheets. Blank cells and notes are excluded.</small>` : ""}
    </section>`;
  }

  function open(trigger){
    if (readonly() || document.getElementById("plateDialog")) return;
    const baseline = state();
    const job = (baseline.cuttingJobs || []).find(item => item.id === trigger.dataset.plateStart);
    const plate = balances().table.find(item => item.plateId === trigger.dataset.plateManage);
    if (!job && !plate){ toast("Stock changed. Reopen the jobs page."); return; }
    const choices = job ? stock.options(baseline,job) : [];
    const title = job ? "Start cut" : plate.active ? "Undo plate start" : "Clear the table";
    const dialog = document.createElement("dialog");
    dialog.className = "plate-dialog";
    dialog.id = "plateDialog";
    dialog.setAttribute("aria-labelledby","plateTitle");
    function label(item){
      if (item.plateId) return "On table " + item.plateId + " · Original " + spec(item);
      if (item.remnantId) return "Drop " + item.remnantId + " · " + spec(item) + (item.location ? " · "+item.location : "");
      return item.material + " · " + item.thickness + "″ · " + item.size + " ft · " + item.available + " available";
    }
    const groups = [false,true].map(confirm => {
      const items = choices.map((item,index)=>item.confirmSpec===confirm
        ? `<option value="${index}">${escape(label(item))}</option>` : "").join("");
      return items ? `<optgroup label="${confirm?"Verify specification on the plate":"Matches job"}">${items}</optgroup>` : "";
    }).join("");
    const jobSpec = job ? [job.material || "Grade unspecified",stock.inches(job.thickness) ? job.thickness+"″" : "Thickness unspecified"].join(" · ") : "";
    dialog.innerHTML = `<form>
      <header class="plate-head"><h2 id="plateTitle">${title}</h2><p>${escape(job ? jobLabel(job) : plate.plateId + " · " + jobLabel(plate))}</p></header>
      <div class="plate-body"><strong>${escape(job ? jobSpec : "Original stock · " + spec(plate.source))}</strong>
      ${job ? `<label>Plate to use<select name="source" required><option value="">Choose stock…</option>${groups}</select></label>
        <div class="plate-preview" aria-live="polite"></div>
        <label class="plate-check" hidden><input type="checkbox" name="specChecked">I checked the grade and thickness against the job.</label>` :
        plate.active ? `<label class="plate-check"><input type="checkbox" name="uncut" required>No cut was made. Reverse this start and restore its source.</label>` :
        `<label>What remains?<select name="action">
          <option value="return">Return usable drops</option><option value="scrap">Used up / scrap only</option></select></label>
          <div class="plate-returns"><p>Measure the usable rectangle in inches. Mark each piece with the ID below.</p>
          <div class="plate-pieces"></div><button type="button" class="plate-link" data-add-drop>+ Add another drop</button></div>
          <label class="plate-check" hidden><input type="checkbox" name="discard">No usable material remains on this plate.</label>`}
      <div role="alert" class="plate-error"></div></div>
      <div class="plate-footer"><button class="plate-link" type="button" data-cancel>Cancel</button>
      <button type="submit">${job ? "Start cut" : plate.active ? "Undo start" : "Return to stock"}</button></div>
    </form>`;
    const form = dialog.querySelector("form");
    const field = name => form.elements.namedItem(name);
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector(".plate-error");
    const check = form.querySelector(".plate-check");
    const pieces = form.querySelector(".plate-pieces");
    const rows = () => [...pieces.querySelectorAll("fieldset")];
    let saving = false;
    function update(){
      error.textContent = "";
      if (job){
        const item = choices[field("source").value];
        submit.disabled = !item;
        check.hidden = !item?.confirmSpec;
        field("specChecked").checked = false;
        field("specChecked").required = !check.hidden;
        form.querySelector(".plate-preview").textContent = !item
          ? choices.length ? "Choose the plate actually loaded on the table." : "No matching stock. Check Inventory → Material."
          : item.plateId ? "Continue on " + item.plateId + " after " + item.lastJob + ". Check remaining space. No second deduction."
          : item.remnantId ? "Use " + item.remnantId + " from the drop list. Whole sheets stay unchanged."
          : item.material + " · " + item.size + " ft · " + item.available + " → " + (item.available-1) + " whole sheets.";
      } else if (!plate.active){
        const scrap = field("action").value === "scrap";
        form.querySelector(".plate-returns").hidden = scrap;
        field("discard").required = scrap;
        field("discard").checked = false;
        check.hidden = !scrap;
        submit.textContent = scrap ? "Clear plate" : "Return to stock";
        rows().forEach((row,i)=>{
          row.disabled = scrap;
          row.querySelector("legend").textContent = "R-" + plate.plateId.slice(2) + "-" + (i+1);
          row.querySelector("button").hidden = rows().length===1;
        });
      }
    }
    function addDrop(){
      const row = document.createElement("fieldset");
      row.innerHTML = `<legend></legend><label>Width (in)<input name="width" placeholder="18" required></label>
        <label>Length (in)<input name="length" placeholder="36" required></label>
        <label>Rack (optional)<input name="location" maxlength="60" placeholder="A2"></label>
        <button type="button" class="plate-link">Remove</button>`;
      row.querySelector("button").onclick = ()=>{row.remove();update();};
      pieces.append(row);
      update();
      row.querySelector("input").focus();
    }
    if (pieces){
      addDrop();
      form.querySelector("[data-add-drop]").onclick = addDrop;
    }
    if (job && choices.filter(item=>!item.confirmSpec).length===1) field("source").value = "0";
    form.querySelector("select")?.addEventListener("change",update);
    update();
    form.querySelector("[data-cancel]").onclick = ()=>dialog.close();
    dialog.addEventListener("cancel",event=>{if(saving)event.preventDefault();});
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    form.onsubmit = async event=>{
      event.preventDefault();
      if (saving) return;
      const op = {revision:baseline.syncMeta.rev};
      if (job){
        const item = choices[field("source").value];
        if (!item) return;
        Object.assign(op,{action:"start",jobId:job.id,key:item.key,specChecked:field("specChecked").checked});
      } else {
        op.plateId = plate.plateId;
        if (plate.active) Object.assign(op,{action:"undo",startId:plate.id,uncut:field("uncut").checked});
        else if (field("action").value === "scrap") Object.assign(op,{action:"scrap",discard:field("discard").checked});
        else {
          op.action = "return";
          op.pieces = rows().map(row=>Object.fromEntries([...row.querySelectorAll("input")].map(input=>[input.name,input.value])));
          try { stock.returnsFor(plate.source,plate.plateId,op.pieces); }
          catch(err){ error.textContent=err.message; return; }
        }
      }
      const enabled = [...form.elements].filter(el=>!el.disabled);
      const caption = submit.textContent;
      saving = true;
      enabled.forEach(el=>el.disabled=true);
      submit.textContent = "Verifying…";
      error.textContent = "";
      try {
        const result = await window.savePlateMovement(op);
        if (result.requiresReload || result.indeterminate){
          error.textContent = "Save uncertain. Reload and check plate movements before retrying.";
          form.querySelector("[data-cancel]").disabled=false;
          return;
        }
        if (!result.saved || !result.verified) throw Error(result.error || "Stock change was not verified.");
        dialog.close();
        if (typeof hideBubble==="function") hideBubble();
        route({preserveScroll:true,scrollY:window.scrollY});
        toast(job ? "Cut started · " + balances().byJob.get(job.id)?.plateId :
          op.action==="return" ? "Drops returned to inventory" : op.action==="undo" ? "Start reversed" : "Plate cleared");
      } catch(err){
        error.textContent = err.message;
        enabled.forEach(el=>el.disabled=false);
        submit.textContent=caption;
      } finally {saving=false;}
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  document.addEventListener("click",event=>{
    const trigger = event.target.closest?.("[data-plate-start],[data-plate-manage]");
    if (!trigger) return;
    event.preventDefault();
    event.stopPropagation();
    open(trigger);
  },true);
  window.OMAXPlateUI = Object.freeze({startButton,historyLabel,panel,confirmCompletion,completionMessage});
})();
