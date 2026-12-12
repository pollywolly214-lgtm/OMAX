/* =========================================================
   OMAX 1530 Maintenance Tracker — v7.1 (Regenerated)
   - Firestore cloud sync (email/password modal; shared workspace doc)
   - 3-month calendar + hover bubbles
   - Hours log → Δ distribution for maintenance intervals
   - Cutting Jobs with efficiency model + required/day
   - Pump Efficiency widget (baseline + daily RPM logs + chart)
   - Settings + Costs (incl. materials) + lightweight Inventory
   - Route-based rendering
   - Minimal CSS injection (if stylesheet is missing)
   ========================================================= */

/* =================== CONSTANTS / GLOBALS =================== */
const APP_SCHEMA = 72;
const DEFAULT_DAILY_HOURS = 8;
let DAILY_HOURS = DEFAULT_DAILY_HOURS;
const JOB_RATE_PER_HOUR = 250; // $/hr (default charge when a job doesn't set its own rate)
const JOB_BASE_COST_PER_HOUR = 30; // $/hr baseline internal cost applied to every job
// Decide workspace based on hostname (all hosts write to production).
const WORKSPACE_ID = (() => {
  if (typeof window !== "undefined") {
    return "github-prod";
  }
  // Fallback for non-browser contexts so build-time scripts default to production doc
  return "github-prod";
})();

function isVercelPreviewRuntime(){
  if (typeof window === "undefined" || !window.location) return false;
  const params = new URLSearchParams(window.location.search || "");
  const readonlyFlag = params.get("previewReadonly") === "1";
  if (!readonlyFlag) return false;
  const host = String(window.location.hostname || "").toLowerCase();
  if (!(host.endsWith(".vercel.app") || host === "vercel.app")) return false;
  const subdomain = host.split(".")[0] || "";
  const isPreviewHost = subdomain.includes("-git-") || subdomain.includes("---");
  return isPreviewHost;
}

if (typeof window !== "undefined") {
  window.WORKSPACE_ID = WORKSPACE_ID;
  window.workspaceRef = null;
  window.workspaceDocRef = null;
  window.DEBUG_MODE = new URLSearchParams(window.location.search).get("debug") === "1";
  const __omaxParams = new URLSearchParams(window.location.search || "");
  window.__recoveryInspectMode = __omaxParams.get("recovery") === "1"
    || __omaxParams.get("readonly") === "1"
    || __omaxParams.get("diagnostics") === "1";
  window.__autosaveDisabled = window.__recoveryInspectMode === true;
  window.__cloudLoadAttemptComplete = false;
  window.__initialAdoptComplete = false;
  window.__localBackupOnlyMode = false;
  window.__loadedCloudRevisionForSaveGuard = 0;
}

function isRecoveryMode(){
  return typeof window !== "undefined" && window.__recoveryInspectMode === true;
}

function enterMissingStateRecovery(observedState = null){
  window.__recoveryInspectMode = true;
  window.__autosaveDisabled = true;
  window.__lastLoadedCloudState = observedState;
  window.__missingAuthoritativeState = { atISO:new Date().toISOString(), path:FB.docRef?.path || "", reason:"Authoritative state is missing or empty. Writes stopped; export cloud/local evidence and review recovery. No defaults were written." };
  setCloudLoadGate({ loadComplete:true, adoptComplete:false });
  blockCloudSave(window.__missingAuthoritativeState.reason);
  renderRecoveryDiagnosticsPanel();
}

function inspectBrowserStorageReadOnly(){
  const entries = [];
  try {
    for (let i=0; i<localStorage.length; i++){
      const key = localStorage.key(i);
      entries.push({ key, approximateBytes:2 * (key.length + (localStorage.getItem(key) || "").length) });
    }
    return { entries, approximateBytes:entries.reduce((n,x)=>n+x.approximateBytes,0), cleanupActions:[] };
  } catch (error){ return { entries, error:String(error?.message || error), cleanupActions:[] }; }
}

function setCloudLoadGate({ loadComplete = false, adoptComplete = false } = {}){
  if (typeof window === "undefined") return;
  window.__cloudLoadAttemptComplete = Boolean(loadComplete);
  window.__initialAdoptComplete = Boolean(adoptComplete);
}

function blockCloudSave(reason, details = null){
  const message = `Cloud save blocked: ${reason}`;
  if (typeof window !== "undefined"){
    window.__lastCloudSaveBlock = {
      atISO: new Date().toISOString(),
      reason,
      details,
      message
    };
  }
  if (details) console.error(message, details);
  else console.warn(message);
  try { if (typeof toast === "function") toast(message); } catch (_err){}
  return false;
}

function canWriteCloud(reason = "cloud save"){
  if (typeof window === "undefined") return false;
  // MCAP read-side integration is intentionally fail-closed. Do not let any
  // legacy writer mutate app/state after a Storage index becomes authoritative.
  if (authoritativeBackendMode === "sharded" && !MCAP_SHARDED_WRITES_ACTIVE) return blockCloudSave(
    `${reason}; Storage-backed authority is still read-only until full writer cutover tests pass.`);
  if (isRecoveryMode()) return blockCloudSave(`${reason}; Recovery Mode is read-only, cloud saves disabled.`);
  if (window.__autosaveDisabled) return blockCloudSave(`${reason}; autosave is disabled.`);
  if (window.maintenanceCalendarCancellationApi?.isBusy() && reason !== "maintenance calendar cancellation") return blockCloudSave(`${reason}; a maintenance cancellation is being verified.`);
  if (window.maintenanceTaskDeletionApi?.isBusy() && reason !== "maintenance task deletion") return blockCloudSave(`${reason}; a maintenance task archive transfer is being verified.`);
  if (window.inventoryDeletionApi?.isBusy() && reason !== "inventory archive transfer") return blockCloudSave(`${reason}; an inventory archive transfer is being verified.`);
  if (window.__pumpBaselineMutationPending && reason !== "pump baseline commit") return blockCloudSave(`${reason}; a pump baseline is being verified.`);
  if (window.__pumpLogMutationPending && reason !== "pump log commit") return blockCloudSave(`${reason}; a pump log is being verified.`);
  if (window.__waterQualityMutationPending && reason !== "water quality commit") return blockCloudSave(`${reason}; a water-quality check is being verified.`);
  if (!window.__cloudLoadAttemptComplete || !window.__initialAdoptComplete){
    return blockCloudSave(`${reason}; cloud load/adoption is not complete.`);
  }
  if (window.__localBackupOnlyMode){
    return blockCloudSave(`${reason}; local backup was loaded without a cloud baseline. Export/review before any restore.`);
  }
  return true;
}
let CUTTING_BASELINE_WEEKLY_HOURS = 56;
let CUTTING_BASELINE_DAILY_HOURS = CUTTING_BASELINE_WEEKLY_HOURS / 7;
const TIME_EFFICIENCY_WINDOWS = [
  { key: "7d", label: "1W", days: 7, description: "Past 7 days" },
  { key: "30d", label: "1M", days: 30, description: "Past 30 days" },
  { key: "90d", label: "3M", days: 90, description: "Past 3 months" },
  { key: "182d", label: "6M", days: 182, description: "Past 6 months" },
  { key: "365d", label: "1Y", days: 365, description: "Past year" }
];
const PREDICTION_AVERAGE_WINDOWS = [
  { value: 7, label: "1 week" },
  { value: 14, label: "2 weeks" },
  { value: 30, label: "1 month" },
  { value: 60, label: "2 months" },
  { value: 90, label: "3 months" }
];
const DEFAULT_PREDICTION_AVERAGE_WINDOW = 60;
const DEFAULT_APP_CONFIG = {
  excludeWeekends: false,
  dailyHours: DEFAULT_DAILY_HOURS,
  predictionMode: "fixed",
  averageWindowDays: DEFAULT_PREDICTION_AVERAGE_WINDOW,
  timeEfficiencyGoalMode: "maximum",
  mondayStartLookback: false,
  maintenanceCalendarNewRecordsSystem: "v2"
};
let appConfig = { ...DEFAULT_APP_CONFIG };

const CLEAR_DATA_PASSWORD = (typeof window !== "undefined" && typeof window.CLEAR_DATA_PASSWORD === "string" && window.CLEAR_DATA_PASSWORD)
  ? window.CLEAR_DATA_PASSWORD
  : "reset-omax";
if (typeof window !== "undefined") window.CLEAR_DATA_PASSWORD = CLEAR_DATA_PASSWORD;

window.APP_SCHEMA = APP_SCHEMA;

if (typeof window !== "undefined"){
  window.cloudDashboardLayout = {};
  window.cloudCostLayout = {};
  window.cloudJobLayout = {};
  window.cloudDashboardLayoutLoaded = false;
  window.cloudCostLayoutLoaded = false;
  window.cloudJobLayoutLoaded = false;
  window.CUTTING_BASELINE_WEEKLY_HOURS = CUTTING_BASELINE_WEEKLY_HOURS;
  window.CUTTING_BASELINE_DAILY_HOURS = CUTTING_BASELINE_DAILY_HOURS;
  window.TIME_EFFICIENCY_WINDOWS = TIME_EFFICIENCY_WINDOWS;
  window.PREDICTION_AVERAGE_WINDOWS = PREDICTION_AVERAGE_WINDOWS;
  window.appConfig = appConfig;
  window.getConfiguredDailyHours = getConfiguredDailyHours;
  window.getSchedulingDailyHours = getSchedulingDailyHours;
  window.getFixedDailyHours = getFixedDailyHours;
  window.getAverageDailyCutHours = getAverageDailyCutHours;
  window.getPredictionHoursSummary = getPredictionHoursSummary;
  window.normalizePredictionAverageWindow = normalizePredictionAverageWindow;
  window.shouldExcludeWeekends = shouldExcludeWeekends;
  window.setAppConfig = setAppConfig;
  window.normalizeAppConfig = normalizeAppConfig;
  window.setDailyCutHoursEntry = setDailyCutHoursEntry;
  window.getDailyCutHoursEntry = getDailyCutHoursEntry;
  window.normalizeDailyCutHours = normalizeDailyCutHours;
  window.normalizeDateISO = normalizeDateISO;
  window.getMaintenanceCalendarNewRecordsSystem = getMaintenanceCalendarNewRecordsSystem;
  window.isMaintenanceV2NewRecordsPreferred = isMaintenanceV2NewRecordsPreferred;
  window.__opportunityStateReady = false;
}

/* Root helpers */
const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
function debounce(fn, ms=250){
  let t;
  let lastArgs;
  const debounced = (...a)=>{
    lastArgs = a;
    clearTimeout(t);
    t = setTimeout(()=>{
      t = null;
      return fn(...(lastArgs || []));
    }, ms);
  };
  debounced.flush = ()=>{
    if (!t) return false;
    clearTimeout(t);
    t = null;
    fn(...(lastArgs || []));
    return true;
  };
  debounced.flushResult = ()=>{
    if (!t) return false;
    clearTimeout(t);
    t = null;
    return fn(...(lastArgs || []));
  };
  debounced.now = (...a)=>{
    if (t){
      clearTimeout(t);
      t = null;
    }
    lastArgs = a;
    return fn(...a);
  };
  debounced.cancel = ()=>{
    if (!t) return;
    clearTimeout(t);
    t = null;
  };
  return debounced;
}
let lastGeneratedIdTime = 0;
function genId(name){
  const base = String(name || "item").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,80) || "item";
  lastGeneratedIdTime = Math.max(Date.now(), lastGeneratedIdTime + 1);
  const entropy = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID().replace(/-/g, "")
    : Math.random().toString(36).slice(2);
  // Keep the final timestamp segment for existing job ordering readers.
  return `${base}_${entropy}_${lastGeneratedIdTime.toString(36)}`;
}

function inspectInventoryIdentities(items, folders){
  const issues = [];
  for (const [collection, records] of [["inventory", items], ["inventoryFolders", folders]]){
    const seen = new Set();
    if (!Array.isArray(records)){ issues.push({collection, reason:"invalid collection"}); continue; }
    records.forEach((record, index)=>{
      const id = record?.id == null ? "" : String(record.id);
      if (!id) issues.push({collection, index, reason:"missing identity"});
      else if (seen.has(id)) issues.push({collection, index, id, reason:"duplicate identity"});
      seen.add(id);
    });
  }
  return issues;
}
function parseDateLocal(value){
  if (value == null) return null;

  const fromUTCParts = (dt)=>{
    if (!(dt instanceof Date)) return null;
    if (Number.isNaN(dt.getTime())) return null;
    return new Date(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
  };

  // Direct Date instance
  if (value instanceof Date){
    return fromUTCParts(value);
  }

  // Firestore Timestamp (has toDate()) or other date-like objects
  if (value && typeof value === "object"){
    if (typeof value.toDate === "function"){
      try {
        const dt = value.toDate();
        const normalized = fromUTCParts(dt);
        if (normalized) return normalized;
      } catch (err) {
        console.warn("parseDateLocal: toDate() failed", err);
      }
    }
    if (typeof value.seconds === "number"){
      try {
        const millis = (value.seconds * 1000) + (typeof value.nanoseconds === "number" ? Math.floor(value.nanoseconds/1e6) : 0);
        const dt = new Date(millis);
        const normalized = fromUTCParts(dt);
        if (normalized) return normalized;
      } catch (err) {
        console.warn("parseDateLocal: seconds conversion failed", err);
      }
    }
  }

  // ISO string (YYYY-MM-DD)
  if (typeof value === "string"){
    const trimmed = value.trim();
    if (!trimmed) return null;
    const dateOnly = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/);
    if (dateOnly){
      const [y, m, d] = dateOnly[1].split("-").map(Number);
      const parsed = new Date(y, m-1, d);
      // The Date constructor silently rolls impossible calendar values (for
      // example 2026-02-31) into the next month.  Reject those values instead
      // of allowing a mistyped business date to be saved under another day.
      if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) return null;
      return parsed;
    }
  }

  const dt = new Date(value);
  const normalized = fromUTCParts(dt);
  return normalized ?? null;
}
function ymd(d){
  const dt = parseDateLocal(d);
  if (!dt) return "";
  const m = dt.getMonth()+1;
  const day = dt.getDate();
  return `${dt.getFullYear()}-${m<10?'0':''}${m}-${day<10?'0':''}${day}`;
}

function isWeekendDate(d){
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return false;
  const day = d.getDay();
  return day === 0 || day === 6;
}

function normalizeDateISO(value){
  if (!value) return null;
  if (value instanceof Date){
    return ymd(value);
  }
  if (typeof value === "string"){
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)){
      const parsed = parseDateLocal(trimmed);
      // A validated business-date string is already canonical. Re-parsing its
      // local midnight through ymd's UTC Date path shifts it in positive zones.
      return parsed ? trimmed : null;
    }
    const parsed = parseDateLocal(trimmed);
    if (parsed) return ymd(parsed);
    return null;
  }
  try {
    const parsed = parseDateLocal(value);
    if (parsed) return ymd(parsed);
  } catch (_err){}
  return null;
}

function clampDailyCutHours(value){
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  if (num > 24) return 24;
  return num;
}

function normalizePredictionAverageWindow(value){
  const raw = Number(value);
  const match = PREDICTION_AVERAGE_WINDOWS.find(option => option.value === raw);
  return match ? match.value : DEFAULT_PREDICTION_AVERAGE_WINDOW;
}

function normalizeAppConfig(config){
  const normalized = { ...DEFAULT_APP_CONFIG };
  if (config && typeof config === "object"){
    if (typeof config.excludeWeekends === "boolean") normalized.excludeWeekends = config.excludeWeekends;
    if (config.dailyHours != null){
      const clamped = clampDailyCutHours(config.dailyHours);
      if (clamped > 0) normalized.dailyHours = clamped;
    }
    if (config.predictionMode === "average" || config.predictionMode === "fixed"){
      normalized.predictionMode = config.predictionMode;
    } else if (config.dailyHours != null){
      normalized.predictionMode = "fixed";
    }
    normalized.averageWindowDays = normalizePredictionAverageWindow(config.averageWindowDays);
    normalized.timeEfficiencyGoalMode = config.timeEfficiencyGoalMode === "average" ? "average" : "maximum";
    if (typeof config.mondayStartLookback === "boolean") normalized.mondayStartLookback = config.mondayStartLookback;
    normalized.maintenanceCalendarNewRecordsSystem = "v2";
  }
  if (typeof window !== "undefined" && window.OMAXCutCostFeedback && Object.hasOwn(config || {}, "cutCostFeedback")) normalized.cutCostFeedback = window.OMAXCutCostFeedback.settings(config.cutCostFeedback);
  return normalized;
}

function getMaintenanceCalendarNewRecordsSystem(){
  return "v2";
}
function isMaintenanceV2NewRecordsPreferred(){
  return true;
}

function shouldExcludeWeekends(){
  try {
    return Boolean((appConfig || {}).excludeWeekends);
  } catch (_err){
    return false;
  }
}

function getFixedDailyHours(){
  const cfg = appConfig && typeof appConfig === "object" ? appConfig : DEFAULT_APP_CONFIG;
  const fixedHoursRaw = clampDailyCutHours(cfg.dailyHours);
  return fixedHoursRaw > 0 ? fixedHoursRaw : DEFAULT_DAILY_HOURS;
}

function getConfiguredDailyHours(){
  return getPredictionHoursSummary().effectiveHours;
}

function getSchedulingDailyHours(){
  return getFixedDailyHours();
}

function getPredictionHoursSummary(){
  const cfg = appConfig && typeof appConfig === "object" ? appConfig : DEFAULT_APP_CONFIG;
  const mode = cfg.predictionMode === "fixed" ? "fixed" : "average";
  const averageHours = getAverageDailyCutHours();
  const averageWindowDays = normalizePredictionAverageWindow(cfg.averageWindowDays);
  const averageWindowOption = PREDICTION_AVERAGE_WINDOWS.find(option => option.value === averageWindowDays)
    || PREDICTION_AVERAGE_WINDOWS.find(option => option.value === DEFAULT_PREDICTION_AVERAGE_WINDOW)
    || { value: averageWindowDays, label: `${averageWindowDays} days` };
  const fixedHours = getFixedDailyHours();
  const effectiveHours = (mode === "average" && Number.isFinite(averageHours) && averageHours > 0)
    ? averageHours
    : fixedHours;
  return {
    mode,
    averageHours,
    fixedHours,
    effectiveHours,
    averageWindowDays,
    averageWindowLabel: averageWindowOption.label
  };
}

function resolveEffectiveDailyCutHours(dailyList, totalList, startKey, endKey){
  const daily = normalizeDailyCutHours(dailyList);
  const totalsByDate = new Map();
  (Array.isArray(totalList) ? totalList : []).forEach(entry => {
    const key = normalizeDateISO(entry?.dateISO);
    const hours = Number(entry?.hours);
    if (key && Number.isFinite(hours) && hours >= 0) totalsByDate.set(key, hours);
  });
  const totals = Array.from(totalsByDate).sort(([a], [b])=> a.localeCompare(b));
  const currentDeltas = new Map();
  let previousTotal = null;
  totals.forEach(([key, hours])=>{
    if (previousTotal != null) currentDeltas.set(key, Math.max(0, hours - previousTotal));
    previousTotal = hours;
  });
  const effective = new Map();
  if (totals.length >= 2){
    let runningTotal = null;
    // Keep the existing compatibility boundary: a reading on the window's
    // first date is the baseline, not usage carried in from before the window.
    for (const [key, hours] of totals){
      if (key > startKey) break;
      runningTotal = hours;
    }
    for (const [key, hours] of totals){
      if (key < startKey) continue;
      if (key > endKey) break;
      if (runningTotal != null) effective.set(key, Math.max(0, hours - runningTotal));
      runningTotal = hours;
    }
  }
  daily.forEach(entry => {
    const key = entry.dateISO;
    if (key < startKey || key > endKey) return;
    if (entry.source === "manual" || !currentDeltas.has(key)){
      effective.set(key, entry.hours);
    } else {
      // A saved automatic entry is another representation of this delta.
      // Recompute it, retaining daily-entry clamping; legacy totals without a
      // daily representation retain the existing unclamped compatibility delta.
      // Daily entries on the window's first date remain eligible, unlike the
      // totals-only boundary baseline, when a preceding reading is available.
      effective.set(key, clampDailyCutHours(currentDeltas.get(key)));
    }
  });
  return effective;
}

function getAverageDailyCutHours(windowDaysOverride = null){
  const today = new Date();
  today.setHours(0,0,0,0);
  const cfg = appConfig && typeof appConfig === "object" ? appConfig : DEFAULT_APP_CONFIG;
  const windowDays = normalizePredictionAverageWindow(windowDaysOverride != null ? windowDaysOverride : cfg.averageWindowDays);
  const useMondayStartLookback = !!cfg.mondayStartLookback;
  const start = new Date(today);
  if (useMondayStartLookback){
    const day = today.getDay();
    const mondayOffset = (day + 6) % 7;
    const currentMonday = new Date(today);
    currentMonday.setDate(today.getDate() - mondayOffset);
    const weekSpanByWindow = { 7: 1, 14: 2, 30: 4, 60: 8, 90: 13 };
    const weeks = weekSpanByWindow[windowDays] || Math.max(1, Math.ceil(windowDays / 7));
    start.setTime(currentMonday.getTime());
    start.setDate(currentMonday.getDate() - ((weeks - 1) * 7));
  } else {
    start.setDate(start.getDate() - windowDays);
  }
  const startKey = ymd(start);
  const endKey = ymd(today);
  const excludeWeekends = shouldExcludeWeekends();

  const dailyMap = resolveEffectiveDailyCutHours(window.dailyCutHours, window.totalHistory, startKey, endKey);
  let eligibleDays = 0;
  let totalHours = 0;
  const cursor = new Date(start);
  while (cursor <= today){
    const day = cursor.getDay();
    const key = ymd(cursor);
    const include = !excludeWeekends || (day !== 0 && day !== 6);
    if (include){
      eligibleDays += 1;
      totalHours += (dailyMap.get(key) || 0);
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  if (!eligibleDays) return null;
  const rate = totalHours / eligibleDays;
  return (Number.isFinite(rate) && rate > 0) ? rate : null;
}

function refreshDerivedDailyHours(){
  DAILY_HOURS = getConfiguredDailyHours();
  const daysPerWeek = shouldExcludeWeekends() ? 5 : 7;
  CUTTING_BASELINE_DAILY_HOURS = DAILY_HOURS;
  CUTTING_BASELINE_WEEKLY_HOURS = DAILY_HOURS * daysPerWeek;
  if (typeof window !== "undefined"){
    window.DAILY_HOURS = DAILY_HOURS;
    window.CUTTING_BASELINE_DAILY_HOURS = CUTTING_BASELINE_DAILY_HOURS;
    window.CUTTING_BASELINE_WEEKLY_HOURS = CUTTING_BASELINE_WEEKLY_HOURS;
  }
  return DAILY_HOURS;
}

function setAppConfig(config){
  appConfig = normalizeAppConfig(config);
  if (typeof window !== "undefined"){
    window.appConfig = appConfig;
  }
  return refreshDerivedDailyHours();
}

appConfig = normalizeAppConfig((typeof window !== "undefined" && window.appConfig) ? window.appConfig : appConfig);
refreshDerivedDailyHours();

function normalizeTimeString(value){
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

function timeStringToMinutes(value){
  const normalized = normalizeTimeString(value);
  if (!normalized) return null;
  const [hh, mm] = normalized.split(":").map(Number);
  return (hh * 60) + mm;
}

/* Toast */
function toast(msg){
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  const fadeMs = 320;
  const displayMs = 3000;
  requestAnimationFrame(()=>{ t.classList.add("show"); });
  setTimeout(()=>{
    t.classList.remove("show");
    setTimeout(()=>{ t.remove(); }, fadeMs);
  }, displayMs);
}

/* ================ MINIMUM STYLE INJECTION ================== */
(function ensureStyles(){
  if (document.getElementById("mt-inline-styles")) return;
  const css = `
  .topnav{display:flex;gap:8px;align-items:center;margin-bottom:10px}
  .topnav button{padding:6px 10px;border:1px solid #dfe6f3;border-radius:8px;background:#fff;cursor:pointer}
  .topnav .right{margin-left:auto;color:#555}
  .container{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .block{background:#f9fbff;border:1px solid #e6ecf7;border-radius:10px;padding:12px}
  .small{font-size:12px}.muted{color:#666}.danger{color:#b00020}
  .mini-form{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .calendar-toolbar{margin-bottom:8px;display:flex;justify-content:flex-end;align-items:center;gap:8px}
  .calendar-add-btn{width:34px;height:34px;border-radius:50%;border:0;display:flex;align-items:center;justify-content:center;background:#0a63c2;color:#fff;font-size:20px;cursor:pointer;box-shadow:0 4px 8px rgba(10,99,194,.2)}
  .calendar-add-btn:hover{background:#084f9a}
  .calendar-add-btn:active{transform:translateY(1px)}
  table{width:100%;border-collapse:collapse} th,td{border:1px solid #e6ecf7;padding:6px;text-align:left;vertical-align:top}
  .grid{width:100%}
  .month{border:1px solid #e6ecf7;border-radius:10px;overflow:hidden;margin-bottom:10px}
  .month-header{background:#eef3fb;padding:6px 10px;font-weight:600}
  .weekdays,.week{display:grid;grid-template-columns:repeat(7,1fr)}
  .weekdays>div{padding:4px 6px;background:#f6f9fe;border-bottom:1px solid #e6ecf7;font-size:12px}
  .day{min-height:78px;position:relative;border-right:1px solid #f0f4fb;border-bottom:1px solid #f0f4fb;padding:2px}
  .day.other-month{background:#fafbfd;opacity:.6}
  .day.downtime{background:#ffe5e5}
  .day.downtime .date{color:#b71c1c}
  .day.today{outline:2px solid #0a63c2;outline-offset:-2px}
  .date{font-size:12px;color:#555;margin-bottom:2px}
  .day-add-bubble{position:absolute;bottom:6px;right:6px;width:28px;height:28px;border-radius:50%;border:0;display:flex;align-items:center;justify-content:center;background:#0a63c2;color:#fff;font-size:18px;font-weight:600;cursor:pointer;box-shadow:0 6px 12px rgba(10,99,194,.25);opacity:0;transform:scale(.85);transition:opacity .18s ease,transform .18s ease;z-index:3}
  .day-add-bubble.is-visible{opacity:1;transform:scale(1)}
  .day-add-bubble:hover{background:#084f9a}
  .day-add-bubble:active{transform:scale(.92)}
  .day-add-bubble:focus-visible{outline:2px solid #fff;outline-offset:-2px;box-shadow:0 0 0 3px rgba(10,99,194,.35)}
  .event.generic,.job-bar{display:block;padding:2px 6px;margin:2px 0;border-radius:8px;cursor:pointer;border:1px solid transparent}
  .event.generic{background:#fff0d6;border-color:#ffe1a5}
  .job-bar{background:#e1efff;border-color:#cddffb}
  /* Bubble */
  #bubble.bubble{position:absolute;z-index:9999;background:#fff;border:1px solid #dfe6f3;border-radius:10px;box-shadow:0 6px 18px rgba(15,25,40,.12);padding:10px;min-width:260px}
  #bubble.bubble::before{content:"";position:absolute;top:-6px;left:16px;width:12px;height:12px;background:#fff;transform:rotate(45deg);border-left:1px solid #dfe6f3;border-top:1px solid #dfe6f3}
  .bubble-title{font-weight:700;margin-bottom:6px}
  .bubble-kv{display:flex;justify-content:space-between;gap:10px;font-size:13px;margin:3px 0}
  .bubble-kv span:first-child{color:#5a6478;font-weight:600}
  .bubble-kv span:last-child{color:#0a63c2;font-weight:600}
  .bubble-actions{display:flex;gap:8px;margin-top:8px}
  .cal-task,.cal-job{position:relative;display:block;cursor:pointer}
  /* Chips */
  .chip{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;line-height:18px;border:1px solid transparent;background:#eef1f7;color:#333}
  .chip.green{background:#e5f6eb;color:#2e7d32;border-color:#ccebd6}
  .chip.green-better{background:#dff8e9;color:#1b5e20;border-color:#bce9d2;font-weight:600}
  .chip.yellow{background:#fff7d1;color:#8a6d00;border-color:#f2e4a3}
  .chip.orange{background:#ffe6d6;color:#a14d00;border-color:#ffd0b5}
  .chip.red{background:#ffe1e1;color:#c62828;border-color:#ffc9c9}
  /* Toast */
  .toast{position:fixed;right:14px;bottom:14px;background:#0a63c2;color:#fff;padding:10px 12px;border-radius:10px;opacity:0;transform:translateY(6px);transition:all .2s}
  .toast.show{opacity:1;transform:translateY(0)}
  /* Pump widget */
  .pump-card{display:block}
  .pump-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:8px}
  .pump-col{background:#fff;border:1px solid #dde3ee;border-radius:10px;padding:12px}
  details > summary {cursor: pointer;}
  details > summary::-webkit-details-marker {display: none;}
  `;
  const st = document.createElement("style"); st.id = "mt-inline-styles"; st.textContent = css; document.head.appendChild(st);
})();

/* ====================== FIREBASE =========================== */
let FB = {
  app: null,
  auth: null,
  db: null,
  storage: null,
  storageInitializationAttempted: false,
  storageInitializationError: "",
  user: null,
  docRef: null,
  workspaceRef: null,
  workspaceDoc: null,
  ready: false
};

let firebaseInitStarted = false;
let firebaseSettingsApplied = false;
let workspaceMetadataWritesBlocked = false;
let workspaceStateUnsubscribe = null;
let authorityIndexUnsubscribe = null;
let authoritativeBackendMode = "unknown";
// Keep closed until Storage CAS, protected mutations and old-client lockout
// have passed authoritative integration tests. Not a browser-configurable flag.
// A hosted preview shares the Firebase project. Only the live Pages app may write sharded state.
const MCAP_SHARDED_WRITES_ACTIVE = window.location.origin === "https://pollywolly214-lgtm.github.io" && window.location.pathname.startsWith("/OMAX/");
let lastAppliedCloudRevision = 0;
let hasPendingLocalChanges = false;
let lastLocalMutationAt = 0;
const CLOUD_SYNC_CLIENT_KEY = "cloud_sync_client_id_v1";
const LOCAL_STATE_BACKUP_KEY = "omax_local_state_backup_v1";
const CUT_FILE_STORAGE_BUCKET = "wj-tracker-v2.firebasestorage.app";


const FIRESTORE_WARN_BYTES = 850000;
const FIRESTORE_STRONG_WARN_BYTES = 900000;
const FIRESTORE_BLOCK_BYTES = 975000;
const SAVE_LOG_THROTTLE_MS = 30000;
let lastSaveLogWriteAt = 0;
const REQUIRED_PROTECTED_DATA_PATHS = [
  "waterQualityChecks",
  "cuttingJobs",
  "completedCuttingJobs",
  "cuttingJobDatabase",
  "tasksInterval",
  "tasksAsReq",
  "settingsFolders",
  "folders",
  "jobFolders",
  "inventory",
  "inventoryFolders",
  "inventoryMaterials",
  "inventoryTransactions",
  "receiptTrackerWeeks",
  "orderRequests",
  "weeklyCostReports",
  "dailyCutHours",
  "totalHistory",
  "pumpEff",
  "garnetCleanings",
  "appConfig",
  "dashboardLayout",
  "costLayout",
  "jobLayout",
  "maintenanceTasksV2",
  "maintenanceCalendarInstancesV2",
  "maintenanceOccurrencesV2",
  "oneDriveJobConfig",
  "cuttingJobs.manualLogs",
  "completedCuttingJobs.manualLogs",
  "tasksInterval.completedDates",
  "tasksInterval.manualHistory",
  "tasksInterval.occurrenceNotes",
  "tasksInterval.occurrenceHours",
  "tasksInterval.removedOccurrences",
  "tasksInterval.calendarCancellations",
  "tasksAsReq.completedDates",
  "tasksAsReq.manualHistory",
  "tasksAsReq.occurrenceNotes",
  "tasksAsReq.occurrenceHours",
  "tasksAsReq.removedOccurrences",
  "tasksAsReq.calendarCancellations"
];
const PROTECTED_FIELD_REGISTRY = [
  { path:"tasksInterval.calendarCancellations", label:"Interval calendar cancellation evidence", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksInterval", nestedKey:"calendarCancellations", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq.calendarCancellations", label:"As-required calendar cancellation evidence", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksAsReq", nestedKey:"calendarCancellations", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"waterQualityChecks", label:"Water-quality check history", category:"machine history", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"cuttingJobs", label:"Active cutting jobs", category:"jobs", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"completedCuttingJobs", label:"Completed cutting jobs", category:"jobs", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"cuttingJobDatabase", label:"Cutting job database", category:"jobs", expectedShape:"arrayOrObject", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksInterval", label:"Interval maintenance tasks", category:"maintenance", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq", label:"As-required maintenance tasks", category:"maintenance", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"settingsFolders", label:"Settings folders", category:"config", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"folders", label:"General folders", category:"config", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"jobFolders", label:"Job folders", category:"jobs", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"inventory", label:"Inventory items", category:"inventory", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"inventoryFolders", label:"Inventory folders", category:"inventory", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"inventoryMaterials", label:"Inventory material matrix", category:"inventory", expectedShape:"arrayOrObject", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"inventoryTransactions", label:"Inventory transactions", category:"inventory", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"receiptTrackerWeeks", label:"Receipt tracker weeks", category:"orders", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"orderRequests", label:"Order requests", category:"orders", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"weeklyCostReports", label:"Weekly cost reports", category:"orders", expectedShape:"arrayOrObject", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"dailyCutHours", label:"Daily cut hours", category:"machine history", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"totalHistory", label:"Machine hour total history", category:"machine history", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"pumpEff", label:"Pump efficiency history", category:"machine history", expectedShape:"arrayOrObject", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"garnetCleanings", label:"Garnet cleaning history", category:"machine history", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"appConfig", label:"Application configuration", category:"config", expectedShape:"object", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"dashboardLayout", label:"Dashboard layout", category:"layouts", expectedShape:"object", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"costLayout", label:"Cost layout", category:"layouts", expectedShape:"object", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"jobLayout", label:"Job layout", category:"layouts", expectedShape:"object", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"maintenanceTasksV2", label:"Maintenance tasks V2", category:"maintenance", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"maintenanceCalendarInstancesV2", label:"Maintenance calendar instances V2", category:"maintenance", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"maintenanceOccurrencesV2", label:"Maintenance occurrences V2", category:"maintenance", expectedShape:"array", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"oneDriveJobConfig", label:"OneDrive/reference folder config", category:"jobs", expectedShape:"object", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"cuttingJobs.manualLogs", label:"Active cutting job manual logs", category:"jobs", expectedShape:"nestedCount", parentPath:"cuttingJobs", nestedKey:"manualLogs", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"completedCuttingJobs.manualLogs", label:"Completed cutting job manual logs", category:"jobs", expectedShape:"nestedCount", parentPath:"completedCuttingJobs", nestedKey:"manualLogs", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksInterval.completedDates", label:"Interval task completed dates", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksInterval", nestedKey:"completedDates", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksInterval.manualHistory", label:"Interval task manual history", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksInterval", nestedKey:"manualHistory", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksInterval.occurrenceNotes", label:"Interval task occurrence notes", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksInterval", nestedKey:"occurrenceNotes", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksInterval.occurrenceHours", label:"Interval task occurrence hours", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksInterval", nestedKey:"occurrenceHours", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksInterval.removedOccurrences", label:"Interval task removed occurrences", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksInterval", nestedKey:"removedOccurrences", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq.completedDates", label:"As-required task completed dates", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksAsReq", nestedKey:"completedDates", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq.manualHistory", label:"As-required task manual history", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksAsReq", nestedKey:"manualHistory", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq.occurrenceNotes", label:"As-required task occurrence notes", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksAsReq", nestedKey:"occurrenceNotes", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq.occurrenceHours", label:"As-required task occurrence hours", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksAsReq", nestedKey:"occurrenceHours", allowEmptyOnNewWorkspace:true, dangerousDrop:true },
  { path:"tasksAsReq.removedOccurrences", label:"As-required task removed occurrences", category:"maintenance", expectedShape:"nestedCount", parentPath:"tasksAsReq", nestedKey:"removedOccurrences", allowEmptyOnNewWorkspace:true, dangerousDrop:true }
];
// Legacy diagnostics still iterate this compatibility list, but SAFE-03
// hard save blocking is registry-driven via PROTECTED_FIELD_REGISTRY.
const PROTECTED_STATE_FIELDS = [
  "waterQualityChecks",
  "cuttingJobs",
  "completedCuttingJobs",
  "tasksInterval",
  "tasksAsReq",
  "maintenanceTasksV2",
  "maintenanceCalendarInstancesV2",
  "maintenanceOccurrencesV2",
  "receiptTrackerWeeks",
  "orderRequests",
  "dailyCutHours",
  "totalHistory",
  "pumpEff",
  "garnetCleanings",
  "inventory",
  "inventoryFolders",
  "inventoryMaterials",
  "settingsFolders",
  "appConfig",
  "dashboardLayout",
  "costLayout",
  "jobLayout"
];

function estimatePayloadBytes(payload){
  try {
    const json = JSON.stringify(payload || {});
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(json).length;
    return new Blob([json]).size;
  } catch (_err){
    return Number.MAX_SAFE_INTEGER;
  }
}


const LARGE_CONTENT_KEY_PATTERN = /(base64|filedata|dataurl|previewurl|previewdata|filecontent|content|raw|blob|attachment|image|file|dxf|ord|omx)/i;
const SAFE_FILE_METADATA_KEY_PATTERN = /^(name|type|size|label|path|storagepath|externalurl|downloadurl|onedriveurl|attachedatiso|uploadedatiso|extension)$/i;
const EMBEDDED_CONTENT_KEY_PATTERN = /^(dataurl|previewurl|previewdata|filedata|filecontent|raw|content|blob|base64)$/i;

function isDataUrl(value){
  const raw = String(value || "").trim();
  return /^data:(image|application)\//i.test(raw);
}

function isLikelyEmbeddedFileContent(key, value){
  if (typeof value !== "string") return false;
  const raw = String(value || "");
  const normalizedKey = String(key || "").toLowerCase();
  if (isDataUrl(raw)) return true;
  if (EMBEDDED_CONTENT_KEY_PATTERN.test(normalizedKey)) return true;
  if (/base64|blob|binary|dxf|ord|omx/i.test(normalizedKey) && raw.length > 256) return true;
  if (/^https?:\/\//i.test(raw)) return false;
  return raw.length > 8192 && LARGE_CONTENT_KEY_PATTERN.test(normalizedKey);
}

function isSafeMetadataString(key, value){
  const raw = String(value || "").trim();
  if (!SAFE_FILE_METADATA_KEY_PATTERN.test(String(key || ""))) return false;
  if (isDataUrl(raw)) return false;
  if (raw.length > 2048) return false;
  return true;
}
function isProtectedBusinessDataKey(key){
  const normalized = String(key || "").toLowerCase();
  return /(tasksinterval|tasksasreq|completeddates|manualhistory|calendardateiso|recurrence|removedoccurrences|occurrenceoverrides|maintenancetasksv2|maintenanceoccurrencesv2|maintenancecalendarinstancesv2|settingsfolders|folders|inventory|inventoryfolders|inventorymaterials|inventorytransactions|orderrequests|receipttrackerweeks|weeklycostreports|purchase|vendor|tolerance|inspection|quality|layout|dashboardlayout|costlayout|joblayout|tolerancelayout)/i.test(normalized);
}

function sanitizeValueForStorage(value, { dropHeavyHistory = false, provenanceScope = "" } = {}){
  if (Array.isArray(value)) return value.map(v => sanitizeValueForStorage(v, { dropHeavyHistory }));
  if (!value || typeof value !== "object"){
    if (typeof value === "string" && (value.startsWith("data:image") || value.length > 200000)) return "";
    return value;
  }
  const out = {};
  for (const [k,v] of Object.entries(value)){
    const key = String(k || "");
    // Workbook parser markers are immutable reviewed-source evidence here,
    // not runtime caches. Keep only their bounded eligible forms, and only
    // directly inside importProvenance.sourceRecord. Firewall rules still apply.
    const sourceMarker = provenanceScope === "source" && (
      (key === "__sourceRowNumber" && (v === null || (Number.isSafeInteger(v) && v > 0 && v <= 1048576)))
      || (key === "__recoveryProblems" && Array.isArray(v) && v.length === 0)
    );
    if (/^(__|debug|cache|preview)/i.test(key) && !sourceMarker) continue;
    // Backup builders deliberately retain task/inventory archives. Do not discard that
    // filtered history a second time through the generic operational-log trim.
    const identityArchiveBackup = key === "deletedItems" && Array.isArray(v) && v.every(entry=>["task","inventory"].includes(entry?.type));
    if (dropHeavyHistory && !identityArchiveBackup && !isProtectedBusinessDataKey(key) && /(syncprocesslog|logs|deleteditems|reports|rollups|savelogs)/i.test(key)) continue;
    if (typeof v === "string" && (isLikelyEmbeddedFileContent(key, v) || v.length > 200000)){
      if (isSafeMetadataString(key, v)) out[key] = v;
      continue;
    }
    const nextScope = key === "importProvenance" ? "import" : (provenanceScope === "import" && key === "sourceRecord" ? "source" : "");
    out[k] = sanitizeValueForStorage(v, { dropHeavyHistory, provenanceScope:nextScope });
  }
  return out;
}

function estimateTopLevelFieldSizes(state){
  const src = state && typeof state === "object" ? state : {};
  return Object.keys(src).map((field)=>({ field, bytes: estimatePayloadBytes(src[field]) })).sort((a,b)=>b.bytes-a.bytes);
}

function summarizeLargestNested(fieldName, value){
  if (!Array.isArray(value)) return [];
  return value.map((item, index)=>{
    const keys = item && typeof item === "object" ? Object.keys(item).filter((k)=>LARGE_CONTENT_KEY_PATTERN.test(k) || (typeof item[k] === "string" && item[k].length > 5000)).slice(0,8) : [];
    return { index, id: item?.id || "", name: item?.name || item?.title || "", bytes: estimatePayloadBytes(item), suspiciousKeys: keys.join(",") };
  }).sort((a,b)=>b.bytes-a.bytes).slice(0,10);
}

function logStateSizeDiagnostics(state, label = "state"){
  const ranked = estimateTopLevelFieldSizes(state);
  console.info(`Field size diagnostics (${label})`);
  console.table(ranked);
  ranked.slice(0,3).forEach((entry)=>{
    const nested = summarizeLargestNested(entry.field, state?.[entry.field]);
    if (nested.length){
      console.info(`Nested size diagnostics for ${entry.field}`);
      console.table(nested);
    }
  });
  return ranked;
}

function compactStateForStorage(raw, { forBackup = false } = {}){
  const snap = raw && typeof raw === "object" ? { ...raw } : {};
  // Safe-to-trim fields: operational/debug/save logs that can grow unbounded.
  delete snap.syncProcessLog;
  delete snap.__lastSnapshot;
  delete snap.__lastSnapshotForFlow;
  delete snap.__lastDataFlowFingerprint;
  snap.tasksInterval = sanitizeValueForStorage(snap.tasksInterval);
  snap.tasksAsReq = sanitizeValueForStorage(snap.tasksAsReq);
  snap.inventory = sanitizeValueForStorage(snap.inventory);
  snap.orderRequests = sanitizeValueForStorage(snap.orderRequests);
  snap.cuttingJobs = sanitizeValueForStorage(snap.cuttingJobs);
  snap.completedCuttingJobs = sanitizeValueForStorage(snap.completedCuttingJobs);
  snap.totalHistory = Array.isArray(snap.totalHistory) ? snap.totalHistory.slice() : [];
  snap.dailyCutHours = Array.isArray(snap.dailyCutHours) ? snap.dailyCutHours.slice(-365) : [];
  if (forBackup){
    snap.deletedItems = (snap.deletedItems || []).filter(entry=>["task","inventory"].includes(entry?.type));
    delete snap.opportunityRollups;
  }
  return sanitizeValueForStorage(snap, { dropHeavyHistory: forBackup });
}

function buildEmergencyBackup(snapshot){
  const src = snapshot && typeof snapshot === "object" ? snapshot : {};
  return {
    schema: src.schema || APP_SCHEMA,
    waterQualityChecks: Array.isArray(src.waterQualityChecks) ? src.waterQualityChecks : [],
    totalHistory: Array.isArray(src.totalHistory) ? src.totalHistory : [],
    tasksInterval: Array.isArray(src.tasksInterval) ? src.tasksInterval : [],
    tasksAsReq: Array.isArray(src.tasksAsReq) ? src.tasksAsReq : [],
    deletedItems: (src.deletedItems || []).filter(entry=>["task","inventory"].includes(entry?.type)),
    maintenanceTasksV2: Array.isArray(src.maintenanceTasksV2) ? src.maintenanceTasksV2 : [],
    maintenanceCalendarInstancesV2: Array.isArray(src.maintenanceCalendarInstancesV2) ? src.maintenanceCalendarInstancesV2 : [],
    maintenanceOccurrencesV2: Array.isArray(src.maintenanceOccurrencesV2) ? src.maintenanceOccurrencesV2 : [],
    inventory: Array.isArray(src.inventory) ? src.inventory : [],
    inventoryFolders: Array.isArray(src.inventoryFolders) ? src.inventoryFolders : [],
    inventoryMaterials: Array.isArray(src.inventoryMaterials) ? src.inventoryMaterials : [],
    inventoryTransactions: Array.isArray(src.inventoryTransactions) ? src.inventoryTransactions : [],
    cuttingJobDatabase: (src.cuttingJobDatabase && typeof src.cuttingJobDatabase === "object") ? src.cuttingJobDatabase : {},
    cuttingJobs: Array.isArray(src.cuttingJobs) ? src.cuttingJobs : [],
    completedCuttingJobs: Array.isArray(src.completedCuttingJobs) ? src.completedCuttingJobs : [],
    orderRequests: Array.isArray(src.orderRequests) ? src.orderRequests : [],
    receiptTrackerWeeks: Array.isArray(src.receiptTrackerWeeks) ? src.receiptTrackerWeeks : [],
    weeklyCostReports: Array.isArray(src.weeklyCostReports) ? src.weeklyCostReports : [],
    garnetCleanings: Array.isArray(src.garnetCleanings) ? src.garnetCleanings : [],
    dailyCutHours: Array.isArray(src.dailyCutHours) ? src.dailyCutHours : [],
    appConfig: src.appConfig || normalizeAppConfig(window.appConfig),
    settingsFolders: Array.isArray(src.settingsFolders) ? src.settingsFolders : [],
    folders: Array.isArray(src.folders) ? src.folders : [],
    jobFolders: Array.isArray(src.jobFolders) ? src.jobFolders : [],
    dashboardLayout: (src.dashboardLayout && typeof src.dashboardLayout === "object") ? src.dashboardLayout : {},
    costLayout: (src.costLayout && typeof src.costLayout === "object") ? src.costLayout : {},
    jobLayout: (src.jobLayout && typeof src.jobLayout === "object") ? src.jobLayout : {},
    pumpEff: (src.pumpEff && typeof src.pumpEff === "object") ? src.pumpEff : {}
  };
}

function buildTinyCriticalBackup(snapshot, { quiet = false } = {}){
  const src = snapshot && typeof snapshot === "object" ? snapshot : {};
  const base = {
    waterQualityChecks: src.waterQualityChecks || [],
    schema: src.schema || APP_SCHEMA,
    tasksInterval: src.tasksInterval || [],
    tasksAsReq: src.tasksAsReq || [],
    deletedItems: (src.deletedItems || []).filter(entry=>["task","inventory"].includes(entry?.type)),
    maintenanceTasksV2: src.maintenanceTasksV2 || [],
    maintenanceOccurrencesV2: src.maintenanceOccurrencesV2 || [],
    maintenanceCalendarInstancesV2: src.maintenanceCalendarInstancesV2 || [],
    inventory: src.inventory || [],
    inventoryFolders: src.inventoryFolders || [],
    inventoryMaterials: src.inventoryMaterials || [],
    inventoryTransactions: src.inventoryTransactions || [],
    cuttingJobDatabase: src.cuttingJobDatabase || {},
    orderRequests: src.orderRequests || [],
    receiptTrackerWeeks: src.receiptTrackerWeeks || [],
    weeklyCostReports: src.weeklyCostReports || [],
    settingsFolders: src.settingsFolders || [],
    folders: src.folders || [],
    jobFolders: src.jobFolders || [],
    dashboardLayout: src.dashboardLayout || {},
    costLayout: src.costLayout || {},
    jobLayout: src.jobLayout || {},
    toleranceLayout: src.toleranceLayout || {},
    appConfig: src.appConfig || normalizeAppConfig(window.appConfig)
  };
  for (const [k,v] of Object.entries(src)){
    if (/(tolerance|inspection|quality)/i.test(k) && !(k in base)) base[k] = v;
  }
  const tiny = sanitizeValueForStorage(base, { dropHeavyHistory: true });
  if (!quiet) console.info("Tiny backup included keys", Object.keys(tiny).sort());
  return tiny;
}

function collectMaintenanceHistoryMetrics(state){
  const src = state && typeof state === "object" ? state : {};
  const listA = Array.isArray(src.tasksInterval) ? src.tasksInterval : [];
  const listB = Array.isArray(src.tasksAsReq) ? src.tasksAsReq : [];
  const countBy = (list, key)=>list.reduce((acc,t)=>acc + (Array.isArray(t?.[key]) ? t[key].length : 0), 0);
  return {
    tasksInterval: listA.length,
    tasksAsReq: listB.length,
    completedDatesCount: countBy(listA, "completedDates") + countBy(listB, "completedDates"),
    manualHistoryCount: countBy(listA, "manualHistory") + countBy(listB, "manualHistory"),
    maintenanceOccurrencesV2Count: Array.isArray(src.maintenanceOccurrencesV2) ? src.maintenanceOccurrencesV2.length : 0,
    maintenanceCalendarInstancesV2Count: Array.isArray(src.maintenanceCalendarInstancesV2) ? src.maintenanceCalendarInstancesV2.length : 0
  };
}
function logMaintenanceHistoryDiagnostics(source, state){
  const m = collectMaintenanceHistoryMetrics(state);
  console.info("Maintenance history diagnostics", { source, ...m, missingHistory: (m.completedDatesCount + m.manualHistoryCount) === 0 && (m.tasksInterval + m.tasksAsReq) > 0 });
  return m;
}
function shouldPreferLocalBackup(cloudState, localState){
  const c = collectMaintenanceHistoryMetrics(cloudState);
  const l = collectMaintenanceHistoryMetrics(localState);
  if ((l.completedDatesCount + l.manualHistoryCount + l.maintenanceOccurrencesV2Count) + 20 < (c.completedDatesCount + c.manualHistoryCount + c.maintenanceOccurrencesV2Count)) return false;
  return true;
}
function collectCoreBusinessMetrics(state){
  const src = state && typeof state === "object" ? state : {};
  const maintenance = collectMaintenanceHistoryMetrics(src);
  const orderLineItemCount = (Array.isArray(src.orderRequests) ? src.orderRequests : []).reduce((n,r)=>n + (Array.isArray(r?.items) ? r.items.length : 0), 0);
  const toleranceKeys = Object.keys(src).filter((k)=>/(tolerance|inspection|quality)/i.test(k));
  return {
    ...maintenance,
    inventoryCount: Array.isArray(src.inventory) ? src.inventory.length : 0,
    inventoryFoldersCount: Array.isArray(src.inventoryFolders) ? src.inventoryFolders.length : 0,
    inventoryMaterialsCount: Array.isArray(src.inventoryMaterials) ? src.inventoryMaterials.length : 0,
    inventoryTransactionsCount: Array.isArray(src.inventoryTransactions) ? src.inventoryTransactions.length : 0,
    orderRequestsCount: Array.isArray(src.orderRequests) ? src.orderRequests.length : 0,
    orderLineItemCount,
    receiptTrackerWeeksCount: Array.isArray(src.receiptTrackerWeeks) ? src.receiptTrackerWeeks.length : 0,
    settingsFoldersCount: Array.isArray(src.settingsFolders) ? src.settingsFolders.length : 0,
    foldersCount: Array.isArray(src.folders) ? src.folders.length : 0,
    toleranceFieldCount: toleranceKeys.length,
    layoutPresent: Boolean(src.dashboardLayout && src.costLayout && src.jobLayout)
  };
}
function logCoreBusinessDiagnostics(source, state){
  const metrics = collectCoreBusinessMetrics(state);
  console.info("Core business data diagnostics", { source, ...metrics });
  return metrics;
}
function countObjectKeys(value){
  return value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).length : 0;
}

function countTaskNestedMapEntries(list, key){
  return (Array.isArray(list) ? list : []).reduce((acc, task)=>{
    const value = task?.[key];
    if (Array.isArray(value)) return acc + value.length;
    if (value && typeof value === "object") return acc + Object.keys(value).length;
    return acc;
  }, 0);
}

function countTaskNestedArrayEntries(list, key){
  return (Array.isArray(list) ? list : []).reduce((acc, task)=>acc + (Array.isArray(task?.[key]) ? task[key].length : 0), 0);
}

function countJobManualLogs(list){
  return (Array.isArray(list) ? list : []).reduce((acc, job)=>acc + (Array.isArray(job?.manualLogs) ? job.manualLogs.length : 0), 0);
}

function getValueAtPath(source, path){
  if (!source || typeof source !== "object") return undefined;
  return String(path || "").split(".").filter(Boolean).reduce((value, key)=>{
    if (value == null || typeof value !== "object") return undefined;
    return value[key];
  }, source);
}

function getDataSafetyShape(value){
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function countCollectionValue(value){
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") return Object.keys(value).length;
  if (value == null) return 0;
  return 1;
}

function countNestedProtectedValues(list, key){
  return (Array.isArray(list) ? list : []).reduce((acc, item)=>{
    const value = item?.[key];
    if (Array.isArray(value)) return acc + value.length;
    if (value && typeof value === "object") return acc + Object.keys(value).length;
    return acc;
  }, 0);
}

function stableStringifyForIntegrity(value){
  const seen = new WeakSet();
  const normalize = (input)=>{
    if (!input || typeof input !== "object") return input;
    if (seen.has(input)) return "[Circular]";
    seen.add(input);
    if (Array.isArray(input)) return input.map(normalize);
    return Object.keys(input).sort().reduce((out, key)=>{
      const val = input[key];
      if (typeof val !== "function" && typeof val !== "undefined") out[key] = normalize(val);
      return out;
    }, {});
  };
  try { return JSON.stringify(normalize(value)); }
  catch (_err){ return String(value); }
}

function hashIntegrityString(input){
  const text = String(input || "");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1){
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function fingerprintProtectedValue(value, entry){
  const shape = getDataSafetyShape(value);
  const count = entry?.expectedShape === "nestedCount"
    ? Number(value || 0)
    : countCollectionValue(value);
  const sample = stableStringifyForIntegrity(value);
  return `${shape}:${count}:${hashIntegrityString(sample)}`;
}

function countProtectedField(state, registryEntry){
  const entry = registryEntry || {};
  const src = state && typeof state === "object" ? state : {};
  if (entry.expectedShape === "nestedCount"){
    const parent = getValueAtPath(src, entry.parentPath);
    return countNestedProtectedValues(parent, entry.nestedKey);
  }
  return countCollectionValue(getValueAtPath(src, entry.path));
}

function validateProtectedFieldShape(value, entry){
  const expected = entry?.expectedShape || "unknown";
  if (expected === "nestedCount") return { ok:true, warning:null };
  if (expected === "array") return { ok:Array.isArray(value), warning:Array.isArray(value) ? null : "Expected array" };
  if (expected === "object") return { ok:Boolean(value && typeof value === "object" && !Array.isArray(value)), warning:(value && typeof value === "object" && !Array.isArray(value)) ? null : "Expected object" };
  if (expected === "arrayOrObject") return { ok:Array.isArray(value) || Boolean(value && typeof value === "object"), warning:(Array.isArray(value) || Boolean(value && typeof value === "object")) ? null : "Expected array or object" };
  return { ok:true, warning:null };
}

function getProtectedFieldRegistryCoverage(){
  const registered = new Set(PROTECTED_FIELD_REGISTRY.map(entry => entry.path));
  return {
    required: REQUIRED_PROTECTED_DATA_PATHS.slice(),
    registered: Array.from(registered),
    missing: REQUIRED_PROTECTED_DATA_PATHS.filter(path => !registered.has(path)),
    extra: Array.from(registered).filter(path => !REQUIRED_PROTECTED_DATA_PATHS.includes(path))
  };
}

function buildProtectedFieldIntegritySummary(state){
  const src = state && typeof state === "object" ? state : {};
  const fields = {};
  const warnings = [];
  const totalsByCategory = {};
  PROTECTED_FIELD_REGISTRY.forEach(entry => {
    const isNested = entry.expectedShape === "nestedCount";
    const rawValue = isNested ? countProtectedField(src, entry) : getValueAtPath(src, entry.path);
    const parentValue = isNested ? getValueAtPath(src, entry.parentPath) : undefined;
    const present = isNested
      ? Array.isArray(parentValue)
      : Object.prototype.hasOwnProperty.call(src, entry.path);
    const shape = isNested ? "nestedCount" : getDataSafetyShape(rawValue);
    const count = isNested ? Number(rawValue || 0) : countProtectedField(src, entry);
    const validation = validateProtectedFieldShape(rawValue, entry);
    const bytes = isNested ? 0 : estimatePayloadBytes(rawValue);
    const summary = {
      path: entry.path,
      label: entry.label,
      category: entry.category,
      expectedShape: entry.expectedShape,
      present,
      shape,
      count,
      bytes,
      allowEmptyOnNewWorkspace: entry.allowEmptyOnNewWorkspace === true,
      dangerousDrop: entry.dangerousDrop === true,
      fingerprint: fingerprintProtectedValue(rawValue, entry)
    };
    if (isNested){
      summary.parentPath = entry.parentPath;
      summary.nestedKey = entry.nestedKey;
      summary.parentPresent = Array.isArray(parentValue);
    }
    if (!present){
      summary.warning = isNested ? "Parent collection missing or not an array" : "Missing protected field";
      warnings.push({ path: entry.path, type: "missing", message: summary.warning });
    } else if (!validation.ok){
      summary.warning = validation.warning;
      warnings.push({ path: entry.path, type: "malformed", message: validation.warning, shape });
    }
    fields[entry.path] = summary;
    if (!totalsByCategory[entry.category]) totalsByCategory[entry.category] = { count:0, bytes:0, fields:0, warnings:0 };
    totalsByCategory[entry.category].count += Number(count || 0);
    totalsByCategory[entry.category].bytes += Number(bytes || 0);
    totalsByCategory[entry.category].fields += 1;
    if (summary.warning) totalsByCategory[entry.category].warnings += 1;
  });
  return {
    generatedAtISO: new Date().toISOString(),
    schema: src.schema ?? null,
    syncMeta: src.syncMeta && typeof src.syncMeta === "object" ? { ...src.syncMeta } : null,
    fields,
    warnings,
    totalsByCategory,
    coverage: getProtectedFieldRegistryCoverage(),
    totalBytes: estimatePayloadBytes(src),
    totalProtectedCount: Object.values(fields).reduce((sum, field)=>sum + Number(field.count || 0), 0),
    summaryFingerprint: hashIntegrityString(stableStringifyForIntegrity(Object.fromEntries(Object.entries(fields).map(([path, field]) => [path, {
      present: field.present,
      shape: field.shape,
      count: field.count,
      fingerprint: field.fingerprint
    }]))))
  };
}

function buildDataIntegritySummary(state){
  return buildProtectedFieldIntegritySummary(state);
}

function compareIntegritySummaries(baseSummary, nextSummary){
  const baseFields = baseSummary?.fields || {};
  const nextFields = nextSummary?.fields || {};
  const paths = Array.from(new Set([...Object.keys(baseFields), ...Object.keys(nextFields)])).sort();
  const changes = [];
  paths.forEach(path => {
    const before = baseFields[path] || {};
    const after = nextFields[path] || {};
    if (before.present && !after.present){
      changes.push({ path, type:"missing_after", before, after });
    } else if (before.shape && after.shape && before.shape !== after.shape){
      changes.push({ path, type:"shape_changed", beforeShape: before.shape, afterShape: after.shape, before, after });
    } else if (Number(before.count || 0) !== Number(after.count || 0)){
      changes.push({ path, type:"count_changed", beforeCount: Number(before.count || 0), afterCount: Number(after.count || 0), before, after });
    } else if (before.fingerprint && after.fingerprint && before.fingerprint !== after.fingerprint){
      changes.push({ path, type:"fingerprint_changed", count: Number(after.count || 0), before, after });
    }
  });
  return {
    generatedAtISO: new Date().toISOString(),
    baseFingerprint: baseSummary?.summaryFingerprint || "",
    nextFingerprint: nextSummary?.summaryFingerprint || "",
    changed: changes.length > 0,
    changes
  };
}

const DATA_SAFETY_PREFLIGHT_COUNT_DROP_RATIO = 0.5;
const DATA_SAFETY_PREFLIGHT_MIN_BASELINE_COUNT = 3;
const DATA_SAFETY_PREFLIGHT_TOTAL_DROP_RATIO = 0.5;
const DATA_SAFETY_PREFLIGHT_SIZE_DROP_RATIO = 0.5;

function hasAnyProtectedData(summary){
  const fields = summary?.fields || {};
  return Object.values(fields).some(field => field && field.present && Number(field.count || 0) > 0);
}

function hasAnyProtectedFieldPresence(summary){
  const fields = summary?.fields || {};
  return Object.values(fields).some(field => field && field.present);
}

function isDangerousShapeChange(before, after){
  const beforeShape = before?.shape || "";
  const afterShape = after?.shape || "";
  if (!beforeShape || !afterShape || beforeShape === afterShape) return false;
  if (beforeShape === "nestedCount" || afterShape === "nestedCount") return false;
  const protectedShapes = new Set(["array", "object"]);
  const dangerousTargets = new Set(["undefined", "null", "string", "number", "boolean"]);
  return protectedShapes.has(beforeShape) && dangerousTargets.has(afterShape);
}

function chooseProtectedSaveBaseline({ baselineState, latestRemoteState, localBackupState, allowFirstRun = false } = {}){
  const candidates = [
    { source: "latestRemoteState", state: latestRemoteState },
    { source: "loadedCloudState", state: baselineState },
    { source: "localBackupState", state: localBackupState }
  ];
  for (const candidate of candidates){
    if (candidate.state && typeof candidate.state === "object" && stateHasMeaningfulData(candidate.state)){
      return {
        ...candidate,
        summary: buildDataIntegritySummary(candidate.state),
        trusted: true
      };
    }
  }
  return {
    source: allowFirstRun ? "explicitFirstRunWorkspace" : "unknown",
    state: null,
    summary: null,
    trusted: Boolean(allowFirstRun)
  };
}

function detectDangerousIntegrityReduction(baseSummary, pendingSummary, options = {}){
  const reasons = [];
  const fieldChanges = [];
  const registryCoverage = pendingSummary?.coverage || getProtectedFieldRegistryCoverage();
  const baselineFields = baseSummary?.fields || {};
  const pendingFields = pendingSummary?.fields || {};
  const addReason = (reason)=>{ reasons.push(reason); return reason; };
  const addFieldChange = (change)=>{
    fieldChanges.push(change);
    if (change.reason) reasons.push(change.reason);
  };

  if (!pendingSummary || typeof pendingSummary !== "object"){
    addReason({ type:"pending_summary_unavailable", severity:"block", message:"Pending protected-data summary could not be built." });
  }
  if (Array.isArray(registryCoverage.missing) && registryCoverage.missing.length){
    addReason({ type:"registry_coverage_incomplete", severity:"block", paths: registryCoverage.missing.slice(), message:"Protected field registry coverage is incomplete." });
  }
  if (!baseSummary && !options.allowUnknownBaseline){
    addReason({ type:"baseline_unknown", severity:"block", message:"No trusted protected-data baseline is available for this save." });
  }

  PROTECTED_FIELD_REGISTRY.forEach(entry => {
    const before = baselineFields[entry.path];
    const after = pendingFields[entry.path];
    if (!before && !after) return;
    if (before?.present && !after?.present){
      addFieldChange({
        path: entry.path,
        label: entry.label,
        category: entry.category,
        type:"missing_after_present",
        baselineCount: Number(before.count || 0),
        pendingCount: 0,
        reason: { type:"protected_field_missing", severity:"block", path: entry.path, message:`${entry.label} is missing from the pending save.` }
      });
      return;
    }
    if (before?.present && after?.present && isDangerousShapeChange(before, after)){
      addFieldChange({
        path: entry.path,
        label: entry.label,
        category: entry.category,
        type:"dangerous_shape_change",
        baselineShape: before.shape,
        pendingShape: after.shape,
        baselineCount: Number(before.count || 0),
        pendingCount: Number(after.count || 0),
        reason: { type:"protected_field_shape_changed", severity:"block", path: entry.path, baselineShape: before.shape, pendingShape: after.shape, message:`${entry.label} changed from ${before.shape} to ${after.shape}.` }
      });
    }
    const beforeCount = Number(before?.count || 0);
    const afterCount = Number(after?.count || 0);
    if (beforeCount > 0 && afterCount === 0){
      addFieldChange({
        path: entry.path,
        label: entry.label,
        category: entry.category,
        type: entry.expectedShape === "nestedCount" ? "nested_history_zeroed" : "protected_count_zeroed",
        baselineCount: beforeCount,
        pendingCount: afterCount,
        reason: { type: entry.expectedShape === "nestedCount" ? "nested_history_zeroed" : "protected_count_zeroed", severity:"block", path: entry.path, baselineCount: beforeCount, pendingCount: afterCount, message:`${entry.label} would drop from ${beforeCount} to zero.` }
      });
    } else if (beforeCount >= DATA_SAFETY_PREFLIGHT_MIN_BASELINE_COUNT && afterCount <= Math.floor(beforeCount * DATA_SAFETY_PREFLIGHT_COUNT_DROP_RATIO)){
      addFieldChange({
        path: entry.path,
        label: entry.label,
        category: entry.category,
        type: entry.expectedShape === "nestedCount" ? "nested_history_large_drop" : "protected_count_large_drop",
        baselineCount: beforeCount,
        pendingCount: afterCount,
        dropRatio: beforeCount ? (beforeCount - afterCount) / beforeCount : 0,
        reason: { type: entry.expectedShape === "nestedCount" ? "nested_history_large_drop" : "protected_count_large_drop", severity:"block", path: entry.path, baselineCount: beforeCount, pendingCount: afterCount, thresholdRatio: DATA_SAFETY_PREFLIGHT_COUNT_DROP_RATIO, message:`${entry.label} would drop by 50% or more.` }
      });
    }
  });

  const baselineTotal = Number(baseSummary?.totalProtectedCount || 0);
  const pendingTotal = Number(pendingSummary?.totalProtectedCount || 0);
  if (baselineTotal >= DATA_SAFETY_PREFLIGHT_MIN_BASELINE_COUNT && pendingTotal <= Math.floor(baselineTotal * DATA_SAFETY_PREFLIGHT_TOTAL_DROP_RATIO)){
    addReason({ type:"total_protected_count_collapse", severity:"block", baselineTotal, pendingTotal, thresholdRatio: DATA_SAFETY_PREFLIGHT_TOTAL_DROP_RATIO, message:"Total protected record count would collapse by 50% or more." });
  }

  const baselineBytes = Number(baseSummary?.totalBytes || 0);
  const pendingBytes = Number(pendingSummary?.totalBytes || 0);
  if (baselineBytes > 0 && baselineTotal > 0 && pendingBytes > 0 && pendingBytes <= Math.floor(baselineBytes * DATA_SAFETY_PREFLIGHT_SIZE_DROP_RATIO)){
    addReason({ type:"payload_size_collapse", severity:"block", baselineBytes, pendingBytes, thresholdRatio: DATA_SAFETY_PREFLIGHT_SIZE_DROP_RATIO, message:"State payload size would collapse by 50% or more while protected baseline data exists." });
  }

  return {
    generatedAtISO: new Date().toISOString(),
    allowed: reasons.length === 0,
    blocked: reasons.length > 0,
    severity: reasons.length ? "block" : "info",
    reasons,
    fieldChanges,
    baselineFingerprint: baseSummary?.summaryFingerprint || "",
    pendingFingerprint: pendingSummary?.summaryFingerprint || "",
    baselineTotalProtectedCount: baselineTotal,
    pendingTotalProtectedCount: pendingTotal,
    baselineBytes,
    pendingBytes
  };
}

function validateProtectedSavePreflight({ baselineState, pendingState, latestRemoteState, localBackupState, windowState = null, coverageReport = null, reason = "cloud save", revisionConflict = null, allowFirstRun = false, skipRuntimeGates = false } = {}){
  const generatedAtISO = new Date().toISOString();
  let pendingSummary = null;
  let baseline = null;
  const reasons = [];
  try {
    pendingSummary = buildDataIntegritySummary(pendingState || {});
  } catch (err){
    return {
      generatedAtISO,
      allowed:false,
      blocked:true,
      severity:"block",
      reason,
      reasons:[{ type:"pending_summary_exception", severity:"block", message:String(err?.message || err) }],
      fieldChanges:[],
      baselineSource:"unknown",
      baselineFingerprint:"",
      pendingFingerprint:""
    };
  }

  baseline = chooseProtectedSaveBaseline({ baselineState, latestRemoteState, localBackupState, allowFirstRun });
  const pendingHasProtectedPresence = hasAnyProtectedFieldPresence(pendingSummary);
  const pendingHasProtectedData = hasAnyProtectedData(pendingSummary);
  const baselineHasProtectedData = hasAnyProtectedData(baseline.summary);

  if (typeof window !== "undefined" && !skipRuntimeGates){
    if (isRecoveryMode()) reasons.push({ type:"recovery_mode_active", severity:"block", message:"Recovery Mode is active; cloud saves must remain blocked." });
    if (window.__localBackupOnlyMode) reasons.push({ type:"local_backup_only_mode", severity:"block", message:"Local-backup-only state is active without a trusted cloud baseline." });
    if (!window.__cloudLoadAttemptComplete || !window.__initialAdoptComplete) reasons.push({ type:"cloud_load_or_adoption_incomplete", severity:"block", message:"Initial cloud load/adoption is incomplete." });
  }
  if (revisionConflict?.blocked){
    reasons.push({ type:"remote_revision_conflict", severity:"block", message:"Remote state is newer than this client.", details: revisionConflict });
  }
  if (!baseline.trusted && pendingHasProtectedPresence && !allowFirstRun){
    reasons.push({ type:"unknown_baseline_with_protected_fields", severity:"block", message:"Pending state contains protected fields but no trusted baseline is available." });
  }
  if (!baseline.trusted && pendingHasProtectedData && !allowFirstRun){
    reasons.push({ type:"unknown_baseline_with_protected_data", severity:"block", message:"Pending state contains protected data but no trusted baseline is available." });
  }

  const activeMissing = classifyMissingProtectedPathsForSave({
    pendingState: pendingState || {},
    baselineState,
    localBackupState,
    remoteState: latestRemoteState,
    windowState,
    coverageReport
  });
  const activeMissingReasons = (activeMissing.blocking || []).map(item => ({
    type: "active_protected_path_missing",
    severity: "block",
    path: item.path,
    message: item.reason,
    pending: item.pending,
    baseline: item.baseline,
    localBackup: item.localBackup,
    remote: item.remote,
    window: item.window,
    activeSources: item.activeSources || [],
    suggestedNextAction: item.suggestedNextAction
  }));
  const cloudCompactionReasons = (Array.isArray(coverageReport?.cloudExcludedProtectedPaths) ? coverageReport.cloudExcludedProtectedPaths : []).map(path => ({
    type: "protected_path_removed_by_cloud_compaction",
    severity: "block",
    path,
    message: `${path} is protected but would be removed by normal cloud compaction before save.`,
    pending: getSaveSchemaCoveragePathInfo(pendingState || {}, path),
    suggestedNextAction: "Stop save, export diagnostics, and update compaction rules so protected entered data is never removed."
  }));
  const activeMissingWarnings = (activeMissing.warnings || []).map(item => ({
    type: item.category || "protected_path_warning",
    severity: "warn",
    path: item.path,
    message: item.reason,
    pending: item.pending,
    baseline: item.baseline,
    localBackup: item.localBackup,
    remote: item.remote,
    window: item.window,
    suggestedNextAction: item.suggestedNextAction
  }));
  const reduction = detectDangerousIntegrityReduction(baseline.summary, pendingSummary, { allowUnknownBaseline: baseline.trusted });
  const allReasons = reasons.concat(activeMissingReasons).concat(cloudCompactionReasons).concat(reduction.reasons || []);
  return {
    generatedAtISO,
    allowed: allReasons.length === 0,
    blocked: allReasons.length > 0,
    severity: allReasons.length ? "block" : "info",
    reason,
    reasons: allReasons,
    warnings: activeMissingWarnings,
    fieldChanges: reduction.fieldChanges || [],
    activeMissingClassification: activeMissing,
    baselineSource: baseline.source,
    baselineFingerprint: baseline.summary?.summaryFingerprint || "",
    pendingFingerprint: pendingSummary?.summaryFingerprint || "",
    baselineSummary: baseline.summary,
    pendingSummary,
    baselineTotalProtectedCount: Number(baseline.summary?.totalProtectedCount || 0),
    pendingTotalProtectedCount: Number(pendingSummary?.totalProtectedCount || 0),
    baselineBytes: Number(baseline.summary?.totalBytes || 0),
    pendingBytes: Number(pendingSummary?.totalBytes || 0),
    baselineHasProtectedData,
    pendingHasProtectedData,
    registryCoverage: pendingSummary.coverage
  };
}

function rememberDangerousSaveBlock(preflight, context = {}){
  const block = {
    atISO: new Date().toISOString(),
    ...context,
    preflight,
    blockedFieldNames: Array.from(new Set(
      (preflight?.fieldChanges || []).map(change => change.path).filter(Boolean)
        .concat((preflight?.reasons || []).map(reason => reason.path).filter(Boolean))
    )),
    recommendedNextAction: "Stay in Recovery Mode if active, export diagnostics, and do not force-save until the protected-data counts are reviewed."
  };
  if (typeof window !== "undefined"){
    window.__lastDangerousSaveBlock = block;
  }
  console.error("Dangerous cloud save blocked by protected data preflight", block);
  try { if (typeof toast === "function") toast("Cloud save blocked: protected data loss detected. Export diagnostics before continuing."); } catch (_err){}
  try { renderRecoveryDiagnosticsPanel(); } catch (_err){}
  return block;
}

async function writeBlockedSaveLog(preflight, context = {}){
  if (!FB?.workspaceDoc) return;
  try {
    await FB.workspaceDoc.collection("app").doc("saveLogs").collection("entries").add({
      atISO: new Date().toISOString(),
      status: "blocked",
      reason: context.reason || preflight?.reason || "protected_save_preflight",
      reasons: (preflight?.reasons || []).slice(0, 25),
      fieldChanges: (preflight?.fieldChanges || []).slice(0, 50),
      baselineSource: preflight?.baselineSource || "",
      baselineFingerprint: preflight?.baselineFingerprint || "",
      pendingFingerprint: preflight?.pendingFingerprint || "",
      baselineTotalProtectedCount: Number(preflight?.baselineTotalProtectedCount || 0),
      pendingTotalProtectedCount: Number(preflight?.pendingTotalProtectedCount || 0),
      baselineBytes: Number(preflight?.baselineBytes || 0),
      pendingBytes: Number(preflight?.pendingBytes || 0),
      workspaceId: WORKSPACE_ID
    });
  } catch (err){
    console.warn("Failed to write blocked-save diagnostic log", err);
  }
}

function runDataSafetyPreflightSelfCheck(){
  const clone = (value)=>JSON.parse(JSON.stringify(value));
  const baseline = {
    schema: APP_SCHEMA,
    cuttingJobs: [{ id:"job1", manualLogs:[{ dateISO:"2026-01-01", completedHours:2 }] }],
    completedCuttingJobs: [{ id:"done1", manualLogs:[{ dateISO:"2026-01-02", completedHours:1 }] }],
    cuttingJobDatabase: [{ id:"db1" }],
    tasksInterval: [{ id:"t1", completedDates:["2026-01-01"], manualHistory:[{ dateISO:"2026-01-01" }], occurrenceNotes:{ a:"note" }, occurrenceHours:{ a:1 }, removedOccurrences:["2026-01-02"] }],
    tasksAsReq: [{ id:"a1", completedDates:["2026-01-03"], manualHistory:[{ dateISO:"2026-01-03" }], occurrenceNotes:{ b:"note" }, occurrenceHours:{ b:1 }, removedOccurrences:["2026-01-04"] }],
    settingsFolders: [{ id:"sf1" }],
    folders: [{ id:"f1" }],
    jobFolders: [{ id:"jf1" }],
    inventory: [{ id:"i1" }, { id:"i2" }, { id:"i3" }],
    inventoryFolders: [{ id:"if1" }],
    inventoryMaterials: [{ id:"m1" }],
    inventoryTransactions: [{ id:"it1" }],
    receiptTrackerWeeks: [{ id:"rw1" }],
    orderRequests: [{ id:"or1", items:[{ id:"line1" }] }],
    weeklyCostReports: [{ id:"w1" }],
    dailyCutHours: [{ dateISO:"2026-01-01", hours:1 }],
    totalHistory: [{ dateISO:"2026-01-01", hours:10 }],
    pumpEff: { entries:[{ id:"p1" }], notes:[{ id:"n1" }] },
    garnetCleanings: [{ id:"g1" }],
    appConfig: { theme:"default" },
    dashboardLayout: { cards:["a"] },
    costLayout: { cards:["b"] },
    jobLayout: { cards:["c"] },
    maintenanceTasksV2: [{ id:"mt1" }],
    maintenanceCalendarInstancesV2: [{ id:"mi1" }],
    maintenanceOccurrencesV2: [{ id:"mo1" }],
    oneDriveJobConfig: { enabled:true }
  };
  const run = (name, mutate, expectedBlocked)=>{
    const pending = clone(baseline);
    if (typeof mutate === "function") mutate(pending);
    const result = validateProtectedSavePreflight({
      baselineState: baseline,
      pendingState: pending,
      latestRemoteState: baseline,
      reason: `self-check:${name}`,
      allowFirstRun: false,
      skipRuntimeGates: true
    });
    return { name, expectedBlocked, blocked: result.blocked, passed: result.blocked === expectedBlocked, reasons: result.reasons.map(r => r.type), fieldChanges: result.fieldChanges.map(c => c.path) };
  };
  const results = [
    run("same-state-allows", null, false),
    run("completedCuttingJobs-zero-blocks", pending => { pending.completedCuttingJobs = []; }, true),
    run("task-completedDates-zero-blocks", pending => { pending.tasksInterval[0].completedDates = []; }, true),
    run("cutting-manualLogs-zero-blocks", pending => { pending.cuttingJobs[0].manualLogs = []; }, true),
    run("inventory-zero-blocks", pending => { pending.inventory = []; }, true),
    run("missing-protected-field-blocks", pending => { delete pending.orderRequests; }, true),
    run("shape-change-blocks", pending => { pending.inventory = "not an array"; }, true)
  ];
  const coverage = getProtectedFieldRegistryCoverage();
  results.push({ name:"registry-coverage-complete", expectedBlocked:false, blocked:coverage.missing.length > 0, passed:coverage.missing.length === 0, missing:coverage.missing });
  const baselineSummary = buildDataIntegritySummary(baseline);
  const pendingSummary = buildDataIntegritySummary(baseline);
  pendingSummary.coverage = { ...pendingSummary.coverage, missing:["selfCheck.missingRegistryPath"] };
  const missingCoverage = detectDangerousIntegrityReduction(baselineSummary, pendingSummary);
  results.push({ name:"registry-missing-coverage-blocks", expectedBlocked:true, blocked:missingCoverage.blocked, passed:missingCoverage.blocked === true, reasons:missingCoverage.reasons.map(r => r.type) });
  const summary = {
    generatedAtISO: new Date().toISOString(),
    passed: results.every(result => result.passed),
    results
  };
  console.info("Data safety preflight self-check", summary);
  return summary;
}

if (typeof window !== "undefined"){
  window.REQUIRED_PROTECTED_DATA_PATHS = REQUIRED_PROTECTED_DATA_PATHS;
  window.PROTECTED_FIELD_REGISTRY = PROTECTED_FIELD_REGISTRY;
  window.getProtectedFieldRegistryCoverage = getProtectedFieldRegistryCoverage;
  window.buildDataIntegritySummary = buildDataIntegritySummary;
  window.buildProtectedFieldIntegritySummary = buildProtectedFieldIntegritySummary;
  window.compareIntegritySummaries = compareIntegritySummaries;
  window.detectDangerousIntegrityReduction = detectDangerousIntegrityReduction;
  window.validateProtectedSavePreflight = validateProtectedSavePreflight;
  window.runDataSafetyPreflightSelfCheck = runDataSafetyPreflightSelfCheck;
  window.buildDataIntegritySummaryForCurrentState = function(){
    return buildDataIntegritySummary(getCurrentAppStateForDiagnostics());
  };
  window.exportDataIntegritySummary = function(){
    const summary = buildDataIntegritySummary(getCurrentAppStateForDiagnostics());
    if (typeof exportJsonDownload === "function"){
      exportJsonDownload(`omax-data-integrity-summary-${Date.now()}.json`, summary);
    }
    return summary;
  };
}

function buildProtectedFieldSummary(state){
  const src = state && typeof state === "object" ? state : {};
  const integrity = buildProtectedFieldIntegritySummary(src);
  const protectedFields = {};
  PROTECTED_STATE_FIELDS.forEach(field => {
    const value = src[field];
    const fieldIntegrity = integrity.fields[field] || {};
    protectedFields[field] = {
      present: Object.prototype.hasOwnProperty.call(src, field),
      type: Array.isArray(value) ? "array" : (value === null ? "null" : typeof value),
      length: Array.isArray(value) ? value.length : null,
      keyCount: value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).length : null,
      bytes: estimatePayloadBytes(value),
      count: Number(fieldIntegrity.count || 0),
      fingerprint: fieldIntegrity.fingerprint || ""
    };
  });
  const interval = Array.isArray(src.tasksInterval) ? src.tasksInterval : [];
  const asReq = Array.isArray(src.tasksAsReq) ? src.tasksAsReq : [];
  const allTasks = interval.concat(asReq);
  const cutting = Array.isArray(src.cuttingJobs) ? src.cuttingJobs : [];
  const completed = Array.isArray(src.completedCuttingJobs) ? src.completedCuttingJobs : [];
  const pump = src.pumpEff;
  return {
    firestorePath: FB?.docRef?.path || `workspaces/${WORKSPACE_ID}/app/state`,
    workspaceId: WORKSPACE_ID,
    clientId: (()=>{ try { return String(window.localStorage?.getItem(CLOUD_SYNC_CLIENT_KEY)||"unknown_client"); } catch (_) { return "unavailable_client"; } })(),
    syncMeta: {
      rev: Number(src.syncMeta?.rev || 0),
      updatedAtISO: src.syncMeta?.updatedAtISO || "",
      updatedBy: src.syncMeta?.updatedBy || ""
    },
    integrity,
    protectedFields,
    nestedHistoryCounts: {
      completedDates: countTaskNestedArrayEntries(allTasks, "completedDates"),
      manualHistory: countTaskNestedArrayEntries(allTasks, "manualHistory"),
      removedOccurrences: countTaskNestedArrayEntries(allTasks, "removedOccurrences") + countTaskNestedMapEntries(allTasks, "removedOccurrences"),
      occurrenceNotes: countTaskNestedMapEntries(allTasks, "occurrenceNotes"),
      occurrenceHours: countTaskNestedMapEntries(allTasks, "occurrenceHours")
    },
    cuttingJobCounts: {
      cuttingJobs: cutting.length,
      completedCuttingJobs: completed.length,
      manualLogs: countJobManualLogs(cutting) + countJobManualLogs(completed)
    },
    purchaseOrderCounts: {
      orderRequests: Array.isArray(src.orderRequests) ? src.orderRequests.length : 0,
      receiptTrackerWeeks: Array.isArray(src.receiptTrackerWeeks) ? src.receiptTrackerWeeks.length : 0
    },
    maintenanceV2Counts: {
      maintenanceTasksV2: Array.isArray(src.maintenanceTasksV2) ? src.maintenanceTasksV2.length : 0,
      maintenanceCalendarInstancesV2: Array.isArray(src.maintenanceCalendarInstancesV2) ? src.maintenanceCalendarInstancesV2.length : 0,
      maintenanceOccurrencesV2: Array.isArray(src.maintenanceOccurrencesV2) ? src.maintenanceOccurrencesV2.length : 0
    },
    pumpCounts: {
      isArray: Array.isArray(pump),
      length: Array.isArray(pump) ? pump.length : null,
      keyCount: pump && typeof pump === "object" && !Array.isArray(pump) ? Object.keys(pump).length : 0,
      entries: pump && typeof pump === "object" && Array.isArray(pump.entries) ? pump.entries.length : 0,
      notes: pump && typeof pump === "object" && Array.isArray(pump.notes) ? pump.notes.length : 0
    }
  };
}

const SAVE_SCHEMA_COVERAGE_FOCUS_PATHS = [
  "completedDates",
  "manualHistory",
  "cuttingJobDatabase",
  "inventoryTransactions",
  "weeklyCostReports",
  "deletedItems",
  "maintenanceOccurrencesV2",
  "maintenanceTasksV2",
  "maintenanceCalendarInstancesV2",
  "cuttingJobs",
  "completedCuttingJobs",
  "receiptTrackerWeeks",
  "inventory",
  "orderRequests",
  "dailyCutHours",
  "pumpEff",
  "appConfig",
  "dashboardLayout",
  "costLayout",
  "jobLayout"
];

function getSaveSchemaCoveragePathInfo(state, path){
  const parts = String(path || "").split(".").filter(Boolean);
  if (!parts.length) return { present:false, topLevelKey:"", nested:false, count:0, examples:[] };
  const topLevelKey = parts[0];
  if (parts.length === 1){
    const present = Boolean(state && typeof state === "object" && Object.prototype.hasOwnProperty.call(state, topLevelKey));
    const value = present ? state[topLevelKey] : undefined;
    return {
      present,
      topLevelKey,
      nested:false,
      count: countCollectionValue(value),
      shape: getDataSafetyShape(value),
      examples: present ? [topLevelKey] : []
    };
  }
  let nodes = [state];
  for (const part of parts){
    const next = [];
    nodes.forEach(node => {
      if (Array.isArray(node)){
        node.forEach(item => {
          if (item && typeof item === "object" && Object.prototype.hasOwnProperty.call(item, part)) next.push(item[part]);
        });
      } else if (node && typeof node === "object" && Object.prototype.hasOwnProperty.call(node, part)){
        next.push(node[part]);
      }
    });
    nodes = next;
    if (!nodes.length) break;
  }
  return {
    present: nodes.length > 0,
    topLevelKey,
    nested:true,
    count: nodes.reduce((sum, value)=>sum + countCollectionValue(value), 0),
    shape: nodes.length ? getDataSafetyShape(nodes[0]) : "undefined",
    examples: nodes.slice(0, 5).map(value => getDataSafetyShape(value))
  };
}

function buildSnapshotForSaveSchemaCoverage(){
  if (typeof snapshotState !== "function") return { snapshot:{}, error:"snapshotState is unavailable." };
  const previousStrippedHeavyFields = (typeof window !== "undefined") ? window.__lastStrippedHeavyFields : undefined;
  const previousSettingsFolders = (typeof window !== "undefined" && Array.isArray(window.settingsFolders)) ? cloneStructured(window.settingsFolders) : undefined;
  const previousFolders = (typeof window !== "undefined" && Array.isArray(window.folders)) ? cloneStructured(window.folders) : undefined;
  let storagePatched = false;
  let originalSetItem = null;
  let storagePatchTarget = null;
  try {
    if (typeof window !== "undefined" && window.localStorage && typeof window.localStorage.setItem === "function"){
      storagePatchTarget = (typeof Storage !== "undefined" && Storage.prototype && typeof Storage.prototype.setItem === "function")
        ? Storage.prototype
        : window.localStorage;
      originalSetItem = storagePatchTarget.setItem;
      storagePatchTarget.setItem = function(key, value){
        if (String(key || "") === JOB_FILE_CACHE_KEY) return undefined;
        return originalSetItem.call(this, key, value);
      };
      storagePatched = true;
    }
  } catch (_err){ storagePatched = false; }
  try {
    const snapshot = snapshotState();
    return { snapshot: cloneStructured(snapshot) || {}, error:null };
  } catch (err){
    return { snapshot:{}, error:String(err?.message || err) };
  } finally {
    if (storagePatched && originalSetItem){
      try { storagePatchTarget.setItem = originalSetItem; } catch (_err){}
    }
    if (typeof window !== "undefined"){
      window.__lastStrippedHeavyFields = previousStrippedHeavyFields;
      if (previousSettingsFolders) window.settingsFolders = previousSettingsFolders;
      if (previousFolders) window.folders = previousFolders;
    }
  }
}

function getSaveSchemaCoverageReport(options = {}){
  const hasProvidedSnapshot = Boolean(options && options.pendingSnapshot && typeof options.pendingSnapshot === "object");
  const snapshotResult = hasProvidedSnapshot
    ? { snapshot: cloneStructured(options.pendingSnapshot) || {}, error:null }
    : buildSnapshotForSaveSchemaCoverage();
  const pendingSnapshot = snapshotResult.snapshot || {};
  const compactedForCloud = compactStateForStorage(pendingSnapshot);
  const compactedForBackup = compactStateForStorage(pendingSnapshot, { forBackup:true });
  const tinyBackup = buildTinyCriticalBackup(pendingSnapshot, { quiet:true });
  const localBackup = loadLocalBackupReadOnly();
  const requiredProtectedPaths = Array.isArray(REQUIRED_PROTECTED_DATA_PATHS) ? REQUIRED_PROTECTED_DATA_PATHS.slice() : [];
  const registryProtectedPaths = Array.isArray(PROTECTED_FIELD_REGISTRY) ? PROTECTED_FIELD_REGISTRY.map(entry => entry.path).filter(Boolean) : [];
  const allProtectedPaths = Array.from(new Set(requiredProtectedPaths.concat(registryProtectedPaths))).sort();
  const snapshotKeys = Object.keys(pendingSnapshot).sort();
  const presentProtectedPaths = [];
  const missingProtectedPaths = [];
  const protectedPathDetails = {};

  allProtectedPaths.forEach(path => {
    const info = getSaveSchemaCoveragePathInfo(pendingSnapshot, path);
    protectedPathDetails[path] = info;
    if (info.present) presentProtectedPaths.push(path);
    else missingProtectedPaths.push(path);
  });

  const protectedWindowKeysMissingFromSnapshot = allProtectedPaths
    .filter(path => !path.includes("."))
    .filter(path => typeof window !== "undefined"
      && Object.prototype.hasOwnProperty.call(window, path)
      && !Object.prototype.hasOwnProperty.call(pendingSnapshot, path))
    .sort();

  const protectedPathsOnlyPresentInBackups = allProtectedPaths.filter(path => {
    if (getSaveSchemaCoveragePathInfo(pendingSnapshot, path).present) return false;
    const inTiny = getSaveSchemaCoveragePathInfo(tinyBackup, path).present;
    const inLocal = getSaveSchemaCoveragePathInfo(localBackup || {}, path).present;
    return inTiny || inLocal;
  }).sort();

  const cloudExcludedProtectedPaths = allProtectedPaths.filter(path => {
    const before = getSaveSchemaCoveragePathInfo(pendingSnapshot, path).present;
    const after = getSaveSchemaCoveragePathInfo(compactedForCloud, path).present;
    return before && !after;
  }).sort();

  const backupExcludedProtectedPaths = allProtectedPaths.filter(path => {
    const before = getSaveSchemaCoveragePathInfo(compactedForCloud, path).present;
    const after = getSaveSchemaCoveragePathInfo(compactedForBackup, path).present;
    return before && !after;
  }).sort();

  const sanitizerRiskPaths = [
    {
      path: "cuttingJobs.files.*",
      risk: "The CFR-02 firewall blocks embedded file/data-url/content fields before an authoritative write; it does not remove them.",
      source: "scanAuthoritativeCutFileContent"
    },
    {
      path: "completedCuttingJobs.files.*",
      risk: "The CFR-02 firewall blocks embedded file/data-url/content fields before an authoritative write; it does not remove them.",
      source: "scanAuthoritativeCutFileContent"
    },
    {
      path: "cuttingJobs / completedCuttingJobs",
      risk: "safeCleanupLoadedState sanitizes job objects on load, so protected job history fields must never be named like debug/cache/preview or embedded content.",
      source: "safeCleanupLoadedState + sanitizeValueForStorage"
    },
    {
      path: "tasksInterval.completedDates / tasksAsReq.completedDates",
      risk: "Protected maintenance completion history; currently recognized as protected business data by sanitizer key matching and registry coverage.",
      source: "PROTECTED_FIELD_REGISTRY + isProtectedBusinessDataKey"
    },
    {
      path: "tasksInterval.manualHistory / tasksAsReq.manualHistory",
      risk: "Protected maintenance manual history; currently recognized as protected business data by sanitizer key matching and registry coverage.",
      source: "PROTECTED_FIELD_REGISTRY + isProtectedBusinessDataKey"
    }
  ];

  const normalizationRiskPaths = [
    { path:"inventory", risk:"adoptState maps entries through normalizeInventoryItem; current normalizer spreads raw item first, but future changes could drop unknown inventory fields." },
    { path:"orderRequests", risk:"adoptState maps entries through normalizeOrderRequests; normalizeOrderRequest/normalizeOrderItem reconstruct objects and can drop unknown purchase/history/linkage fields." },
    { path:"inventoryMaterials", risk:"snapshotState/adoptState pass through normalizeInventoryMaterials; field preservation depends on that helper." },
    { path:"dailyCutHours", risk:"adoptState normalizes dailyCutHours and compactStateForStorage keeps only the last 365 entries." },
    { path:"appConfig", risk:"snapshotState/adoptState normalize appConfig; unknown settings preservation depends on normalizeAppConfig." }
  ];

  const staleWholeStateOverwriteRiskNotes = [
    "Dashboard/cost/job layout changes call saveCloudDebounced(), which snapshots the whole app state rather than writing only layout keys.",
    "saveCloudInternal checks remote revision before set(..., { merge:true }), but the read-then-write sequence is not a Firestore transaction/compare-and-swap.",
    "Only totalHistory, dailyCutHours, and pumpEff have explicit remote merge protection before save; maintenanceOccurrencesV2, cutting jobs, task history, and purchase history rely on preflight blocking rather than append-only merging.",
    "loadFromCloud seeds defaults only when neither cloud nor local backup is meaningful, but a false non-meaningful read would be dangerous if not caught by recovery/preflight gates."
  ];

  const possibleDeprecatedProtectedPaths = missingProtectedPaths
    .filter(path => ["cuttingJobDatabase", "inventoryTransactions"].includes(path))
    .map(path => ({
      path,
      status: "unknown",
      note: "Protected registry includes this path, but the pending main save snapshot does not. Treat as sacred/unknown until DS-03 proves it obsolete or adds it to snapshotState."
    }));

  const focusedProtectedPathStatus = {};
  SAVE_SCHEMA_COVERAGE_FOCUS_PATHS.forEach(path => {
    const direct = getSaveSchemaCoveragePathInfo(pendingSnapshot, path);
    const nestedMatches = allProtectedPaths
      .filter(protectedPath => protectedPath === path || protectedPath.endsWith(`.${path}`))
      .map(protectedPath => ({
        protectedPath,
        ...getSaveSchemaCoveragePathInfo(pendingSnapshot, protectedPath)
      }));
    focusedProtectedPathStatus[path] = {
      direct,
      nestedMatches,
      protected: registryProtectedPaths.includes(path) || requiredProtectedPaths.includes(path) || nestedMatches.length > 0
    };
  });

  const warnings = [];
  if (snapshotResult.error) warnings.push({ type:"snapshot_error", message:snapshotResult.error });
  missingProtectedPaths.forEach(path => warnings.push({ type:"missing_protected_path", path, message:`Protected path ${path} is not present in the pending save snapshot.` }));
  protectedWindowKeysMissingFromSnapshot.forEach(path => warnings.push({ type:"window_key_missing_from_snapshot", path, message:`window.${path} exists but snapshotState() did not include it.` }));
  backupExcludedProtectedPaths.forEach(path => warnings.push({ type:"backup_excludes_protected_path", path, message:`Protected path ${path} is present in cloud compact state but excluded from local backup compaction.` }));
  cloudExcludedProtectedPaths.forEach(path => warnings.push({ type:"cloud_compaction_excludes_protected_path", path, message:`Protected path ${path} is present before compaction but missing after normal cloud compaction.` }));

  return {
    generatedAtISO: new Date().toISOString(),
    readOnly: true,
    snapshotKeys,
    requiredProtectedPaths,
    registryProtectedPaths,
    presentProtectedPaths: presentProtectedPaths.sort(),
    missingProtectedPaths: missingProtectedPaths.sort(),
    protectedPathDetails,
    protectedWindowKeysMissingFromSnapshot,
    protectedPathsOnlyPresentInBackups,
    cloudExcludedProtectedPaths,
    backupExcludedProtectedPaths,
    sanitizerRiskPaths,
    normalizationRiskPaths,
    staleWholeStateOverwriteRiskNotes,
    possibleDeprecatedProtectedPaths,
    focusedProtectedPathStatus,
    warnings
  };
}

function debugSaveSchemaCoverage(){
  const report = getSaveSchemaCoverageReport();
  console.info("Save schema coverage diagnostic", report);
  if (Array.isArray(report.warnings) && report.warnings.length) console.warn("Save schema coverage warnings", report.warnings);
  return report;
}

function debugProtectedSavePreflightClassification(){
  const snapshotResult = buildSnapshotForSaveSchemaCoverage();
  const pendingState = snapshotResult.snapshot || {};
  const localBackupState = loadLocalBackupReadOnly();
  const classification = classifyMissingProtectedPathsForSave({
    pendingState,
    baselineState: (typeof window !== "undefined" ? window.__lastLoadedCloudState : null) || null,
    localBackupState,
    remoteState: null,
    windowState: buildWindowProtectedStateForCoverage(),
    coverageReport: getSaveSchemaCoverageReport({ pendingSnapshot: pendingState })
  });
  console.info("Protected save preflight classification diagnostic", classification);
  return classification;
}

function summarizeV2DeltaRecord(entry){
  if (!entry || typeof entry !== "object") return null;
  return {
    id: entry.id || null,
    taskId: entry.taskId || null,
    legacyTaskId: entry.legacyTaskId || null,
    instanceId: entry.instanceId || null,
    rootOccurrenceId: entry.rootOccurrenceId || null,
    eventType: entry.eventType || null,
    effectiveDateISO: entry.effectiveDateISO || null,
    startDateISO: entry.startDateISO || null,
    recordedAtISO: entry.recordedAtISO || null,
    name: entry.name || null
  };
}

function duplicateV2IdSummary(list){
  const counts = new Map();
  (Array.isArray(list) ? list : []).forEach(entry => {
    const id = entry && entry.id != null ? String(entry.id) : "";
    if (!id) return;
    counts.set(id, (counts.get(id) || 0) + 1);
  });
  return Array.from(counts.entries())
    .filter(([, count]) => count > 1)
    .map(([id, count]) => ({ id, count }))
    .sort((a, b)=> String(a.id).localeCompare(String(b.id)));
}

function buildV2CurrentCloudDeltaForList(currentList, cloudList){
  const current = Array.isArray(currentList) ? currentList : [];
  const cloud = Array.isArray(cloudList) ? cloudList : [];
  const currentIds = new Set(current.map(entry => entry && entry.id != null ? String(entry.id) : "").filter(Boolean));
  const cloudIds = new Set(cloud.map(entry => entry && entry.id != null ? String(entry.id) : "").filter(Boolean));
  const onlyCurrent = current.filter(entry => entry && entry.id != null && !cloudIds.has(String(entry.id)));
  const onlyCloud = cloud.filter(entry => entry && entry.id != null && !currentIds.has(String(entry.id)));
  return {
    currentCount: current.length,
    cloudCount: cloud.length,
    onlyCurrentCount: onlyCurrent.length,
    onlyCloudCount: onlyCloud.length,
    onlyCurrent: onlyCurrent.slice(0, 25).map(summarizeV2DeltaRecord).filter(Boolean),
    onlyCloud: onlyCloud.slice(0, 25).map(summarizeV2DeltaRecord).filter(Boolean),
    duplicateIdsCurrent: duplicateV2IdSummary(current),
    duplicateIdsCloud: duplicateV2IdSummary(cloud)
  };
}

function debugV2CurrentCloudDelta(){
  const cloud = (typeof window !== "undefined" && window.__lastLoadedCloudState && typeof window.__lastLoadedCloudState === "object") ? window.__lastLoadedCloudState : {};
  const report = {
    generatedAtISO: new Date().toISOString(),
    readOnly: true,
    instances: buildV2CurrentCloudDeltaForList(
      typeof window !== "undefined" ? window.maintenanceCalendarInstancesV2 : [],
      cloud.maintenanceCalendarInstancesV2
    ),
    occurrences: buildV2CurrentCloudDeltaForList(
      typeof window !== "undefined" ? window.maintenanceOccurrencesV2 : [],
      cloud.maintenanceOccurrencesV2
    )
  };
  console.info("Maintenance V2 current-vs-cloud delta diagnostic", report);
  return report;
}

if (typeof window !== "undefined"){
  if (window.DEBUG_MODE){
    window.getSaveSchemaCoverageReport = getSaveSchemaCoverageReport;
    window.debugSaveSchemaCoverage = debugSaveSchemaCoverage;
    window.debugProtectedSavePreflightClassification = debugProtectedSavePreflightClassification;
    window.debugV2CurrentCloudDelta = debugV2CurrentCloudDelta;
  } else {
    try { delete window.getSaveSchemaCoverageReport; } catch (_err){}
    try { delete window.debugSaveSchemaCoverage; } catch (_err){}
    try { delete window.debugProtectedSavePreflightClassification; } catch (_err){}
    try { delete window.debugV2CurrentCloudDelta; } catch (_err){}
  }
}

function buildWindowProtectedStateForCoverage(){
  if (typeof window === "undefined") return {};
  const state = {};
  const paths = Array.from(new Set((REQUIRED_PROTECTED_DATA_PATHS || []).concat((PROTECTED_FIELD_REGISTRY || []).map(entry => entry.path)))).sort();
  paths.forEach(path => {
    const topLevelKey = String(path || "").split(".").filter(Boolean)[0];
    if (!topLevelKey || Object.prototype.hasOwnProperty.call(state, topLevelKey)) return;
    if (Object.prototype.hasOwnProperty.call(window, topLevelKey)){
      state[topLevelKey] = cloneStructured(window[topLevelKey]);
    }
  });
  return state;
}

function classifyMissingProtectedPathsForSave({ pendingState, baselineState, localBackupState, remoteState, windowState, coverageReport } = {}){
  const report = coverageReport || getSaveSchemaCoverageReport({ pendingSnapshot: pendingState || {} });
  const pending = pendingState && typeof pendingState === "object" ? pendingState : {};
  const sources = [
    { name:"remote", state: remoteState },
    { name:"baseline", state: baselineState },
    { name:"localBackup", state: localBackupState },
    { name:"window", state: windowState }
  ];
  const categories = {
    blockingActiveMissing: [],
    warningAbsentButNoBaselineData: [],
    warningEmptyParentArray: [],
    backupOnlyProtectedData: [],
    possiblyDeprecatedButUnproven: [],
    backupExclusionRisk: []
  };
  const missingPaths = Array.isArray(report?.missingProtectedPaths) ? report.missingProtectedPaths.slice() : [];
  const add = (category, item)=>{
    if (!categories[category]) categories[category] = [];
    categories[category].push(item);
  };

  missingPaths.forEach(path => {
    const registryEntry = (PROTECTED_FIELD_REGISTRY || []).find(entry => entry.path === path) || {};
    const pendingInfo = getSaveSchemaCoveragePathInfo(pending, path);
    const sourceInfo = {};
    let activeSources = [];
    sources.forEach(source => {
      const info = getSaveSchemaCoveragePathInfo(source.state || {}, path);
      sourceInfo[source.name] = info;
      if (info.present && Number(info.count || 0) > 0) activeSources.push(source.name);
    });

    const item = {
      path,
      reason: "",
      pending: pendingInfo,
      baseline: sourceInfo.baseline,
      localBackup: sourceInfo.localBackup,
      remote: sourceInfo.remote,
      window: sourceInfo.window,
      shouldBlock: false,
      category: "",
      suggestedNextAction: "Export diagnostics, reload latest cloud data, and do not force-save until protected-path coverage is reviewed."
    };

    if (registryEntry.expectedShape === "nestedCount" && registryEntry.parentPath){
      const parentPending = getSaveSchemaCoveragePathInfo(pending, registryEntry.parentPath);
      item.parentPath = registryEntry.parentPath;
      item.parentPending = parentPending;
      if (Number(parentPending.count || 0) === 0 && activeSources.length === 0){
        item.category = "warningEmptyParentArray";
        item.reason = `${path} is absent because parent ${registryEntry.parentPath} is empty and no baseline source has nested history data.`;
        add("warningEmptyParentArray", item);
        return;
      }
    }

    if (activeSources.length){
      item.shouldBlock = true;
      item.category = "blockingActiveMissing";
      item.activeSources = activeSources;
      item.reason = `${path} has meaningful protected data in ${activeSources.join(", ")} but is missing from the pending save snapshot.`;
      add("blockingActiveMissing", item);
      if (activeSources.length === 1 && activeSources[0] === "localBackup"){
        add("backupOnlyProtectedData", { ...item, category:"backupOnlyProtectedData", reason:`${path} is only active in local backup and would not be preserved by the pending cloud save.` });
      }
      return;
    }

    if (path === "inventoryTransactions" || path === "cuttingJobDatabase"){
      item.category = "possiblyDeprecatedButUnproven";
      item.reason = `${path} is protected but absent from the pending snapshot and has no meaningful baseline data in available sources; treat as unknown/unproven, not deprecated.`;
      add("possiblyDeprecatedButUnproven", item);
      return;
    }

    item.category = "warningAbsentButNoBaselineData";
    item.reason = `${path} is absent from the pending snapshot, but no available baseline source has meaningful data for it.`;
    add("warningAbsentButNoBaselineData", item);
  });

  (Array.isArray(report?.backupExcludedProtectedPaths) ? report.backupExcludedProtectedPaths : []).forEach(path => {
    add("backupExclusionRisk", {
      path,
      reason: `${path} is protected and excluded from local backup coverage.`,
      pending: getSaveSchemaCoveragePathInfo(pending, path),
      shouldBlock: false,
      category: "backupExclusionRisk",
      suggestedNextAction: "Include this path in local backup or document a proven quota-safe alternative."
    });
  });

  return {
    generatedAtISO: new Date().toISOString(),
    categories,
    blocking: categories.blockingActiveMissing,
    warnings: []
      .concat(categories.warningAbsentButNoBaselineData)
      .concat(categories.warningEmptyParentArray)
      .concat(categories.backupOnlyProtectedData)
      .concat(categories.possiblyDeprecatedButUnproven)
      .concat(categories.backupExclusionRisk),
    blocked: categories.blockingActiveMissing.length > 0
  };
}

function compareProtectedFieldSummaries(remoteSummary, pendingSummary){
  const issues = [];
  const remote = remoteSummary || {};
  const pending = pendingSummary || {};
  const remoteFields = remote.protectedFields || {};
  const pendingFields = pending.protectedFields || {};
  PROTECTED_STATE_FIELDS.forEach(field => {
    const r = remoteFields[field] || {};
    const p = pendingFields[field] || {};
    if (r.present && !p.present){
      issues.push({ field, type: "missing_protected_field", remote: r, pending: p });
      return;
    }
    if (r.type === "array"){
      const rLen = Number(r.length || 0);
      const pLen = Number(p.length || 0);
      if (rLen > 0 && pLen === 0){
        issues.push({ field, type: "array_would_be_emptied", remoteLength: rLen, pendingLength: pLen });
      } else if (rLen >= 10 && pLen < Math.max(1, Math.floor(rLen * 0.5))){
        issues.push({ field, type: "large_array_reduction", remoteLength: rLen, pendingLength: pLen });
      } else if ((field === "completedCuttingJobs" || field === "receiptTrackerWeeks" || field === "maintenanceOccurrencesV2") && rLen > pLen){
        issues.push({ field, type: "sensitive_array_reduction", remoteLength: rLen, pendingLength: pLen });
      }
    }
  });
  const nestedKeys = ["completedDates", "manualHistory", "removedOccurrences", "occurrenceNotes", "occurrenceHours"];
  nestedKeys.forEach(key => {
    const r = Number(remote.nestedHistoryCounts?.[key] || 0);
    const p = Number(pending.nestedHistoryCounts?.[key] || 0);
    if (r > 0 && p === 0){
      issues.push({ field: key, type: "nested_history_would_be_emptied", remoteCount: r, pendingCount: p });
    } else if (r >= 10 && p < Math.max(1, Math.floor(r * 0.5))){
      issues.push({ field: key, type: "large_nested_history_reduction", remoteCount: r, pendingCount: p });
    }
  });
  const remoteManualLogs = Number(remote.cuttingJobCounts?.manualLogs || 0);
  const pendingManualLogs = Number(pending.cuttingJobCounts?.manualLogs || 0);
  if (remoteManualLogs > 0 && pendingManualLogs === 0){
    issues.push({ field: "manualLogs", type: "job_manual_logs_would_be_emptied", remoteCount: remoteManualLogs, pendingCount: pendingManualLogs });
  } else if (remoteManualLogs >= 10 && pendingManualLogs < Math.max(1, Math.floor(remoteManualLogs * 0.5))){
    issues.push({ field: "manualLogs", type: "large_job_manual_logs_reduction", remoteCount: remoteManualLogs, pendingCount: pendingManualLogs });
  }
  return issues;
}

function detectDangerousProtectedFieldReduction(remoteState, pendingState){
  const remoteSummary = buildProtectedFieldSummary(remoteState || {});
  const pendingSummary = buildProtectedFieldSummary(pendingState || {});
  const legacyIssues = compareProtectedFieldSummaries(remoteSummary, pendingSummary);
  const registryReduction = detectDangerousIntegrityReduction(remoteSummary.integrity, pendingSummary.integrity, { allowUnknownBaseline: true });
  const issues = legacyIssues.concat(registryReduction.reasons || []);
  if (remoteState?.pumpEff?.baselineHistory !== undefined || pendingState?.pumpEff?.baselineHistory !== undefined){
    const retention = validatePumpBaselineRetention(remoteState?.pumpEff, pendingState?.pumpEff);
    if (!retention.valid) issues.push({type:"pump_baseline_retention",message:retention.error});
  }
  return {
    blocked: issues.length > 0 || registryReduction.blocked,
    issues,
    legacyIssues,
    registryReduction,
    remoteSummary,
    pendingSummary
  };
}

function detectRemoteRevisionConflict(remoteState){
  const remoteRev = Number(remoteState?.syncMeta?.rev || 0);
  const loadedRev = Number((typeof window !== "undefined" ? window.__loadedCloudRevisionForSaveGuard : 0) || 0);
  const remoteUpdatedBy = String(remoteState?.syncMeta?.updatedBy || "");
  const clientId = typeof getCloudSyncClientId === "function" ? getCloudSyncClientId() : "";
  const sameClientRemoteRevision = !!(remoteUpdatedBy && clientId && remoteUpdatedBy === clientId);
  if (remoteRev !== loadedRev){
    return {
      blocked: true,
      remoteRev,
      loadedRev,
      remoteUpdatedAtISO: remoteState?.syncMeta?.updatedAtISO || "",
      remoteUpdatedBy,
      clientId,
      sameClientRemoteRevision
    };
  }
  return { blocked: false, remoteRev, loadedRev, remoteUpdatedBy, clientId, sameClientRemoteRevision };
}

function exportJsonDownload(filename, data){
  if (typeof document === "undefined") return false;
  const safeName = String(filename || "omax-export.json").replace(/[^a-z0-9._-]+/gi, "_");
  const blob = new Blob([JSON.stringify(data ?? null, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
  return true;
}

function loadLocalBackupReadOnly(){
  return readLocalStateBackup();
}

function getCurrentAppStateForDiagnostics(){
  if (isRecoveryMode()) return window.__lastLoadedCloudState || {};
  try { return snapshotState(); }
  catch (_err){ return window.__lastLoadedCloudState || {}; }
}

async function readCurrentCloudStateReadOnly(){
  if (!FB.ready || !FB.docRef) return null;
  // Every cloud inspection/import/repair must read the same authority that
  // startup and guarded writes use. After a cutover the legacy state is a
  // historical snapshot, NEVER a valid source for recovery or repair.
  if (!window.OMAXDevSafe?.active && FB.app?.options?.projectId === "wj-tracker-v2"){
    if (typeof window.OMAXAuthorityRouter?.fromBrowser !== "function")
      throw Error("Verified OMAX authority reader unavailable. Do not use legacy state.");
    const routed = await window.OMAXAuthorityRouter.fromBrowser();
    if (!routed?.verified || !["legacy","sharded"].includes(routed.mode))
      throw Error("Authoritative cloud read was not independently verified.");
    return routed.state;
  }
  // Preserve the existing disposable development/test read semantics.
  const snap = await FB.docRef.get({ source:"server" });
  return snap && snap.exists ? (typeof snap.data === "function" ? snap.data() : snap.data) : null;
}

async function buildDiagnosticSummary(){
  const cloudState = await readCurrentCloudStateReadOnly().catch(err => ({ __readError: String(err?.message || err) }));
  const localBackup = loadLocalBackupReadOnly();
  const appState = getCurrentAppStateForDiagnostics();
  const cloudIntegrity = buildDataIntegritySummary(cloudState || {});
  const localBackupIntegrity = buildDataIntegritySummary(localBackup || {});
  const currentIntegrity = buildDataIntegritySummary(appState || {});
  return {
    generatedAtISO: new Date().toISOString(),
    recoveryMode: isRecoveryMode(),
    missingAuthoritativeState:window.__missingAuthoritativeState || null,
    indeterminateSave:window.__lastIndeterminateSave || null,
    maintenanceCancellationEvidence:window.__lastMaintenanceCancellationEvidence || null,
    cloudSyncMeta:cloudState?.syncMeta || null,
    localBackupSyncMeta:localBackup?.syncMeta || null,
    browserStorage:inspectBrowserStorageReadOnly(),
    firestorePath: FB?.docRef?.path || `workspaces/${WORKSPACE_ID}/app/state`,
    workspaceId: WORKSPACE_ID,
    clientId: (()=>{ try { return String(window.localStorage?.getItem(CLOUD_SYNC_CLIENT_KEY)||"unknown_client"); } catch (_) { return "unavailable_client"; } })(),
    cloudLoadAttemptComplete: Boolean(window.__cloudLoadAttemptComplete),
    initialAdoptComplete: Boolean(window.__initialAdoptComplete),
    loadedCloudRevisionForSaveGuard: Number(window.__loadedCloudRevisionForSaveGuard || 0),
    lastDangerousSaveBlock: (typeof window !== "undefined" && window.__lastDangerousSaveBlock) ? window.__lastDangerousSaveBlock : null,
    registryCoverage: getProtectedFieldRegistryCoverage(),
    integrity: {
      cloud: cloudIntegrity,
      localBackup: localBackupIntegrity,
      currentAppState: currentIntegrity
    },
    cloud: buildProtectedFieldSummary(cloudState || {}),
    localBackup: buildProtectedFieldSummary(localBackup || {}),
    currentAppState: buildProtectedFieldSummary(appState || {})
  };
}


function escapeRecoveryHtml(value){
  return String(value ?? "").replace(/[&<>'"]/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "'":"&#39;", '"':"&quot;" }[ch]));
}

async function parseUploadedRecoveryJsonFiles(fileList){
  const files = Array.from(fileList || []);
  const sources = [];
  const warnings = [];
  for (const file of files){
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)){
        warnings.push(`${file.name}: JSON root is not an object; skipped.`);
        continue;
      }
      const label = /cloud/i.test(file.name) ? "current-cloud" : file.name.replace(/\.json$/i, "") || `source-${sources.length + 1}`;
      sources.push(summarizeRecoverySource({ label, filename: file.name, data: parsed, rawText: text }));
    } catch (err){
      warnings.push(`${file.name}: could not parse JSON (${err?.message || err}).`);
    }
  }
  if (warnings.length) console.warn("Recovery Compare upload warnings", warnings);
  return { sources, warnings };
}

function summarizeRecoverySource({ label, filename, data, rawText }){
  const summary = buildProtectedFieldSummary(data || {});
  return {
    id: `recovery-source-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    label: String(label || filename || "uploaded-source"),
    filename: String(filename || "uploaded.json"),
    byteSize: typeof rawText === "string" ? rawText.length : estimatePayloadBytes(data),
    summary,
    data
  };
}

function getFieldRecoveryScore(source, field){
  const f = source?.summary?.protectedFields?.[field] || {};
  const value = source?.data?.[field];
  const nested = source?.summary?.nestedHistoryCounts || {};
  const cutting = source?.summary?.cuttingJobCounts || {};
  let count = 0;
  if (Array.isArray(value)) count += value.length * 10;
  else if (value && typeof value === "object") count += Object.keys(value).length * 10;
  count += Math.min(100000, Number(f.bytes || 0));
  if (field === "tasksInterval" || field === "tasksAsReq") count += (Number(nested.completedDates || 0) + Number(nested.manualHistory || 0) + Number(nested.removedOccurrences || 0) + Number(nested.occurrenceNotes || 0) + Number(nested.occurrenceHours || 0)) * 50;
  if (field === "cuttingJobs" || field === "completedCuttingJobs") count += Number(cutting.manualLogs || 0) * 50;
  return { present: Boolean(f.present), count, length: Number(f.length || 0), keyCount: Number(f.keyCount || 0), bytes: Number(f.bytes || 0) };
}

function chooseBestRecoverySourceForField(field, sources, cloudSource){
  const candidates = (sources || []).filter(src => Object.prototype.hasOwnProperty.call(src.data || {}, field));
  if (!candidates.length) return { field, action: "skip", reason: "No uploaded source contains this field." };
  const base = cloudSource || sources.find(src => /cloud/i.test(`${src.label} ${src.filename}`)) || sources[0];
  const baseScore = getFieldRecoveryScore(base, field);
  const ranked = candidates.map(src => ({ source: src, score: getFieldRecoveryScore(src, field) })).sort((a,b)=>b.score.count-a.score.count);
  const best = ranked[0];
  if (!best || best.source === base || best.score.count <= baseScore.count) return { field, action: "skip", reason: "Cloud/current source appears at least as complete." };
  const meaningful = best.score.length > 0 || best.score.keyCount > 0 || best.score.bytes > 8;
  if (!meaningful) return { field, action: "skip", reason: "Best non-cloud source does not contain meaningful data." };
  const second = ranked.find(r => r.source !== best.source && r.source !== base && r.score.count > baseScore.count);
  if (second && second.score.count >= Math.floor(best.score.count * 0.85) && estimatePayloadBytes(second.source.data?.[field]) !== estimatePayloadBytes(best.source.data?.[field])){
    return { field, action: "manual_review", reason: `${best.source.label} and ${second.source.label} both contain meaningful data for ${field}; review before choosing.`, candidateLabels: [best.source.label, second.source.label] };
  }
  let reason = `${base.label} has score ${baseScore.count}; ${best.source.label} has score ${best.score.count}.`;
  if (!baseScore.present) reason = `${base.label} is missing ${field}; ${best.source.label} contains it.`;
  else if (baseScore.length === 0 && best.score.length > 0) reason = `${base.label} has an empty ${field} array; ${best.source.label} has ${best.score.length} item(s).`;
  return { field, action: "include", source: best.source, reason };
}

function buildRecoveryComparisonReport(sources){
  const safeSources = Array.isArray(sources) ? sources : [];
  const cloudSource = safeSources.find(src => /current-cloud|cloud/i.test(`${src.label} ${src.filename}`)) || safeSources[0] || null;
  const fieldRecommendations = PROTECTED_STATE_FIELDS.map(field => chooseBestRecoverySourceForField(field, safeSources, cloudSource));
  return {
    version: 1,
    createdAtISO: new Date().toISOString(),
    mode: "recovery_compare_no_write",
    baseCloudSourceLabel: cloudSource?.label || "",
    sources: safeSources.map(src => ({
      label: src.label,
      filename: src.filename,
      byteSize: src.byteSize,
      syncMeta: src.summary.syncMeta,
      protectedFields: src.summary.protectedFields,
      nestedHistoryCounts: src.summary.nestedHistoryCounts,
      cuttingJobCounts: src.summary.cuttingJobCounts,
      purchaseOrderCounts: src.summary.purchaseOrderCounts,
      maintenanceV2Counts: src.summary.maintenanceV2Counts,
      pumpCounts: src.summary.pumpCounts
    })),
    fieldRecommendations,
    warnings: safeSources.length < 2 ? ["Upload at least a cloud export and one backup for useful comparison."] : []
  };
}

function buildProposedRestorePatch(report, sources){
  const sourceByLabel = new Map((sources || []).map(src => [src.label, src]));
  const patch = {
    version: 1,
    createdAtISO: new Date().toISOString(),
    mode: "proposed_restore_patch_no_write",
    baseCloudSourceLabel: report?.baseCloudSourceLabel || "current-cloud",
    fields: {},
    manualReviewRequired: [],
    warnings: Array.isArray(report?.warnings) ? [...report.warnings] : []
  };
  (report?.fieldRecommendations || []).forEach(rec => {
    if (rec.action === "include" && rec.source?.label){
      const src = sourceByLabel.get(rec.source.label) || rec.source;
      patch.fields[rec.field] = { sourceLabel: src.label, reason: rec.reason, value: src.data?.[rec.field] };
    } else if (rec.action === "manual_review"){
      patch.manualReviewRequired.push({ field: rec.field, reason: rec.reason, candidateLabels: rec.candidateLabels || [] });
    }
  });
  patch.warnings.push("This patch is for manual review only. The app did not apply, upload, or save it.");
  return patch;
}

function renderRecoveryComparePanel(panel){
  if (!panel || !isRecoveryMode()) return;
  let box = panel.querySelector("[data-recovery-compare-panel]");
  if (!box){
    box = document.createElement("section");
    box.setAttribute("data-recovery-compare-panel", "1");
    box.style.cssText = "margin-top:14px;padding-top:12px;border-top:1px solid #f0caca;";
    box.innerHTML = `
      <h3 style="margin:0 0 8px;font-size:16px;">Recovery Compare / Restore Prep</h3>
      <p style="margin:0 0 10px;font-weight:700;color:#7f1d1d;">This tool only compares exported JSON files and builds a proposed patch. It does not restore, upload, or save data.</p>
      <input type="file" accept="application/json,.json" multiple data-recovery-compare-upload>
      <div data-recovery-compare-results style="margin-top:10px;"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
        <button type="button" data-recovery-download-comparison disabled>Download comparison summary JSON</button>
        <button type="button" data-recovery-download-patch disabled>Download proposed restore patch JSON</button>
      </div>`;
    panel.appendChild(box);
  }
  const results = box.querySelector("[data-recovery-compare-results]");
  const renderResults = () => {
    const sources = box.__recoverySources || [];
    const warnings = box.__recoveryWarnings || [];
    const report = sources.length ? buildRecoveryComparisonReport(sources) : null;
    const patch = report ? buildProposedRestorePatch(report, sources) : null;
    box.__recoveryReport = report;
    box.__recoveryPatch = patch;
    box.querySelector("[data-recovery-download-comparison]").disabled = !report;
    box.querySelector("[data-recovery-download-patch]").disabled = !patch;
    if (!sources.length){ results.innerHTML = `<p>No JSON files uploaded yet.</p>`; return; }
    const sourceRows = sources.map(src => `<tr><td>${escapeRecoveryHtml(src.label)}</td><td>${escapeRecoveryHtml(src.filename)}</td><td>${src.byteSize}</td><td>${escapeRecoveryHtml(src.summary.syncMeta.rev)}</td><td>${escapeRecoveryHtml(src.summary.syncMeta.updatedAtISO)}</td><td>${escapeRecoveryHtml(src.summary.syncMeta.updatedBy)}</td><td>${src.summary.cuttingJobCounts.cuttingJobs}/${src.summary.cuttingJobCounts.completedCuttingJobs}/${src.summary.cuttingJobCounts.manualLogs}</td><td>${src.summary.nestedHistoryCounts.completedDates}/${src.summary.nestedHistoryCounts.manualHistory}/${src.summary.nestedHistoryCounts.removedOccurrences}/${src.summary.nestedHistoryCounts.occurrenceNotes}/${src.summary.nestedHistoryCounts.occurrenceHours}</td></tr>`).join("");
    const fieldRows = PROTECTED_STATE_FIELDS.map(field => {
      const cells = sources.map(src => { const f = src.summary.protectedFields[field] || {}; return `<td>${f.present ? "yes" : "no"}<br>len:${f.length ?? "—"} keys:${f.keyCount ?? "—"}<br>${f.bytes || 0} bytes</td>`; }).join("");
      const rec = report.fieldRecommendations.find(r => r.field === field) || {};
      return `<tr><th>${escapeRecoveryHtml(field)}</th>${cells}<td>${escapeRecoveryHtml(rec.action || "skip")}</td><td>${escapeRecoveryHtml(rec.source?.label || rec.reason || "")}</td></tr>`;
    }).join("");
    const recommended = Object.keys(patch.fields).map(field => `<li><strong>${escapeRecoveryHtml(field)}</strong>: ${escapeRecoveryHtml(patch.fields[field].reason)}</li>`).join("") || "<li>None selected automatically.</li>";
    const manual = patch.manualReviewRequired.map(item => `<li><strong>${escapeRecoveryHtml(item.field)}</strong>: ${escapeRecoveryHtml(item.reason)}</li>`).join("") || "<li>None.</li>";
    const allWarnings = warnings.concat(report.warnings || [], patch.warnings || []);
    results.innerHTML = `
      <h4>Uploaded sources</h4><ul>${sources.map(src => `<li>${escapeRecoveryHtml(src.label)} (${escapeRecoveryHtml(src.filename)})</li>`).join("")}</ul>
      <h4>Source summary</h4><div style="overflow:auto;"><table border="1" cellpadding="4" cellspacing="0"><thead><tr><th>Label</th><th>Filename</th><th>Bytes</th><th>rev</th><th>updatedAtISO</th><th>updatedBy</th><th>cut/completed/logs</th><th>completed/manual/removed/notes/hours</th></tr></thead><tbody>${sourceRows}</tbody></table></div>
      <h4>Protected-field comparison</h4><div style="overflow:auto;"><table border="1" cellpadding="4" cellspacing="0"><thead><tr><th>Field</th>${sources.map(src => `<th>${escapeRecoveryHtml(src.label)}</th>`).join("")}<th>Recommendation</th><th>Reason/source</th></tr></thead><tbody>${fieldRows}</tbody></table></div>
      <h4>Recommended restore fields</h4><ul>${recommended}</ul>
      <h4>Manual review fields</h4><ul>${manual}</ul>
      <h4>Warnings</h4><ul>${allWarnings.map(w => `<li>${escapeRecoveryHtml(w)}</li>`).join("") || "<li>None.</li>"}</ul>`;
  };
  if (!box.__recoveryCompareWired){
    box.addEventListener("change", async event => {
      const input = event.target.closest("[data-recovery-compare-upload]");
      if (!input) return;
      const parsed = await parseUploadedRecoveryJsonFiles(input.files);
      box.__recoverySources = (box.__recoverySources || []).concat(parsed.sources);
      box.__recoveryWarnings = (box.__recoveryWarnings || []).concat(parsed.warnings || []);
      input.value = "";
      renderResults();
    });
    box.addEventListener("click", event => {
      if (event.target.closest("[data-recovery-download-comparison]")) exportJsonDownload(`omax-recovery-comparison-${Date.now()}.json`, box.__recoveryReport || buildRecoveryComparisonReport(box.__recoverySources || []));
      if (event.target.closest("[data-recovery-download-patch]")) exportJsonDownload(`omax-proposed-restore-patch-${Date.now()}.json`, box.__recoveryPatch || buildProposedRestorePatch(box.__recoveryReport, box.__recoverySources || []));
    });
    box.__recoveryCompareWired = true;
  }
  renderResults();
}

function downloadRecoveryComparison(){
  const panel = typeof document !== "undefined" ? document.querySelector("[data-recovery-compare-panel]") : null;
  return exportJsonDownload(`omax-recovery-comparison-${Date.now()}.json`, panel?.__recoveryReport || buildRecoveryComparisonReport(panel?.__recoverySources || []));
}

function downloadProposedRestorePatch(){
  const panel = typeof document !== "undefined" ? document.querySelector("[data-recovery-compare-panel]") : null;
  return exportJsonDownload(`omax-proposed-restore-patch-${Date.now()}.json`, panel?.__recoveryPatch || buildProposedRestorePatch(panel?.__recoveryReport, panel?.__recoverySources || []));
}

function showLocalBackupConflictWarning({ cloudRev = 0, backupRev = 0, backupOnly = false } = {}){
  const msg = backupOnly
    ? "Local backup loaded read-only because no meaningful cloud state was found. Export and review before restoring."
    : `Newer local backup detected (backup rev ${backupRev}, cloud rev ${cloudRev}). Cloud state was kept; export both before any restore.`;
  console.warn(msg);
  try { if (typeof toast === "function") toast(msg); } catch (_err){}
  if (typeof window !== "undefined") window.__lastLocalBackupConflict = { cloudRev, backupRev, backupOnly, message: msg, atISO: new Date().toISOString() };
  renderRecoveryDiagnosticsPanel();
}

function ensureRecoveryBanner(){
  if (typeof document === "undefined" || !isRecoveryMode()) return;
  if (document.getElementById("recoveryModeBanner")) return;
  const banner = document.createElement("div");
  banner.id = "recoveryModeBanner";
  banner.textContent = "Recovery Mode: read-only, cloud saves disabled.";
  banner.style.cssText = "position:sticky;top:0;z-index:10000;background:#7f1d1d;color:#fff;padding:10px 14px;font-weight:700;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.18);";
  document.body.prepend(banner);
}

function renderRecoveryDiagnosticsPanel(){
  if (typeof document === "undefined" || !isRecoveryMode()) return;
  ensureRecoveryBanner();
  let panel = document.getElementById("recoveryDiagnosticsPanel");
  if (!panel){
    panel = document.createElement("section");
    panel.id = "recoveryDiagnosticsPanel";
    panel.style.cssText = "margin:12px;padding:12px;border:2px solid #7f1d1d;border-radius:10px;background:#fff7f7;color:#111;font:14px system-ui,sans-serif;";
    panel.innerHTML = `
      <h2 style="margin:0 0 8px;font-size:18px;">Recovery diagnostics</h2>
      <p style="margin:0 0 10px;">Read-only tools. Exports download JSON locally and do not upload or restore data.</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
        <button type="button" data-recovery-export="cloud">Export current cloud state JSON</button>
        <button type="button" data-recovery-export="local">Export localStorage backup JSON</button>
        <button type="button" data-recovery-export="summary">Export field-count diagnostic summary JSON</button>
        <button type="button" data-recovery-copy="summary">Copy diagnostic summary</button>
      </div>
      <div data-recovery-integrity-summary style="margin:8px 0;padding:8px;border:1px solid #f0caca;border-radius:8px;background:#fff;"></div>
      <pre data-recovery-output style="white-space:pre-wrap;max-height:260px;overflow:auto;background:#fff;border:1px solid #f0caca;border-radius:8px;padding:8px;"></pre>`;
    const mount = document.getElementById("app") || document.querySelector("main") || document.body;
    if (mount === document.body) document.body.insertBefore(panel, document.body.children[1] || null);
    else mount.prepend(panel);
  }
  const output = panel.querySelector("[data-recovery-output]");
  const integritySummaryEl = panel.querySelector("[data-recovery-integrity-summary]");
  const renderIntegritySummary = (data)=>{
    if (!integritySummaryEl || !data || typeof data !== "object") return;
    const escapeDiagnosticHtml = (str)=>String(str ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
    const current = data.integrity?.currentAppState;
    const local = data.integrity?.localBackup;
    const cloud = data.integrity?.cloud;
    if (!current) return;
    const currentWarnings = Array.isArray(current.warnings) ? current.warnings.length : 0;
    const localBytes = Number(local?.totalBytes || 0);
    const cloudRev = Number(cloud?.syncMeta?.rev || 0);
    const lastBlock = data.lastDangerousSaveBlock || null;
    const blockedFields = Array.isArray(lastBlock?.blockedFieldNames) ? lastBlock.blockedFieldNames : [];
    const blockHtml = lastBlock ? `
      <div style="margin:8px 0 0;padding:8px;border:1px solid #b91c1c;border-radius:8px;background:#fff1f2;">
        <strong>Last dangerous-save block:</strong> ${escapeDiagnosticHtml(lastBlock.atISO || "")}<br>
        <span>Fields: ${escapeDiagnosticHtml(blockedFields.join(", ") || "none listed")}</span><br>
        <span>Baseline → pending protected count: ${Number(lastBlock.preflight?.baselineTotalProtectedCount || 0)} → ${Number(lastBlock.preflight?.pendingTotalProtectedCount || 0)}</span><br>
        <span>Recommended next action: export diagnostics and stay in Recovery Mode until counts are reviewed.</span>
      </div>` : "";
    const categoryRows = Object.entries(current.totalsByCategory || {})
      .map(([name, totals])=>`<tr><td>${escapeDiagnosticHtml(name)}</td><td>${Number(totals.count || 0)}</td><td>${Number(totals.fields || 0)}</td><td>${Number(totals.warnings || 0)}</td></tr>`)
      .join("");
    integritySummaryEl.innerHTML = `
      <h3 style="margin:0 0 6px;font-size:15px;">Protected data integrity summary (read-only)</h3>
      <p style="margin:0 0 6px;">Current state bytes: ${Number(current.totalBytes || 0)} · Local backup bytes: ${localBytes} · Cloud rev: ${cloudRev} · Warnings: ${currentWarnings} · Fingerprint: ${escapeDiagnosticHtml(current.summaryFingerprint || "")}</p>
      <table style="border-collapse:collapse;width:100%;font-size:12px;"><thead><tr><th style="text-align:left;border-bottom:1px solid #f0caca;">Category</th><th style="text-align:left;border-bottom:1px solid #f0caca;">Records</th><th style="text-align:left;border-bottom:1px solid #f0caca;">Fields</th><th style="text-align:left;border-bottom:1px solid #f0caca;">Warnings</th></tr></thead><tbody>${categoryRows}</tbody></table>
      ${blockHtml}`;
  };
  const writeOutput = (data)=>{
    renderIntegritySummary(data);
    if (output) output.textContent = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  };
  if (!panel.__recoveryWired){
    panel.addEventListener("click", async (event)=>{
      const exportBtn = event.target.closest("[data-recovery-export]");
      const copyBtn = event.target.closest("[data-recovery-copy]");
      if (!exportBtn && !copyBtn) return;
      event.preventDefault();
      try {
        if (exportBtn){
          const type = exportBtn.getAttribute("data-recovery-export");
          if (type === "cloud"){
            const cloudState = await readCurrentCloudStateReadOnly();
            if (!cloudState){ writeOutput("Cloud state unavailable or empty."); return; }
            exportJsonDownload(`omax-cloud-state-${Date.now()}.json`, cloudState);
            writeOutput({ exported: "cloud", path: FB?.docRef?.path || "", bytes: estimatePayloadBytes(cloudState) });
          } else if (type === "local"){
            const local = loadLocalBackupReadOnly();
            if (!local){ writeOutput("No localStorage backup found at omax_local_state_backup_v1."); return; }
            exportJsonDownload(`omax-local-backup-${Date.now()}.json`, local);
            writeOutput({ exported: "localBackup", key: LOCAL_STATE_BACKUP_KEY, bytes: estimatePayloadBytes(local) });
          } else if (type === "summary"){
            const summary = await buildDiagnosticSummary();
            exportJsonDownload(`omax-diagnostic-summary-${Date.now()}.json`, summary);
            writeOutput(summary);
          }
        } else if (copyBtn){
          const summary = await buildDiagnosticSummary();
          const text = JSON.stringify(summary, null, 2);
          if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") await navigator.clipboard.writeText(text);
          writeOutput(navigator.clipboard ? "Diagnostic summary copied to clipboard." : text);
        }
      } catch (err){
        console.warn("Recovery diagnostic action failed", err);
        writeOutput(`Diagnostic action failed: ${err?.message || err}`);
      }
    });
    panel.__recoveryWired = true;
  }
  renderRecoveryComparePanel(panel);
  buildDiagnosticSummary().then(writeOutput).catch(err => writeOutput(`Diagnostic summary unavailable: ${err?.message || err}`));
}

function safeCleanupLoadedState(raw){
  const src = raw && typeof raw === "object" ? { ...raw } : {};
  delete src.syncProcessLog; delete src.__lastSnapshot; delete src.__lastSnapshotForFlow; delete src.__lastDataFlowFingerprint;
  src.cuttingJobs = sanitizeValueForStorage(src.cuttingJobs);
  src.completedCuttingJobs = sanitizeValueForStorage(src.completedCuttingJobs);
  return src;
}

function persistLocalStateBackup(snapshot){
  if (typeof window === "undefined" || !window.localStorage || !snapshot) return;
  const trimmed = compactStateForStorage(snapshot, { forBackup:true });
  try {
    window.localStorage.setItem(LOCAL_STATE_BACKUP_KEY, JSON.stringify(trimmed));
    console.info("Local backup saved", { bytes: estimatePayloadBytes(trimmed) });
  } catch (err){
    console.warn("Local backup primary write failed", err, { bytes: estimatePayloadBytes(trimmed) });
    try {
      const emergency = buildEmergencyBackup(trimmed);
      window.localStorage.setItem(LOCAL_STATE_BACKUP_KEY, JSON.stringify(emergency));
      console.warn("Local backup saved in emergency mode", { bytes: estimatePayloadBytes(emergency) });
    } catch (retryErr){
      console.error("Failed to persist local backup even in emergency mode", retryErr);
      try {
        const tiny = buildTinyCriticalBackup(trimmed);
        window.localStorage.setItem(LOCAL_STATE_BACKUP_KEY, JSON.stringify(tiny));
        console.warn("Local backup saved in tiny mode", { bytes: estimatePayloadBytes(tiny) });
      } catch (tinyErr){
        console.error("Failed to persist tiny local backup", tinyErr);
      }
    }
  }
}

function readLocalStateBackup(){
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LOCAL_STATE_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err){
    console.warn("Failed to read local state backup", err);
    return null;
  }
}
function getCloudSyncClientId(){
  if (typeof window === "undefined") return "unknown_client";
  let storage;
  try {
    storage=window.localStorage;
    const existing=String(storage?.getItem(CLOUD_SYNC_CLIENT_KEY)||"").trim();
    if(existing)return existing;
  } catch (_err){ }
  if (isRecoveryMode()) return "unknown_client";
  const id = `client_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  try { storage?.setItem(CLOUD_SYNC_CLIENT_KEY, id); } catch (_err){ }
  return id;
}

function applyFirestoreSettings(db){
  if (!db || firebaseSettingsApplied) return;

  const isDevEnv = typeof process !== "undefined" && process?.env?.NODE_ENV === "development";
  const emulatorHost = "localhost:8080";

  // Respect existing settings (including emulator hosts) so we avoid override warnings.
  const currentSettings = typeof db._getSettings === "function"
    ? { ...db._getSettings() }
    : (typeof db._settings === "object" && db._settings ? { ...db._settings } : {});
  const settingsFrozen = Boolean(db._settingsFrozen);
  const hasHostSetting = typeof currentSettings.host === "string" && currentSettings.host.length > 0;
  const ignoreAlreadyEnabled = currentSettings.ignoreUndefinedProperties === true;

  if (settingsFrozen){
    console.warn("Firestore settings already frozen; skipping extra configuration to avoid host overrides.");
    firebaseSettingsApplied = true;
    return;
  }

  // Avoid touching host/SSL in non-development environments when a host is
  // already configured; calling `settings` again in that scenario triggers the
  // override warning we are trying to prevent.
  if (!isDevEnv && hasHostSetting && ignoreAlreadyEnabled){
    console.info("Existing Firestore host settings detected; skipping reconfiguration to prevent overrides.");
    firebaseSettingsApplied = true;
    return;
  }

  if (!isDevEnv){
    if (ignoreAlreadyEnabled){
      firebaseSettingsApplied = true;
      return;
    }
    try {
      // Firebase v8's public wrapper does not expose the private settings
      // getters above. Use its supported merge option so adding this flag
      // cannot reset a previously configured host/SSL or other transport.
      db.settings({ ...currentSettings, ignoreUndefinedProperties: true, merge:true });
      firebaseSettingsApplied = true;
    } catch (err) {
      console.warn("Failed to enable ignoreUndefinedProperties", err);
    }
    return;
  }

    const mergedSettings = { ...currentSettings };
    mergedSettings.ignoreUndefinedProperties = true;

    if (!hasHostSetting){
      mergedSettings.host = emulatorHost;
      mergedSettings.ssl = false;
      console.info("Firestore is connected to the Local Emulator.");
    } else {
      console.info("Firestore emulator already configured; leaving settings untouched to prevent override warnings.");
    }

    try {
      db.settings({ ...mergedSettings, merge:true });
      firebaseSettingsApplied = true;
    } catch (err) {
      console.warn("Failed to enable ignoreUndefinedProperties", err);
    }
}

async function initLocalDisposableWorkspace(){
  const local = window.OMAXDevSafe;
  FB.db = local.db;
  FB.storage = local.storage;
  const fixtureUid = window.Cfr05CloudCuttingFiles.EXPECTED_UID;
  FB.user = { uid:fixtureUid, email:"devsafe@example.invalid" };
  // These options are fixture values for exercising the existing CFR gates;
  // no Firebase app or SDK service is initialized.
  FB.app = { options:{ ...window.FIREBASE_CONFIG } };
  FB.workspaceDoc = FB.db.doc(`workspaces/${WORKSPACE_ID}`);
  FB.docRef = FB.db.doc(`workspaces/${WORKSPACE_ID}/app/state`);
  FB.workspaceRef = FB.docRef;
  await local.initialize(FB.docRef.path, buildCleanState());
  await local.seedMembership(`workspaces/${WORKSPACE_ID}/members/${fixtureUid}`, WORKSPACE_ID, fixtureUid);
  FB.ready = true;
  window.workspaceRef = FB.docRef;
  window.workspaceDocRef = FB.workspaceDoc;
  const banner=document.createElement("div");
  banner.id="devsafeBanner";
  banner.textContent="LOCAL DISPOSABLE FIXTURES — production Firebase is disconnected";
  banner.style.cssText="padding:10px;background:#175b35;color:white;text-align:center;font-weight:bold";
  document.body.prepend(banner);
  await loadFromCloud();
  startWorkspaceStateListener();
  route();
}

async function initFirebase(){
  if (window.OMAXDevSafe?.active) return initLocalDisposableWorkspace();
  if (!window.firebase || !firebase.initializeApp){ console.warn("Firebase SDK not loaded."); return; }
  if (!window.FIREBASE_CONFIG){ console.warn("Missing FIREBASE_CONFIG."); return; }
  if (FB.ready) return;
  if (firebaseInitStarted) return;
  firebaseInitStarted = true;

  // Initialize or reuse existing app to avoid duplicate-app errors
  const existingApp = firebase.apps && firebase.apps.length ? firebase.apps[0] : null;
  FB.app  = existingApp || firebase.initializeApp(window.FIREBASE_CONFIG);
  FB.auth = firebase.auth();
  FB.db   = firebase.firestore();
  FB.storageInitializationAttempted = true;
  try {
    FB.storage = typeof firebase.storage === "function"
      ? FB.app.storage(`gs://${CUT_FILE_STORAGE_BUCKET}`)
      : null;
    FB.storageInitializationError = FB.storage ? "" : "Firebase Storage SDK is unavailable.";
  } catch (err) {
    FB.storage = null;
    FB.storageInitializationError = String(err?.message || err || "Storage initialization failed.");
    console.warn("Firebase Storage service initialization failed; state loading will continue without Storage.", err);
  }
  applyFirestoreSettings(FB.db);

  // Persist login across refreshes
  try {
    await FB.auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
  } catch (e) {
    console.warn("Could not set auth persistence to LOCAL:", e);
  }

  // UI bits
  const statusEl = $("#authStatus");
  const btnIn    = $("#btnSignIn");
  const btnOut   = $("#btnSignOut");
  const modal    = $("#authModal");
  const form     = $("#authForm");
  const emailEl  = $("#authEmail");
  const passEl   = $("#authPass");
  const btnClose = $("#authClose");

  const showModal = ()=>{ if (modal) modal.style.display = "flex"; };
  const hideModal = ()=>{ if (modal) modal.style.display = "none"; };

  async function ensureEmailPassword(email, password){
    if (!email || !password) throw new Error("Email and password required.");
    const cred = await FB.auth.signInWithEmailAndPassword(email,password);
    return cred.user;
  }

  if (btnIn)  btnIn.onclick  = showModal;
  if (btnOut) btnOut.onclick = async ()=>{ await FB.auth.signOut(); };
  if (btnClose) btnClose.onclick = hideModal;

  let authSubmitting = false;
  if (form){
    form.onsubmit = async (e)=>{
      e.preventDefault();
      if (authSubmitting || FB.user || FB.auth?.currentUser) return;
      authSubmitting = true;
      const submitButton = form.querySelector('button[type="submit"]');
      const wasDisabled = submitButton?.disabled;
      if (submitButton) submitButton.disabled = true;
      form.setAttribute("aria-busy", "true");
      try{
        await ensureEmailPassword((emailEl.value||"").trim(), (passEl.value||""));
        hideModal();
      }catch(err){ alert(err.message || "Sign-in failed"); }
      finally {
        authSubmitting = false;
        if (submitButton) submitButton.disabled = wasDisabled;
        form.setAttribute("aria-busy", "false");
      }
    };
  }


  // Ctrl/Cmd+S only opens the normal Sign In window.
  const handleLoginShortcut = (event)=>{
    if (event.defaultPrevented || event.repeat || event.altKey || event.shiftKey) return;
    if (!(event.ctrlKey || event.metaKey) || String(event.key || "").toLowerCase() !== "s") return;
    if (FB.user || FB.auth?.currentUser || !modal || isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
    if (event.target?.closest?.('[contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
    event.preventDefault();
    if (authSubmitting) return;
    showModal();
    emailEl?.focus();
    emailEl?.select();
  };
  window.addEventListener("keydown", handleLoginShortcut);

  FB.auth.onAuthStateChanged(async (user)=>{
    FB.user = user || null;
    workspaceMetadataWritesBlocked = false;
    if (typeof workspaceStateUnsubscribe === "function"){
      try { workspaceStateUnsubscribe(); } catch (err) { console.warn("Failed to stop workspace sync listener", err); }
      workspaceStateUnsubscribe = null;
    }
    if (typeof authorityIndexUnsubscribe === "function"){
      try { authorityIndexUnsubscribe(); } catch (err) { console.warn("Failed to stop authority index watcher", err); }
      authorityIndexUnsubscribe = null;
    }
    authoritativeBackendMode = "unknown";
    window.__omaxActiveStateBackend = null;
    lastAppliedCloudRevision = 0;
    if (user){
      if (statusEl) statusEl.textContent = `Signed in as: ${user.email || user.uid}`;
      if (btnIn)  btnIn.style.display  = "none";
      if (btnOut) btnOut.style.display = "inline-block";

      // Store workspace state in workspaces/<id>/app/state
      FB.workspaceDoc = FB.db.collection("workspaces").doc(WORKSPACE_ID);
      FB.workspaceRef = FB.workspaceDoc.collection("app").doc("state");
      FB.docRef = FB.workspaceRef;
      if (typeof window !== "undefined") {
        window.workspaceDocRef = FB.workspaceDoc;
        window.workspaceRef = FB.workspaceRef;
      }
      FB.ready = true;
      try { setupDebugPanel(); } catch (e) {}
      await loadFromCloud();
      startWorkspaceStateListener();
      route();
    }else{
      FB.ready = false;
      FB.workspaceRef = null;
      FB.workspaceDoc = null;
      FB.docRef = null;
      if (typeof window !== "undefined") {
        window.workspaceRef = null;
        window.workspaceDocRef = null;
      }
      if (statusEl) statusEl.textContent = "Not signed in";
      if (btnIn)  btnIn.style.display  = "inline-block";
      if (btnOut) btnOut.style.display = "none";
      renderSignedOut();
    }
  });
}

function startWorkspaceStateListener(){
  if (!FB.ready || !FB.docRef || typeof FB.docRef.onSnapshot !== "function") return;
  // A failed authority load must stay stopped. Starting a legacy index watcher
  // here would repeatedly retry a missing/corrupt Storage manifest forever.
  if (!["legacy","sharded"].includes(authoritativeBackendMode)) return;
  if (typeof workspaceStateUnsubscribe === "function") return;
  const localClientId = getCloudSyncClientId();
  let deferredRouteTimer = null;
  const clearDeferredRouteTimer = ()=>{
    if (deferredRouteTimer != null){
      clearTimeout(deferredRouteTimer);
      deferredRouteTimer = null;
    }
  };
  const hasActiveBlockingOverlay = ()=>{
    if (typeof document === "undefined") return false;
    const activeEl = document.activeElement;
    // The financial period is a read-only view preference. Leaving its SELECT
    // focused must not indefinitely hide already-adopted historical snapshots.
    if (isEditableTarget(activeEl) && !activeEl.matches?.("[data-financial-period]")) return true;
    const body = document.body;
    if (body?.classList?.contains("modal-open")) return true;
    if (body?.classList?.contains("forecast-modal-open")) return true;
    if (body?.classList?.contains("cost-timeframe-modal-open")) return true;
    if (document.querySelector(".modal-backdrop.is-visible:not([hidden])")) return true;
    if (document.querySelector(".job-note-modal-backdrop:not([hidden])")) return true;
    if (document.querySelector(".job-naming-modal-backdrop:not([hidden])")) return true;
    if (document.querySelector(".job-flow-modal-backdrop:not([hidden])")) return true;
    if (document.querySelector('[data-job-actions-menu]:not([hidden])')) return true;
    if (document.querySelector('[data-history-actions-menu]:not([hidden])')) return true;
    if (document.querySelector('[data-job-file-menu]:not([hidden])')) return true;
    if (document.querySelector(".forecast-modal:not([hidden])")) return true;
    if (document.querySelector(".cost-timeframe-modal:not([hidden])")) return true;
    if (document.querySelector(".config-modal:not([hidden])")) return true;
    if (document.querySelector(".auth-modal-backdrop[style*='display: flex']")) return true;
    return false;
  };
  const refreshRouteSafely = ()=>{
    if (typeof route !== "function") return;
    if (hasActiveBlockingOverlay()){
      clearDeferredRouteTimer();
      deferredRouteTimer = setTimeout(()=>{ refreshRouteSafely(); }, 1200);
      return;
    }
    clearDeferredRouteTimer();
    const expectedHash = typeof location !== "undefined" ? String(location.hash || "#/") : "#/";
    const scrollY = (typeof window !== "undefined" && Number.isFinite(Number(window.scrollY))) ? Number(window.scrollY) : 0;
    try {
      route({ preserveScroll: true, expectedHash, scrollY });
    } catch (err) {
      console.warn("Route refresh after workspace sync failed", err);
    }
  };
  const shardedListener = authoritativeBackendMode === "sharded";
  const listenerRef = shardedListener
    ? FB.db.doc("workspaces/github-prod/app/stateIndexV1") : FB.docRef;
  let shardedRetryTimer = null;
  const listenerDb = FB.db, listenerDoc = FB.docRef, listenerActor = FB.user?.uid;
  const unsubscribe = listenerRef.onSnapshot(function onWorkspaceSnapshot(snap){
    if (shardedListener){
      // The active index is authoritative; never read a legacy state echo.
      if (!snap || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return;
      if (!snap.exists){
        window.__autosaveDisabled = true;
        window.__recoveryInspectMode = true;
        window.__recoveryReason = "Active Storage index is missing. Writes remain disabled.";
        renderRecoveryDiagnosticsPanel();
        return;
      }
      try{
        const index = window.OMAXShardedCommit.checkIndex(snap.data());
        clearTimeout(shardedRetryTimer);
        shardedRetryTimer = null;
        if (index.revision <= Number(window.__loadedCloudRevisionForSaveGuard || 0)) return;
        if (isRecoveryMode()) return;
        // The owning mutation must finish exact readback and adoption before a
        // realtime echo can load anything. Keep a newer notification pending:
        // it may belong to another client, not just our own successful commit.
        if (hasPendingLocalChanges || window.OMAXFirebaseOperations?.snapshot?.().pending > 0
          || window.inventoryDeletionApi?.isBusy() || window.maintenanceTaskDeletionApi?.isBusy()
          || window.maintenanceCalendarCancellationApi?.isBusy() || window.inventoryMaterialMutationApi?.isBusy()
          || window.isCuttingJobChronologySaving?.() || window.__categoryMutationPending
          || window.__pumpBaselineMutationPending || window.__pumpLogMutationPending || window.__waterQualityMutationPending){
          shardedRetryTimer = setTimeout(()=>{
            if (workspaceStateUnsubscribe === unsubscribe && FB.db === listenerDb
              && FB.docRef === listenerDoc && FB.user?.uid === listenerActor) onWorkspaceSnapshot(snap);
          }, 100);
          return;
        }
        window.__autosaveDisabled = true;
        loadFromCloud().then(refreshRouteSafely);
      }catch(error){
        window.__autosaveDisabled = true;
        window.__recoveryInspectMode = true;
        window.__recoveryReason = "Invalid Storage index: " + String(error?.message || error);
        renderRecoveryDiagnosticsPanel();
      }
      return;
    }
    // Cache and pending local echoes cannot establish authoritative corruption
    // or absence. Keep the adopted baseline until a confirmed server event.
    if (!snap || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) return;
    if (isRecoveryMode()) return;
    // The isolated material writer owns adoption until SERVER verification.
    if (window.inventoryDeletionApi?.isBusy() || window.maintenanceTaskDeletionApi?.isBusy() || window.maintenanceCalendarCancellationApi?.isBusy() || window.inventoryMaterialMutationApi?.isBusy() || window.__pumpBaselineMutationPending || window.__pumpLogMutationPending || window.__waterQualityMutationPending) return;
    if (!snap.exists){ enterMissingStateRecovery(); return; }
    const incoming = typeof snap.data === "function" ? snap.data() : snap.data;
    if (!stateHasMeaningfulData(incoming)) return;
    const meta = incoming && typeof incoming.syncMeta === "object" ? incoming.syncMeta : null;
    const incomingRev = Number(meta?.rev || 0);
    // An obsolete view is not evidence about the currently adopted document.
    // Reject it before integrity checks can suspend a newer valid session.
    if (Number.isSafeInteger(meta?.rev) && incomingRev > 0 && incomingRev <= lastAppliedCloudRevision) return;
    if(!checkAuthoritativeIdentityIntegrity(incoming).valid){
      window.__autosaveDisabled=true;window.__recoveryInspectMode=true;
      loadFromCloud().then(refreshRouteSafely);return;
    }
    if (!incomingRev) return;
    const incomingBy = String(meta?.updatedBy || "");
    if (hasPendingLocalChanges) return;
    // The chronology coordinator owns acknowledgement, exact server readback,
    // and adoption. Its realtime echo must not normalize live state mid-save.
    if (window.isCuttingJobChronologySaving?.()) return;
    const localEditAgeMs = Date.now() - (Number(lastLocalMutationAt) || 0);
    if (incomingBy !== localClientId && localEditAgeMs >= 0 && localEditAgeMs < 15000) return;
    // Realtime adoption must establish the same exact evidence and live
    // bindings as initial loading, without seeding or normalizing business data.
    adoptIdentityCheckedAuthoritativeState(incoming);
    refreshRouteSafely();
  }, (err)=>{
    console.warn("Workspace realtime sync listener error", err);
    if(shardedListener){
      window.__autosaveDisabled=true;
      window.__recoveryInspectMode=true;
      window.__recoveryReason="Storage index listener failed: "+String(err?.message||err);
      renderRecoveryDiagnosticsPanel();
    }
  });
  workspaceStateUnsubscribe = unsubscribe;

  // A legacy session already open when migration occurs must notice the new
  // authority index and stop all old-document writes before adopting anything.
  if (!shardedListener && !window.OMAXDevSafe?.active
      && window.OMAXAuthorityRouter && !authorityIndexUnsubscribe){
    const indexRef=FB.db.doc("workspaces/github-prod/app/stateIndexV1");
    authorityIndexUnsubscribe=indexRef.onSnapshot((snap)=>{
      if(!snap || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites || !snap.exists) return;
      window.__autosaveDisabled=true;
      window.__recoveryInspectMode=true;
      if(typeof workspaceStateUnsubscribe==="function"){
        try{workspaceStateUnsubscribe();}catch(_){}
        workspaceStateUnsubscribe=null;
      }
      if(typeof authorityIndexUnsubscribe==="function"){
        try{authorityIndexUnsubscribe();}catch(_){}
        authorityIndexUnsubscribe=null;
      }
      loadFromCloud().then(()=>{
        startWorkspaceStateListener();
        refreshRouteSafely();
      });
    },error=>{
      // An unreadable authority selector is never evidence that legacy state
      // is writable. Stop saves rather than silently continuing.
      window.__autosaveDisabled=true;
      window.__recoveryInspectMode=true;
      window.__recoveryReason="Authority index watcher failed: "+String(error?.message||error);
      renderRecoveryDiagnosticsPanel();
    });
  }
}


/* ===================== DATA / STATE ======================== */
const defaultIntervalTasks = [
  { id:"noz_filter_or", name:"Nozzle filter & inlet O-ring", interval:40,  sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", pn:"307525", price:283, completedDates: [] },
  { id:"pump_tube_noz_filter", name:"Pump tube & nozzle filter life", interval:80, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", pn:"307561-02", price:170, completedDates: [] },
  { id:"orifice_assembly", name:"Orifice assembly (jewel)", interval:500, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", pn:"305322-14", price:700, completedDates: [] },
  { id:"nozzle_body_life", name:"Nozzle body life", interval:500, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", pn:"303295", price:349, completedDates: [] },
  { id:"drain_hopper_reg_bowl", name:"Drain hopper regulator water bowl", interval:240, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"check_pinch_reg_conn",  name:"Check hopper pinch valve & air regulator connection", interval:240, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"inspect_relief_90psi",  name:"Inspect pressure relief valve (≤90 psi)", interval:240, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"buy_garnet_pallets_x4", name:"Buy Garnet Pallets x4", interval:160, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"ro_softener_daily_chk", name:"RO / Softener feed pressure & water quality — daily", interval:8, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"mixing_tube_rotation",  name:"Mixing tube rotation", interval:8, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"jewel_nozzle_clean",    name:"Jewell orifice & nozzle body cleaning (weekly)", interval:56, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"check_bonding_strap",   name:"Check hopper bonding strap (annually)", interval:2920, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"lube_z_axis",           name:"Lubricate Z-axis rail shafts & lead screw (annually)", interval:2920, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", completedDates: [] },
  { id:"filter_housing_or_2y",  name:"Filter housing O-ring (2 years / if leaking)", interval:5840, sinceBase:null, anchorTotal:null, manualLink:"", storeLink:"", pn:"208665", price:4.85, completedDates: [] }
];
const defaultAsReqTasks = [
  { id:"purge_hopper_pressure_pot", name:"Purge hopper pressure pot", condition:"As required", manualLink:"", storeLink:"" },
  { id:"replace_pot_sensors",       name:"Replace pressure pot sensors", condition:"When failed", manualLink:"", storeLink:"" },
  { id:"empty_hopper_abrasive",     name:"Empty hopper abrasive material", condition:"If debris/contamination", manualLink:"", storeLink:"" },

  { id:"replace_pinch_valve", name:"Replace hopper pinch valve", condition:"When damaged", manualLink:"", storeLink:"", pn:"204160", price:292 },
  { id:"replace_feed_hose",   name:"Replace abrasive feed hose", condition:"When damaged", manualLink:"", storeLink:"", pn:"302240", price:121 },
  { id:"ro_filter_housing",   name:"RO Filter Housing",          condition:"As needed",   manualLink:"", storeLink:"", pn:"208663", price:137 },
  { id:"ro_micron_filter",    name:"RO Micron filter",           condition:"Per water quality/pressure", manualLink:"", storeLink:"", pn:"209260-01", price:35.5 },
  { id:"ro_carbon_filter",    name:"RO Carbon filter",           condition:"Per chlorine breakthrough",  manualLink:"", storeLink:"", pn:"204365", price:25 },
  { id:"ro_calcite_filter",   name:"RO Calcite filter",          condition:"Per water quality / pH",     manualLink:"", storeLink:"", pn:"204876", price:72 },

  { id:"inspect_abrasive_tube", name:"Abrasive tubing inspection", condition:"Before each use", manualLink:"", storeLink:"" },
  { id:"clean_xy_strips",       name:"Clean X– & Y–axis magnetic encoder strips", condition:"If errors occur", manualLink:"", storeLink:"" },
  { id:"clean_lube_ballscrews", name:"Clean & lubricate ball screws", condition:"If debris occurs", manualLink:"", storeLink:"" },
  { id:"clean_rails",           name:"Clean X-rails & Y-bridge rails", condition:"If debris occurs", manualLink:"", storeLink:"" }
];

function resolveTaskVariant(task){
  if (!task || typeof task !== "object") return null;
  const raw = typeof task.variant === "string" ? task.variant.toLowerCase() : "";
  if (raw === "template" || raw === "instance") return raw;
  if (task.templateId != null && String(task.templateId) !== String(task.id)) return "instance";
  return null;
}

function isTemplateTask(task){
  const variant = resolveTaskVariant(task);
  if (variant) return variant === "template";
  return !!(task && (task.mode === "interval" || task.mode === "asreq"));
}

function isInstanceTask(task){
  return resolveTaskVariant(task) === "instance";
}

function ensureTaskVariant(task, type){
  if (!task || typeof task !== "object") return;
  const variant = resolveTaskVariant(task);
  if (variant === "template" || variant === "instance") return;
  if (type === "interval" || type === "asreq"){
    task.variant = "template";
  }
}

function pruneCurrentAndFutureIntervalOccurrences(templateId){
  const tid = templateId != null ? String(templateId) : null;
  if (!tid || !Array.isArray(window.tasksInterval)) return;
  const today = new Date(); today.setHours(0,0,0,0);
  const todayKey = ymd(today);

  const normalizeKey = (value)=>{
    if (!value) return null;
    if (value instanceof Date) return ymd(value);
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const parsed = parseDateLocal(value);
    return parsed ? ymd(parsed) : null;
  };

  const isCurrentOrFuture = (value)=>{
    const key = normalizeKey(value);
    if (!key || !todayKey) return false;
    return key >= todayKey;
  };

  const trimOccurrenceMaps = (task)=>{
    if (!task || typeof task !== "object") return;
    if (task.calendarDateISO && isCurrentOrFuture(task.calendarDateISO)){
      task.calendarDateISO = null;
    }
    if (Array.isArray(task.manualHistory)){
      task.manualHistory = task.manualHistory.filter(entry => !isCurrentOrFuture(entry?.dateISO));
    }
    if (Array.isArray(task.completedDates)){
      task.completedDates = task.completedDates.filter(dateISO => !isCurrentOrFuture(dateISO));
    }
    if (task.occurrenceNotes && typeof task.occurrenceNotes === "object"){
      Object.keys(task.occurrenceNotes).forEach(key => {
        if (isCurrentOrFuture(key)) delete task.occurrenceNotes[key];
      });
    }
    if (task.occurrenceHours && typeof task.occurrenceHours === "object"){
      Object.keys(task.occurrenceHours).forEach(key => {
        if (isCurrentOrFuture(key)) delete task.occurrenceHours[key];
      });
    }
  };

  window.tasksInterval = window.tasksInterval.filter(task => {
    if (!task) return true;
    const belongsToTemplate = String(task.id) === tid || (isInstanceTask(task) && String(task.templateId) === tid);
    if (!belongsToTemplate) return true;
    trimOccurrenceMaps(task);
    if (isInstanceTask(task)){
      return !(isCurrentOrFuture(task.calendarDateISO)
        || (Array.isArray(task.manualHistory) && task.manualHistory.some(entry => isCurrentOrFuture(entry?.dateISO))));
    }
    return true;
  });
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
if (!Array.isArray(window.deletedItems)) window.deletedItems = [];

function cloneStructured(value){
  if (value == null) return value;
  if (typeof structuredClone === "function"){
    try { return structuredClone(value); } catch (_){ }
  }
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (err) {
    console.warn("Failed to clone value for trash entry", err);
    return value;
  }
}

function computeTrashExpiresAt(deletedISO){
  const deleted = deletedISO ? new Date(deletedISO) : null;
  const base = deleted ? deleted.getTime() : NaN;
  if (!Number.isFinite(base)) return null;
  return new Date(base + TRASH_RETENTION_MS).toISOString();
}

function buildTrashLabel(type, payload, meta){
  const safePayload = payload || {};
  const name = safePayload.name || safePayload.title || safePayload.label;
  switch (type) {
    case "task":
      return `Maintenance task: ${name || "(unnamed task)"}`;
    case "inventory":
      return `Inventory item: ${name || "(unnamed item)"}`;
    case "job":
      return `Active job: ${name || "(unnamed job)"}`;
    case "completed-job":
      return `Completed job: ${name || "(unnamed job)"}`;
    case "folder":
      return `Category: ${name || "(unnamed category)"}`;
    case "garnet":
      return `Garnet cleaning on ${safePayload.dateISO || "(unknown date)"}`;
    case "order-item":
      return `Order item: ${name || "(unnamed item)"}`;
    case "total-history":
      return `Machine hours entry (${safePayload.dateISO || "unknown date"})`;
    case "workspace":
      return "Workspace snapshot";
    default:
      if (meta && typeof meta.label === "string" && meta.label.trim()){
        return meta.label.trim();
      }
      return type ? `Deleted ${type}` : "Deleted item";
  }
}

function normalizeDeletedItem(raw){
  if (!raw || typeof raw !== "object") return null;
  const type = typeof raw.type === "string" && raw.type ? raw.type : "unknown";
  const deletedISO = raw.deletedAt || raw.deletedISO || raw.deleted_at || raw.timestamp || null;
  const deletedDate = deletedISO ? new Date(deletedISO) : new Date();
  const deletedMs = deletedDate.getTime();
  if (!Number.isFinite(deletedMs)) return null;
  const payload = cloneStructured(raw.payload);
  const meta = raw.meta && typeof raw.meta === "object" ? { ...raw.meta } : {};
  const label = typeof raw.label === "string" && raw.label ? raw.label : buildTrashLabel(type, payload, meta);
  const id = raw.id ? String(raw.id) : genId(`trash_${type}`);
  return {
    id,
    type,
    payload,
    meta,
    label,
    deletedAt: new Date(deletedMs).toISOString()
  };
}

function normalizeDeletedItems(list){
  const normalized = [];
  if (Array.isArray(list)){
    for (const raw of list){
      const entry = normalizeDeletedItem(raw);
      if (entry) normalized.push(entry);
    }
  }
  normalized.sort((a, b)=>{
    const aTime = new Date(a.deletedAt || 0).getTime();
    const bTime = new Date(b.deletedAt || 0).getTime();
    return bTime - aTime;
  });
  return normalized;
}

let deletedItems = normalizeDeletedItems(window.deletedItems);
window.deletedItems = deletedItems;

function findTaskByIdLocal(taskId){
  const id = taskId != null ? String(taskId) : "";
  if (!id) return null;
  if (Array.isArray(tasksInterval)){
    for (const task of tasksInterval){
      if (task && String(task.id) === id) return task;
    }
  }
  if (Array.isArray(tasksAsReq)){
    for (const task of tasksAsReq){
      if (task && String(task.id) === id) return task;
    }
  }
  return null;
}

function findInventoryByIdLocal(inventoryId){
  const id = inventoryId != null ? String(inventoryId) : "";
  if (!id) return null;
  if (!Array.isArray(inventory)) return null;
  for (const item of inventory){
    if (item && String(item.id) === id) return item;
  }
  return null;
}

function ensureTaskInventoryLink(task, item){
  if (!task || !item) return;
  task.inventoryId = item.id;
  item.linkedTaskId = task.id;
}

function restoreLinkedDeletedEntry(predicate, options = {}){
  if (typeof predicate !== "function") return null;
  const opts = options || {};
  const skipId = opts.skipId ? String(opts.skipId) : null;
  try { purgeExpiredDeletedItems(); }
  catch (err) { console.warn("Failed to purge before restoring linked entry", err); }
  for (let i = 0; i < deletedItems.length; i += 1){
    const entry = deletedItems[i];
    if (!entry) continue;
    if (skipId && String(entry.id) === skipId) continue;
    let matches = false;
    try {
      matches = Boolean(predicate(entry));
    } catch (err) {
      console.warn("Linked trash predicate failed", err);
      matches = false;
    }
    if (!matches) continue;
    const result = applyRestoreByType(entry, i);
    if (!result || result.blocked) return null;
    if (!result.handledRemoval){
      deletedItems.splice(i, 1);
      window.deletedItems = deletedItems;
    }else{
      deletedItems = window.deletedItems = normalizeDeletedItems(window.deletedItems);
    }
    return { entry, result };
  }
  return null;
}

function purgeExpiredDeletedItems(){
  const normalized = normalizeDeletedItems(deletedItems);
  let changed = normalized.length !== deletedItems.length;
  if (!changed){
    for (let i = 0; i < normalized.length; i += 1){
      if (normalized[i].id !== deletedItems[i].id){
        changed = true;
        break;
      }
    }
  }
  if (changed){
    deletedItems = normalized;
    window.deletedItems = deletedItems;
  }
  return changed;
}

function listDeletedItems(){
  purgeExpiredDeletedItems();
  const now = Date.now();
  return deletedItems
    .filter(entry => {
      if (!entry) return false;
      if (["task","inventory"].includes(entry.type)) return true;
      const deletedMs = Date.parse(entry.deletedAt || "");
      return Number.isFinite(deletedMs) && (now - deletedMs) <= TRASH_RETENTION_MS;
    })
    .map(entry => ({
      ...entry,
      expiresAt: entry.type === "task" ? null : computeTrashExpiresAt(entry.deletedAt)
    }));
}

function addDeletedItem(type, payload, meta){
  const entryPayload = cloneStructured(payload);
  const entryMeta = meta && typeof meta === "object" ? { ...meta } : {};
  const entry = {
    id: genId(`trash_${type || "item"}`),
    type: type || "unknown",
    payload: entryPayload,
    meta: entryMeta,
    label: buildTrashLabel(type, entryPayload, entryMeta),
    deletedAt: new Date().toISOString()
  };
  deletedItems.unshift(entry);
  purgeExpiredDeletedItems();
  window.deletedItems = deletedItems;
  try { saveCloudDebounced(); }
  catch (err) { console.warn("Failed to schedule save after recording deleted item", err); }
  return entry;
}

function removeDeletedItem(id){
  purgeExpiredDeletedItems();
  const idx = deletedItems.findIndex(entry => entry && entry.id === id);
  if (idx < 0) return false;
  if (["task","inventory"].includes(deletedItems[idx].type)) return false; // Historical identity and evidence are retained indefinitely.
  deletedItems.splice(idx, 1);
  window.deletedItems = deletedItems;
  try { saveCloudDebounced(); }
  catch (err) { console.warn("Failed to schedule save after deleting trash entry", err); }
  return true;
}

function applyRestoreByType(entry, index){
  if (!entry) return null;
  const { type, payload, meta } = entry;
  const clone = cloneStructured(payload) || {};
  switch (type) {
    case "task":
      return { blocked:true, error:"Use the confirmed Restore action in Deleted History to restore this task with its exact original ID and verified history." };
    case "inventory":
      return { blocked:true, error:"Use the verified Restore action in Deleted History to restore the original inventory identity." };
    case "job":
    case "completed-job":
      return {blocked:true,error:"Use the verified Restore action in Deleted History to retain the original cutting-job identity and cloud proof."};
    case "folder": {
      window.settingsFolders = Array.isArray(window.settingsFolders) ? window.settingsFolders : [];
      const existing = new Set(window.settingsFolders.map(f => String(f.id)));
      if (!clone.id) clone.id = genId(clone.name || "folder");
      while (existing.has(String(clone.id))){
        clone.id = genId(clone.name || "folder");
      }
      if (typeof window._maintOrderCounter !== "number" || !Number.isFinite(window._maintOrderCounter)){
        window._maintOrderCounter = 0;
      }
      const orderVal = Number(clone.order);
      if (Number.isFinite(orderVal)){
        if (orderVal > window._maintOrderCounter) window._maintOrderCounter = orderVal;
      } else {
        clone.order = ++window._maintOrderCounter;
      }
      window.settingsFolders.push(clone);
      try { setSettingsFolders(window.settingsFolders); }
      catch (err) { console.warn("Failed to normalize folders after restore", err); }
      return { handledRemoval: false, value: { type: "folder", id: clone.id } };
    }
    case "job-folder": {
      const folders = ensureJobFolderState();
      const existing = new Set(folders.map(f => String(f.id)));
      if (!clone.id) clone.id = genId(clone.name || "category");
      while (existing.has(String(clone.id))){
        clone.id = genId(clone.name || "category");
      }
      if (typeof window._jobFolderOrderCounter !== "number" || !Number.isFinite(window._jobFolderOrderCounter)){
        window._jobFolderOrderCounter = 0;
      }
      const orderVal = Number(clone.order);
      if (Number.isFinite(orderVal)){
        if (orderVal > window._jobFolderOrderCounter) window._jobFolderOrderCounter = orderVal;
      } else {
        clone.order = ++window._jobFolderOrderCounter;
      }
      folders.push({
        id: clone.id,
        name: typeof clone.name === "string" ? clone.name : "",
        parent: clone.parent == null ? JOB_ROOT_FOLDER_ID : String(clone.parent),
        order: clone.order,
        ...(normalizeHexColor(clone.color) ? { color: normalizeHexColor(clone.color) } : {})
      });
      setJobFolders(folders);
      ensureJobCategories();
      return { handledRemoval: false, value: { type: "job-folder", id: clone.id } };
    }
    case "garnet": {
      if (!Array.isArray(garnetCleanings)) garnetCleanings = [];
      if (!clone.id) clone.id = genId("garnet");
      const existing = new Set(garnetCleanings.filter(Boolean).map(item => String(item.id)));
      while (existing.has(String(clone.id))){
        clone.id = genId("garnet");
      }
      garnetCleanings.push(clone);
      garnetCleanings.sort((a, b)=> String(a.dateISO || "").localeCompare(String(b.dateISO || "")));
      window.garnetCleanings = garnetCleanings;
      return { handledRemoval: false, value: { type: "garnet", id: clone.id } };
    }
    case "order-item": {
      if (!Array.isArray(orderRequests)) orderRequests = [];
      let request = null;
      if (meta && meta.requestId){
        request = orderRequests.find(req => req && req.id === meta.requestId);
      }
      if (!request){
        try { request = ensureActiveOrderRequest(); }
        catch (_){ request = null; }
      }
      if (!request){
        const created = createOrderRequest();
        orderRequests.push(created);
        request = created;
      }
      request.items = Array.isArray(request.items) ? request.items : [];
      if (!clone.id) clone.id = genId(clone.name || "order_item");
      const existing = new Set(request.items.filter(Boolean).map(item => String(item.id)));
      while (existing.has(String(clone.id))){
        clone.id = genId(clone.name || "order_item");
      }
      request.items.push(clone);
      window.orderRequests = orderRequests;
      return { handledRemoval: false, value: { type: "order-item", id: clone.id, requestId: request.id } };
    }
    case "total-history": {
      if (!Array.isArray(totalHistory)) totalHistory = [];
      if (!clone.dateISO) clone.dateISO = new Date().toISOString().slice(0,10);
      if (clone.hours == null) clone.hours = 0;
      totalHistory.push(clone);
      totalHistory.sort((a, b)=> String(a.dateISO||"").localeCompare(String(b.dateISO||"")));
      window.totalHistory = totalHistory;
      try { syncRenderTotalsFromHistory(); }
      catch (err) { console.warn("Failed to sync totals after restoring history", err); }
      return { handledRemoval: false, value: { type: "total-history", dateISO: clone.dateISO } };
    }
    case "workspace": {
      const snapshot = cloneStructured(payload) || {};
      const survivors = deletedItems
        .filter((_, idx) => idx !== index)
        .map(item => ({ id: item.id, type: item.type, payload: cloneStructured(item.payload), meta: { ...item.meta }, label: item.label, deletedAt: item.deletedAt }));
      snapshot.deletedItems = survivors;
      adoptState(snapshot);
      try { resetHistoryToCurrent(); }
      catch (err) { console.warn("Failed to reset history after restoring workspace", err); }
      return { handledRemoval: true, value: { type: "workspace" } };
    }
    default:
      console.warn("Unhandled trash restore type", type);
      return null;
  }
}

function restoreDeletedItem(id, confirmedArchiveKey){
  if(!canWriteCloud("restore deleted item"))return {...cuttingJobDeletionFailure("Restoration is blocked while a save or recovery review is unresolved."),ok:false};
  const inventoryEntry=window.deletedItems?.find(entry=>entry?.id===id&&entry.type==="inventory");
  if(inventoryEntry){
    return (async()=>{
      const result=await window.inventoryDeletionApi?.restore(inventoryEntry.payload?.id);
      return result?.saved&&result.verified ? {ok:true,value:{type:"inventory",id:inventoryEntry.payload.id}} : {ok:false,error:result?.error||"Inventory restoration unavailable."};
    })();
  }
  // Task restoration never enters the local, ID-regenerating generic path or
  // its linked-entry helper. Confirmation is bound to the exact archived entry.
  if(window.deletedItems?.some(entry=>entry?.id===id&&entry.type==="task")){
    const api=window.maintenanceTaskDeletionApi;
    if(!api?.restore)return Promise.resolve({ok:false,error:"Verified task restoration is unavailable."});
    return api.restore(id,confirmedArchiveKey).then(result=>({...result,ok:result.saved===true&&result.verified===true,
      value:result.verified?{type:"task",id:result.archiveEvidence.payload.id}:undefined}));
  }
  refreshGlobalCollections();
  const candidate = deletedItems.find(entry=>entry && entry.id === id);
  if (candidate && ["job","completed-job"].includes(candidate.type)){
    const active = candidate.type === "job" ? [...(cuttingJobs || []), candidate.payload] : cuttingJobs;
    const completed = candidate.type === "completed-job" ? [...(completedCuttingJobs || []), candidate.payload] : completedCuttingJobs;
    const gate = window.CuttingJobHistory?.planDirectResequence(active, completed);
    if (!gate || window.CuttingJobHistory.isResequenceBlocked(gate)){
      const error=gate?.error || "Cutting-job chronology is unavailable; review required.";
      return {...cuttingJobDeletionFailure(error),...gate,ok:false,blocked:true,error};
    }
    const collection=candidate.type==="job"?"cuttingJobs":"completedCuttingJobs";
    const archiveKey=stableStringifyForIntegrity(candidate),originalId=candidate.payload?.id;
    return restoreCuttingJobHistory(collection,String(originalId),null,String(candidate.id),archiveKey).then(result=>({
      ...result,ok:result.saved===true&&result.verified===true&&result.stateWriteCompleted===true,
      value:result.saved&&result.verified?{type:candidate.type,id:originalId}:undefined
    }));
  }
  purgeExpiredDeletedItems();
  const idx = deletedItems.findIndex(entry => entry && entry.id === id);
  if (idx < 0) return { ok:false, reason:"not_found" };
  const entry = deletedItems[idx];
  const result = applyRestoreByType(entry, idx);
  if (!result) return { ok:false, reason:"restore_failed" };
  if (result.blocked) return { ...result, ok:false };
  if (!result.handledRemoval){
    const currentIdx = deletedItems.findIndex(e => e && e.id === entry.id);
    if (currentIdx >= 0){
      deletedItems.splice(currentIdx, 1);
    }
    window.deletedItems = deletedItems;
  } else {
    deletedItems = window.deletedItems = normalizeDeletedItems(window.deletedItems);
  }
  try { saveCloudDebounced(); }
  catch (err) { console.warn("Failed to schedule save after restoring deleted item", err); }
  return { ok:true, value: result.value };
}

function snapshotWorkspaceForTrash(){
  const snap = snapshotState();
  snap.deletedItems = [];
  return snap;
}

function recordDeletedItem(type, payload, meta){
  return addDeletedItem(type, payload, meta);
}

if (typeof window !== "undefined"){
  window.listDeletedItems = listDeletedItems;
  window.recordDeletedItem = recordDeletedItem;
  window.restoreDeletedItem = restoreDeletedItem;
  window.removeDeletedItem = removeDeletedItem;
  window.purgeExpiredDeletedItems = purgeExpiredDeletedItems;
}

if (typeof window.deletedItemsSearchTerm !== "string") window.deletedItemsSearchTerm = "";
if (typeof window.inventorySearchTerm !== "string") window.inventorySearchTerm = "";
let inventorySearchTerm = window.inventorySearchTerm;
if (typeof window.jobHistorySearchTerm !== "string") window.jobHistorySearchTerm = "";
let jobHistorySearchTerm = window.jobHistorySearchTerm;

window.defaultIntervalTasks = defaultIntervalTasks;
const ROOT_FOLDER_ID = "root";
window.ROOT_FOLDER_ID = ROOT_FOLDER_ID;
const DEFAULT_SETTINGS_FOLDERS = [
  { id: ROOT_FOLDER_ID, name: "All Tasks",    parent: null,           order: 3 },
  { id: "interval",    name: "Per Interval", parent: ROOT_FOLDER_ID, order: 2 },
  { id: "asreq",       name: "As Required",  parent: ROOT_FOLDER_ID, order: 1 }
];

const JOB_ROOT_FOLDER_ID = "jobs_root";
window.JOB_ROOT_FOLDER_ID = JOB_ROOT_FOLDER_ID;
const DEFAULT_JOB_FOLDERS = [
  { id: JOB_ROOT_FOLDER_ID, name: "All Jobs", parent: null, order: 1 }
];

const HEX_COLOR_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function normalizeHexColor(value){
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = HEX_COLOR_RE.exec(trimmed);
  if (!match) return null;
  let hex = match[1];
  if (hex.length === 3){
    hex = hex.split("").map(ch => `${ch}${ch}`).join("");
  }
  return `#${hex.toUpperCase()}`;
}

function defaultJobFolders(){
  return DEFAULT_JOB_FOLDERS.map(f => ({ ...f }));
}

function defaultSettingsFolders(){
  return DEFAULT_SETTINGS_FOLDERS.map(f => ({ ...f }));
}

function normalizeSettingsFolders(raw){
  const seen = new Set();
  const normalized = [];
  if (Array.isArray(raw)){
    for (const entry of raw){
      if (!entry || entry.id == null) continue;
      const key = String(entry.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const rawParent = entry.parent != null ? entry.parent : null;
      let parent = null;
      if (key === ROOT_FOLDER_ID){
        parent = null;
      }else if (rawParent == null || String(rawParent) === "" || String(rawParent) === key){
        parent = ROOT_FOLDER_ID;
      }else{
        parent = rawParent;
      }
      normalized.push({
        id: entry.id,
        name: typeof entry.name === "string" ? entry.name : "",
        parent: parent == null ? null : String(parent),
        order: Number.isFinite(entry.order) ? Number(entry.order) : 0
      });
    }
  }
  for (const template of DEFAULT_SETTINGS_FOLDERS){
    const key = String(template.id);
    if (seen.has(key)){
      const existing = normalized.find(f => String(f.id) === key);
      if (existing){
        if (!existing.name) existing.name = template.name;
        if (existing.parent == null && template.parent != null) existing.parent = template.parent;
        if (!Number.isFinite(existing.order) && Number.isFinite(template.order)){
          existing.order = Number(template.order);
        }
        if (key !== ROOT_FOLDER_ID && (existing.parent == null || String(existing.parent) === "")){
          existing.parent = template.parent ?? ROOT_FOLDER_ID;
        }
      }
      continue;
    }
    seen.add(key);
    normalized.push({ ...template });
  }
  return normalized;
}

function setSettingsFolders(raw){
  const normalized = normalizeSettingsFolders(raw);
  window.settingsFolders = normalized;
  window.folders = cloneFolders(window.settingsFolders);
  return window.settingsFolders;
}

function cloneJobFolders(list){
  if (!Array.isArray(list)) return [];
  return list.map(folder => ({ ...folder }));
}

function normalizeJobFolders(raw){
  const seen = new Set();
  const normalized = [];
  if (Array.isArray(raw)){
    for (const entry of raw){
      if (!entry || entry.id == null) continue;
      const id = String(entry.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const rawParent = entry.parent != null ? entry.parent : null;
      let parent = null;
      if (id === JOB_ROOT_FOLDER_ID){
        parent = null;
      }else if (rawParent == null || String(rawParent) === "" || String(rawParent) === id){
        parent = JOB_ROOT_FOLDER_ID;
      }else{
        parent = String(rawParent);
      }
      const name = typeof entry.name === "string" ? entry.name : "";
      const order = Number.isFinite(entry.order) ? Number(entry.order) : 0;
      const color = normalizeHexColor(entry.color);
      const folderEntry = { ...entry, id, name, parent, order };
      if (color) folderEntry.color = color;
      if (entry.projectNumber != null) folderEntry.projectNumber = String(entry.projectNumber);
      normalized.push(folderEntry);
    }
  }

  if (!seen.has(JOB_ROOT_FOLDER_ID)){
    normalized.push({ ...DEFAULT_JOB_FOLDERS[0] });
  }

  const validIds = new Set(normalized.map(folder => String(folder.id)));
  normalized.forEach(folder => {
    if (String(folder.id) === JOB_ROOT_FOLDER_ID){
      folder.parent = null;
      return;
    }
    if (!validIds.has(String(folder.parent))){
      folder.parent = JOB_ROOT_FOLDER_ID;
    }
  });

  return normalized;
}

function setJobFolders(raw){
  const normalized = normalizeJobFolders(raw);
  window.jobFolders = normalized;
  if (typeof window._jobFolderOrderCounter !== "number" || !Number.isFinite(window._jobFolderOrderCounter)){
    window._jobFolderOrderCounter = 0;
  }
  for (const folder of normalized){
    const orderVal = Number(folder?.order);
    if (Number.isFinite(orderVal) && orderVal > window._jobFolderOrderCounter){
      window._jobFolderOrderCounter = orderVal;
    }
  }
  return window.jobFolders;
}

function snapshotJobFolders(){
  const source = Array.isArray(window.jobFolders) ? window.jobFolders : defaultJobFolders();
  const normalized = normalizeJobFolders(source);
  window.jobFolders = normalized;
  return cloneJobFolders(normalized);
}

/* ===================== Persisted state ===================== */
if (!Array.isArray(window.totalHistory)) window.totalHistory = [];   // [{dateISO, hours}]
if (!Array.isArray(window.tasksInterval)) window.tasksInterval = [];
if (!Array.isArray(window.tasksAsReq))   window.tasksAsReq   = [];
if (!Array.isArray(window.inventory))    window.inventory    = [];
if (!Array.isArray(window.inventoryTransactions)) window.inventoryTransactions = [];
if (!Array.isArray(window.cuttingJobs))  window.cuttingJobs  = [];   // [{id,name,estimateHours,material,materialCost,materialQty,chargeRate,notes,startISO,dueISO,manualLogs:[{dateISO,completedHours}],files:[{name,dataUrl,type,size,addedAt}]}]
if (!Array.isArray(window.completedCuttingJobs)) window.completedCuttingJobs = [];
if (!Array.isArray(window.pendingNewJobFiles)) window.pendingNewJobFiles = [];
if (!Array.isArray(window.orderRequests)) window.orderRequests = [];
if (!Array.isArray(window.garnetCleanings)) window.garnetCleanings = [];
if (!Array.isArray(window.dailyCutHours)) window.dailyCutHours = [];
if (!Array.isArray(window.opportunityRollups)) window.opportunityRollups = [];
if (!Array.isArray(window.weeklyCostReports)) window.weeklyCostReports = [];
if (!Array.isArray(window.receiptTrackerWeeks)) window.receiptTrackerWeeks = [];
if (!Array.isArray(window.maintenanceTasksV2)) window.maintenanceTasksV2 = [];
if (!Array.isArray(window.maintenanceCalendarInstancesV2)) window.maintenanceCalendarInstancesV2 = [];
if (!Array.isArray(window.maintenanceOccurrencesV2)) window.maintenanceOccurrencesV2 = [];
if (!Array.isArray(window.jobFolders)) window.jobFolders = defaultJobFolders();
if (typeof window.orderRequestTab !== "string") window.orderRequestTab = "active";

if (typeof window.pumpEff !== "object" || !window.pumpEff){
  window.pumpEff = { baselineRPM:null, baselineDateISO:null, entries:[], notes:[] };
}
if (!Array.isArray(window.pumpEff.entries)) window.pumpEff.entries = [];
if (!Array.isArray(window.pumpEff.notes)) window.pumpEff.notes = [];

let totalHistory = window.totalHistory;
let tasksInterval = window.tasksInterval;
let tasksAsReq    = window.tasksAsReq;
let inventory     = window.inventory;
let cuttingJobs   = window.cuttingJobs;
let completedCuttingJobs = window.completedCuttingJobs;
let opportunityRollups = window.opportunityRollups;
let orderRequests = window.orderRequests;
let orderRequestTab = window.orderRequestTab;
let garnetCleanings = window.garnetCleanings;
let dailyCutHours = window.dailyCutHours;
let maintenanceTasksV2 = window.maintenanceTasksV2;
let maintenanceCalendarInstancesV2 = window.maintenanceCalendarInstancesV2;
let maintenanceOccurrencesV2 = window.maintenanceOccurrencesV2;
let jobFolders = window.jobFolders;
let weeklyCostReports = window.weeklyCostReports;
let receiptTrackerWeeks = window.receiptTrackerWeeks;

function normalizeJobPriorityOrder(list){
  if (!Array.isArray(list)) return list;
  const entries = list.map((job, index) => {
    if (!job || job.id == null) return null;
    const priority = typeof getJobPriority === "function"
      ? getJobPriority(job)
      : (Number.isFinite(Number(job?.priority)) && Number(job.priority) > 0
        ? Math.max(1, Math.floor(Number(job.priority)))
        : (index + 1));
    return { job, priority, originalIndex: index };
  }).filter(Boolean);

  entries.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.originalIndex - b.originalIndex;
  });

  entries.forEach((entry, idx) => {
    entry.job.priority = idx + 1;
  });

  return list;
}

function buildCompletedJob(job, completionISO){
  if (!job) return null;
  const eff = typeof computeJobEfficiency === "function" ? computeJobEfficiency(job) : null;
  const existingChargeRate = Number.isFinite(Number(job?.chargeRate)) && Number(job.chargeRate) >= 0
    ? Number(job.chargeRate)
    : JOB_RATE_PER_HOUR;
  const efficiencySummary = eff ? {
    rate: eff.rate ?? (eff.netRate ?? (existingChargeRate - JOB_BASE_COST_PER_HOUR)),
    chargeRate: eff.chargeRate ?? existingChargeRate,
    costRate: eff.costRate ?? null,
    netRate: eff.netRate ?? null,
    hoursTaken: eff.hoursTaken ?? null,
    totalProfit: eff.totalProfit ?? null,
    expectedHours: eff.expectedHours ?? null,
    actualHours: eff.actualHours ?? null,
    expectedRemaining: eff.expectedRemaining ?? null,
    actualRemaining: eff.actualRemaining ?? null,
    deltaHours: eff.deltaHours ?? null,
    gainLoss: eff.gainLoss ?? null
  } : {
    rate: existingChargeRate - JOB_BASE_COST_PER_HOUR,
    chargeRate: existingChargeRate,
    costRate: null,
    netRate: null,
    expectedHours: null,
    actualHours: null,
    expectedRemaining: null,
    actualRemaining: null,
    deltaHours: null,
    gainLoss: null
  };

  return {
    ...job,
    id: job.id,
    name: job.name,
    estimateHours: job.estimateHours,
    startISO: job.startISO,
    dueISO: job.dueISO,
    completedAtISO: completionISO,
    notes: job.notes || "",
    material: job.material || "",
    materialCost: Number(job.materialCost) || 0,
    materialQty: Number(job.materialQty) || 0,
    chargeRate: existingChargeRate,
    manualLogs: Array.isArray(job.manualLogs) ? job.manualLogs.slice() : [],
    files: Array.isArray(job.files) ? job.files.map(f => ({ ...f })) : [],
    cat: job.cat != null ? job.cat : (typeof window.JOB_ROOT_FOLDER_ID === "string" ? window.JOB_ROOT_FOLDER_ID : "jobs_root"),
    priority: typeof getJobPriority === "function"
      ? getJobPriority(job)
      : (Number.isFinite(Number(job.priority)) && Number(job.priority) > 0
        ? Math.max(1, Math.floor(Number(job.priority)))
        : 1),
    actualHours: eff && Number.isFinite(eff.actualHours) ? eff.actualHours : null,
    efficiency: efficiencySummary
  };
}

function completeCuttingJob(jobId, { completedAtISO = null } = {}){
  return saveCuttingJobBusinessOperation({type:"complete",id:String(jobId || ""),completedAtISO:completedAtISO || new Date().toISOString()});
}

function saveCuttingJobEdit(jobId, updates){
  return saveCuttingJobBusinessOperation({type:"edit",id:String(jobId || ""),updates});
}

function saveCuttingJobFailurePercent(jobId, failurePercent){
  return saveCuttingJobBusinessOperation({type:"failure",id:String(jobId || ""),failurePercent});
}

function createCuttingJob(job){
  return saveCuttingJobBusinessOperation({type:"create",job});
}

async function saveCuttingJobBusinessOperation(operation){
  if(typeof cuttingJobChronologyMutationApi==="undefined" || !cuttingJobChronologyMutationApi || !window.CuttingJobDateEditing)return {saved:false,blocked:true,error:"Cutting-job date saving is unavailable."};
  return cuttingJobChronologyMutationApi.save([], {expectedRevision:window.__loadedCloudRevisionForSaveGuard,businessOperation:operation});
}
window.saveCuttingJobEdit=saveCuttingJobEdit;
window.createCuttingJob=createCuttingJob;

window.completeCuttingJob = completeCuttingJob;

function refreshGlobalCollections(){
  if (typeof window === "undefined") return;

  if (!Array.isArray(window.totalHistory)) window.totalHistory = [];
  totalHistory = window.totalHistory;

  if (!Array.isArray(window.tasksInterval)) window.tasksInterval = [];
  tasksInterval = window.tasksInterval;

  if (!Array.isArray(window.tasksAsReq)) window.tasksAsReq = [];
  tasksAsReq = window.tasksAsReq;

  if (!Array.isArray(window.inventory)) window.inventory = [];
  inventory = window.inventory;

  if (!Array.isArray(window.cuttingJobs)) window.cuttingJobs = [];
  cuttingJobs = window.cuttingJobs;

  if (!Array.isArray(window.completedCuttingJobs)) window.completedCuttingJobs = [];
  completedCuttingJobs = window.completedCuttingJobs;

  if (!Array.isArray(window.opportunityRollups)) window.opportunityRollups = [];
  opportunityRollups = window.opportunityRollups;

  if (!Array.isArray(window.orderRequests)) window.orderRequests = [];
  orderRequests = window.orderRequests;

  if (!Array.isArray(window.garnetCleanings)) window.garnetCleanings = [];
  garnetCleanings = window.garnetCleanings;

  if (!Array.isArray(window.dailyCutHours)) window.dailyCutHours = [];
  dailyCutHours = window.dailyCutHours;

  if (!Array.isArray(window.maintenanceTasksV2)) window.maintenanceTasksV2 = [];
  maintenanceTasksV2 = window.maintenanceTasksV2;

  if (!Array.isArray(window.maintenanceCalendarInstancesV2)) window.maintenanceCalendarInstancesV2 = [];
  maintenanceCalendarInstancesV2 = window.maintenanceCalendarInstancesV2;

  if (!Array.isArray(window.maintenanceOccurrencesV2)) window.maintenanceOccurrencesV2 = [];
  maintenanceOccurrencesV2 = window.maintenanceOccurrencesV2;

  if (!Array.isArray(window.jobFolders)) window.jobFolders = defaultJobFolders();
  jobFolders = window.jobFolders;
}

/* ================ Jobs editing & render flags ================ */
if (!(window.editingJobs instanceof Set)) window.editingJobs = new Set();
if (!(window.editingCompletedJobs instanceof Set)) window.editingCompletedJobs = new Set();
if (typeof window.RENDER_TOTAL !== "number") window.RENDER_TOTAL = null;
if (typeof window.RENDER_DELTA !== "number") window.RENDER_DELTA = 0;

const editingJobs  = window.editingJobs;
let   RENDER_TOTAL = window.RENDER_TOTAL;
let   RENDER_DELTA = window.RENDER_DELTA;

function getEditingCompletedJobsSet(){
  if (!(window.editingCompletedJobs instanceof Set)){
    window.editingCompletedJobs = new Set();
  }
  return window.editingCompletedJobs;
}

window.getEditingCompletedJobsSet = getEditingCompletedJobsSet;

function cloneFolders(list){
  if (!Array.isArray(list)) return [];
  return list.map(folder => ({ ...folder }));
}

function foldersEqual(a, b){
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;

  const normalizeEntry = (folder)=>(
    {
      id: folder && folder.id != null ? String(folder.id) : "",
      name: typeof folder?.name === "string" ? folder.name : "",
      parent: folder && folder.parent != null ? String(folder.parent) : null,
      order: Number.isFinite(Number(folder?.order)) ? Number(folder.order) : 0
    }
  );

  const map = new Map();
  for (const entry of a){
    const norm = normalizeEntry(entry);
    if (!norm.id) continue;
    map.set(norm.id, norm);
  }

  for (const entry of b){
    const norm = normalizeEntry(entry);
    if (!norm.id) return false;
    const match = map.get(norm.id);
    if (!match) return false;
    if (match.name !== norm.name) return false;
    if ((match.parent ?? null) !== (norm.parent ?? null)) return false;
    if (match.order !== norm.order) return false;
    map.delete(norm.id);
  }

  return map.size === 0;
}

function snapshotSettingsFolders(){
  const source = Array.isArray(window.settingsFolders)
    ? window.settingsFolders
    : (Array.isArray(window.folders) ? window.folders : defaultSettingsFolders());
  const normalized = normalizeSettingsFolders(source);
  window.settingsFolders = normalized;
  window.folders = cloneFolders(window.settingsFolders);
  return cloneFolders(normalized);
}

window.defaultAsReqTasks = defaultAsReqTasks;

(function ensureSnapshotState(){
  const orig = window.snapshotState;
  window.snapshotState = function(){
    const s = typeof orig === "function" ? orig() : {};
    const copyArr = (key)=>{
      if (!Array.isArray(s[key])){
        if (Array.isArray(window[key])) s[key] = window[key].slice(); else s[key] = [];
      }
    };
    const copyObj = (key)=>{
      if (!s[key] || typeof s[key] !== "object"){
        if (window[key] && typeof window[key] === "object") s[key] = { ...window[key] }; else s[key] = {};
      }
    };
    copyArr("tasksInterval");
    copyArr("tasksAsReq");
    copyArr("cuttingJobs");
    copyArr("completedCuttingJobs");
    copyArr("dailyCutHours");
    copyArr("inventoryTransactions");
    copyArr("orderRequests");
    copyArr("receiptTrackerWeeks");
    copyArr("garnetCleanings");
    copyArr("maintenanceTasksV2");
    copyArr("maintenanceCalendarInstancesV2");
    copyArr("maintenanceOccurrencesV2");
    copyArr("totalHistory");
    copyObj("appConfig");
    copyObj("settingsFolders");
    copyObj("folders");
    copyObj("cuttingJobDatabase");
    copyObj("dashboardLayout");
    copyObj("costLayout");
    copyObj("jobLayout");
    copyObj("pumpEff");
    if (typeof s.schema !== "number") s.schema = APP_SCHEMA;
    return s;
  };
})();

(function patchAdoptState(){
  const orig = window.adoptState;
  window.adoptState = function(data, options = {}){
    if(options.preserveAuthoritative===true)return orig(data,options);
    const sanitized = (data && typeof data === "object") ? { ...data } : {};
    if (!Array.isArray(sanitized.tasksInterval) && Array.isArray(window.tasksInterval)) sanitized.tasksInterval = window.tasksInterval.slice();
    if (!Array.isArray(sanitized.tasksAsReq) && Array.isArray(window.tasksAsReq)) sanitized.tasksAsReq = window.tasksAsReq.slice();
    if (!Array.isArray(sanitized.cuttingJobs) && Array.isArray(window.cuttingJobs)) sanitized.cuttingJobs = window.cuttingJobs.slice();
    if (!Array.isArray(sanitized.completedCuttingJobs) && Array.isArray(window.completedCuttingJobs)) sanitized.completedCuttingJobs = window.completedCuttingJobs.slice();
    if (!Array.isArray(sanitized.dailyCutHours) && Array.isArray(window.dailyCutHours)) sanitized.dailyCutHours = window.dailyCutHours.slice();
    if (!Array.isArray(sanitized.inventory) && Array.isArray(window.inventory)) sanitized.inventory = window.inventory.slice();
    if (!Array.isArray(sanitized.inventoryTransactions) && Array.isArray(window.inventoryTransactions)) sanitized.inventoryTransactions = window.inventoryTransactions.slice();
    if (!Array.isArray(sanitized.orderRequests) && Array.isArray(window.orderRequests)) sanitized.orderRequests = window.orderRequests.slice();
    if (!Array.isArray(sanitized.receiptTrackerWeeks) && Array.isArray(window.receiptTrackerWeeks)) sanitized.receiptTrackerWeeks = window.receiptTrackerWeeks.slice();
    if (!Array.isArray(sanitized.garnetCleanings) && Array.isArray(window.garnetCleanings)) sanitized.garnetCleanings = window.garnetCleanings.slice();
    if (!Array.isArray(sanitized.maintenanceTasksV2) && Array.isArray(window.maintenanceTasksV2)) sanitized.maintenanceTasksV2 = window.maintenanceTasksV2.slice();
    if (!Array.isArray(sanitized.maintenanceCalendarInstancesV2) && Array.isArray(window.maintenanceCalendarInstancesV2)) sanitized.maintenanceCalendarInstancesV2 = window.maintenanceCalendarInstancesV2.slice();
    if (!Array.isArray(sanitized.maintenanceOccurrencesV2) && Array.isArray(window.maintenanceOccurrencesV2)) sanitized.maintenanceOccurrencesV2 = window.maintenanceOccurrencesV2.slice();
    if (!Array.isArray(sanitized.totalHistory) && Array.isArray(window.totalHistory)) sanitized.totalHistory = window.totalHistory.slice();
    if (!Array.isArray(sanitized.deletedItems) && Array.isArray(window.deletedItems)) sanitized.deletedItems = window.deletedItems.slice();
    if (!Array.isArray(sanitized.jobFolders) && Array.isArray(window.jobFolders)) sanitized.jobFolders = window.jobFolders.slice();
    if (!sanitized.appConfig || typeof sanitized.appConfig !== "object") sanitized.appConfig = normalizeAppConfig(appConfig);
    if ((!sanitized.settingsFolders && !sanitized.folders) && Array.isArray(window.settingsFolders)) sanitized.settingsFolders = JSON.parse(JSON.stringify(window.settingsFolders));
    if (!sanitized.dashboardLayout && window.dashboardLayout) sanitized.dashboardLayout = { ...window.dashboardLayout };
    if (!sanitized.costLayout && window.costLayout) sanitized.costLayout = { ...window.costLayout };
    if (!sanitized.jobLayout && window.jobLayout) sanitized.jobLayout = { ...window.jobLayout };
    if (!sanitized.pumpEff && window.pumpEff) sanitized.pumpEff = { ...window.pumpEff };
    if (!sanitized.cuttingJobDatabase && window.cuttingJobDatabase && typeof window.cuttingJobDatabase === "object") sanitized.cuttingJobDatabase = cloneStructured(window.cuttingJobDatabase);
    if (typeof orig === "function") orig(sanitized);
    if (!Array.isArray(window.tasksInterval)) window.tasksInterval = [];
    if (!Array.isArray(window.tasksAsReq)) window.tasksAsReq = [];
    if (!Array.isArray(window.cuttingJobs)) window.cuttingJobs = [];
    if (!Array.isArray(window.completedCuttingJobs)) window.completedCuttingJobs = [];
    if (!Array.isArray(window.dailyCutHours)) window.dailyCutHours = [];
    if (!Array.isArray(window.inventoryTransactions)) window.inventoryTransactions = [];
    appConfig = normalizeAppConfig(sanitized.appConfig);
    window.appConfig = appConfig;
    refreshDerivedDailyHours();
    if (!Array.isArray(window.orderRequests)) window.orderRequests = [];
    if (!Array.isArray(window.receiptTrackerWeeks)) window.receiptTrackerWeeks = [];
    if (!Array.isArray(window.garnetCleanings)) window.garnetCleanings = [];
    if (!Array.isArray(window.maintenanceTasksV2)) window.maintenanceTasksV2 = [];
    if (!Array.isArray(window.maintenanceCalendarInstancesV2)) window.maintenanceCalendarInstancesV2 = [];
    if (!Array.isArray(window.maintenanceOccurrencesV2)) window.maintenanceOccurrencesV2 = [];
    if (!Array.isArray(window.totalHistory)) window.totalHistory = [];
    if (!window.settingsFolders || !Array.isArray(window.settingsFolders)) window.settingsFolders = typeof defaultSettingsFolders === "function" ? defaultSettingsFolders() : [];
    if (!window.folders || typeof window.folders !== "object") window.folders = Array.isArray(window.settingsFolders) ? JSON.parse(JSON.stringify(window.settingsFolders)) : [];
    if (!window.dashboardLayout || typeof window.dashboardLayout !== "object") window.dashboardLayout = {};
    if (!window.costLayout || typeof window.costLayout !== "object") window.costLayout = {};
    if (!window.jobLayout || typeof window.jobLayout !== "object") window.jobLayout = {};
    if (!window.pumpEff || typeof window.pumpEff !== "object") window.pumpEff = { baselineRPM:null, baselineDateISO:null, entries:[], notes:[] };
    if (!window.cuttingJobDatabase || typeof window.cuttingJobDatabase !== "object") window.cuttingJobDatabase = {};
    if (typeof window.ensureTaskCategories === "function") window.ensureTaskCategories();
    if (typeof window.ensureJobCategories === "function") window.ensureJobCategories();
    const jobFileCache = readJobFileCache();
    syncJobFileCacheFromJobs(window.cuttingJobs, jobFileCache);
    syncJobFileCacheFromJobs(window.completedCuttingJobs, jobFileCache);
    applyJobFileCacheToJobs(window.cuttingJobs, jobFileCache);
    applyJobFileCacheToJobs(window.completedCuttingJobs, jobFileCache);
    writeJobFileCache(jobFileCache);
    if (typeof window.syncRenderTotalsFromHistory === "function") window.syncRenderTotalsFromHistory();
  };
})();

/* ==================== Cloud load / save ===================== */
function stateHasMeaningfulData(data){
  if (!data || typeof data !== "object") return false;
  const keys = Object.keys(data);
  if (keys.length === 0) return false;
  if (keys.length === 1 && keys[0] === "schema") return false;
  const meaningfulKeys = new Set([
    "waterQualityChecks",
    "tasksInterval",
    "tasksAsReq",
    "inventory",
    "cuttingJobs",
    "completedCuttingJobs",
    "dailyCutHours",
    "orderRequests",
    "receiptTrackerWeeks",
    "totalHistory",
    "garnetCleanings",
    "deletedItems",
    "weeklyCostReports",
    "dashboardLayout",
    "costLayout",
    "jobLayout",
    "appConfig",
    "settingsFolders",
    "folders",
    "pumpEff",
    "jobFolders",
    "orderRequestTab",
    "maintenanceTasksV2",
    "maintenanceCalendarInstancesV2",
    "maintenanceOccurrencesV2",
    "schema"
  ]);
  const nonBusiness=new Set(["dashboardLayout","costLayout","jobLayout","appConfig","settingsFolders","folders","jobFolders","orderRequestTab","schema"]);
  return keys.some(key=>meaningfulKeys.has(key)&&!nonBusiness.has(key)&&(Array.isArray(data[key])?data[key].length>0:key==="pumpEff"&&((data[key]?.entries?.length||0)+(data[key]?.notes?.length||0)>0)));
}

const JOB_FILE_CACHE_KEY = "cutting_job_files_v1";

function readJobFileCache(){
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(JOB_FILE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err){
    console.warn("Unable to read job file cache", err);
    return {};
  }
}

function writeJobFileCache(cache){
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(JOB_FILE_CACHE_KEY, JSON.stringify(cache || {}));
  } catch (err){
    console.warn("Unable to persist job file cache", err);
  }
}

function syncJobFileCacheFromJobs(jobs, cache){
  if (!Array.isArray(jobs)) return;
  jobs.forEach(job => {
    const files = Array.isArray(job?.files) ? job.files : [];
    files.forEach(file => {
      if (!file || !file.id) return;
      if (typeof file.dataUrl === "string" && file.dataUrl){
        cache[file.id] = file.dataUrl;
      }
    });
  });
}

function applyJobFileCacheToJobs(jobs, cache){
  if (!Array.isArray(jobs)) return;
  jobs.forEach(job => {
    const files = Array.isArray(job?.files) ? job.files : [];
    files.forEach(file => {
      if (!file || !file.id) return;
      if (!file.dataUrl && cache[file.id]){
        file.dataUrl = cache[file.id];
      }
    });
  });
}

function snapshotState(options = {}){
  refreshGlobalCollections();
  if (window.__inventoryIdentityLocalEvidence && window.__lastLoadedCloudState){
    // Authoritative adoption deliberately preserves raw records. Running those
    // records through UI normalizers here used to invent defaults, discard
    // extension fields and even mutate folder bindings during a baseline read.
    // Compare and save the actual live evidence instead; the writer still runs
    // the firewall, protected-data preflight, CAS and verification checks.
    const source=window.__lastLoadedCloudState;
    const result=cloneStructured(source);
    const live={totalHistory,tasksInterval,tasksAsReq,inventory,cuttingJobs,completedCuttingJobs,orderRequests,garnetCleanings,dailyCutHours,opportunityRollups,weeklyCostReports,receiptTrackerWeeks,maintenanceTasksV2,maintenanceCalendarInstancesV2,maintenanceOccurrencesV2,deletedItems,appConfig,jobFolders,orderRequestTab};
    for(const name of window.__inventoryIdentityDisplayFields||[]){
      if(!["schema","syncMeta","saveMeta","syncProcessLog"].includes(name))live[name]=window[name];
    }
    for(const [name,value]of Object.entries(live)){
      // Missing optional collections stay missing until an action creates data.
      if(Object.prototype.hasOwnProperty.call(source,name)||(Array.isArray(value)?value.length>0:value&&typeof value==="object"&&Object.keys(value).length>0))result[name]=cloneStructured(value);
    }
    for(const [name,loaded,value]of [["dashboardLayout",window.cloudDashboardLayoutLoaded,window.cloudDashboardLayout],["costLayout",window.cloudCostLayoutLoaded,window.cloudCostLayout],["jobLayout",window.cloudJobLayoutLoaded,window.cloudJobLayout]]){
      if(loaded&&(Object.prototype.hasOwnProperty.call(source,name)||Object.keys(value||{}).length))result[name]=cloneStructured(value);
    }
    result.saveMeta={lastSavedAt:new Date().toISOString(),lastSaveStatus:"pending",lastSaveError:"",lastSaveSizeBytes:0};
    result.syncMeta={...source.syncMeta,rev:Math.max(Date.now(),(Number(lastAppliedCloudRevision)||0)+1),updatedAtISO:new Date().toISOString(),updatedBy:getCloudSyncClientId()};
    return result;
  }
  if (!options.skipLocalFileCacheSync){
    const jobFileCache = readJobFileCache();
    syncJobFileCacheFromJobs(cuttingJobs, jobFileCache);
    syncJobFileCacheFromJobs(completedCuttingJobs, jobFileCache);
    writeJobFileCache(jobFileCache);
  }
  const safePumpEff = (typeof window.pumpEff !== "undefined") ? window.pumpEff : null;
  const foldersSnapshot = snapshotSettingsFolders();
  const trashSnapshot = deletedItems.map(entry => ({
    id: entry.id,
    type: entry.type,
    payload: cloneStructured(entry.payload),
    meta: entry.meta && typeof entry.meta === "object" ? { ...entry.meta } : {},
    label: entry.label,
    deletedAt: entry.deletedAt
  }));
  const dashLayoutSource = window.cloudDashboardLayoutLoaded
    ? window.cloudDashboardLayout
    : (window.dashboardLayoutState && window.dashboardLayoutState.layoutById);
  const costLayoutSource = window.cloudCostLayoutLoaded
    ? window.cloudCostLayout
    : (window.costLayoutState && window.costLayoutState.layoutById);
  const jobLayoutSource = window.cloudJobLayoutLoaded
    ? window.cloudJobLayout
    : (window.jobLayoutState && window.jobLayoutState.layoutById);
  const cuttingJobDatabaseSource = (typeof window !== "undefined" && window.cuttingJobDatabase && typeof window.cuttingJobDatabase === "object")
    ? window.cuttingJobDatabase
    : ((typeof window !== "undefined" && window.__lastLoadedCloudState && window.__lastLoadedCloudState.cuttingJobDatabase && typeof window.__lastLoadedCloudState.cuttingJobDatabase === "object")
      ? window.__lastLoadedCloudState.cuttingJobDatabase
      : {});
  const inventoryTransactionsSource = (typeof window !== "undefined" && Array.isArray(window.inventoryTransactions))
    ? window.inventoryTransactions
    : ((typeof window !== "undefined" && window.__lastLoadedCloudState && Array.isArray(window.__lastLoadedCloudState.inventoryTransactions))
      ? window.__lastLoadedCloudState.inventoryTransactions
      : []);
  const result = {
    waterQualityChecks: Array.isArray(window.waterQualityChecks) ? cloneStructured(window.waterQualityChecks) : [],
    schema: window.APP_SCHEMA || APP_SCHEMA,
    totalHistory,
    tasksInterval,
    tasksAsReq,
    inventory,
    inventoryFolders: Array.isArray(window.inventoryFolders) ? window.inventoryFolders.map(folder => ({ ...folder })) : [],
    inventoryMaterials: normalizeInventoryMaterials(window.inventoryMaterials),
    inventoryTransactions: inventoryTransactionsSource.map(entry => (entry && typeof entry === "object" ? { ...entry } : entry)),
    inventorySection: String(window.inventorySection || "items") === "material" ? "material" : "items",
    cuttingJobDatabase: cloneStructured(cuttingJobDatabaseSource) || {},
    cuttingJobs: cloneStructured(cuttingJobs),
    completedCuttingJobs: cloneStructured(completedCuttingJobs),
    orderRequests,
    receiptTrackerWeeks: Array.isArray(window.receiptTrackerWeeks)
      ? window.receiptTrackerWeeks.map(entry => ({ ...entry }))
      : [],
    orderRequestTab,
    garnetCleanings,
    dailyCutHours: Array.isArray(dailyCutHours)
      ? dailyCutHours.map(entry => ({ ...entry }))
      : [],
    opportunityRollups: Array.isArray(window.opportunityRollups)
      ? window.opportunityRollups.map(entry => ({ ...entry }))
      : [],
    weeklyCostReports: Array.isArray(window.weeklyCostReports)
      ? window.weeklyCostReports.map(entry => ({ ...entry }))
      : [],
    maintenanceTasksV2: Array.isArray(maintenanceTasksV2) ? maintenanceTasksV2.map(entry => ({ ...entry })) : [],
    maintenanceCalendarInstancesV2: Array.isArray(maintenanceCalendarInstancesV2) ? maintenanceCalendarInstancesV2.map(entry => ({ ...entry })) : [],
    maintenanceOccurrencesV2: Array.isArray(maintenanceOccurrencesV2) ? maintenanceOccurrencesV2.map(entry => ({ ...entry })) : [],
    saveMeta: {
      lastSavedAt: new Date().toISOString(),
      lastSaveStatus: "pending",
      lastSaveError: "",
      lastSaveSizeBytes: 0
    },
    syncProcessLog: Array.isArray(window.syncProcessLog)
      ? window.syncProcessLog.map(entry => ({ ...entry }))
      : [],
    appConfig: normalizeAppConfig(window.appConfig),
    pumpEff: safePumpEff,
    deletedItems: trashSnapshot,
    settingsFolders: foldersSnapshot,
    folders: cloneFolders(window.settingsFolders),
    jobFolders: snapshotJobFolders(),
    dashboardLayout: cloneStructured(dashLayoutSource) || {},
    costLayout: cloneStructured(costLayoutSource) || {},
    jobLayout: cloneStructured(jobLayoutSource) || {},
    oneDriveJobConfig: (typeof window !== "undefined" && window.oneDriveJobConfig && typeof window.oneDriveJobConfig === "object")
      ? cloneStructured(window.oneDriveJobConfig)
      : null,
    syncMeta: {
      rev: Math.max(Date.now(), (Number(lastAppliedCloudRevision) || 0) + 1),
      updatedAtISO: new Date().toISOString(),
      updatedBy: getCloudSyncClientId()
    }
  };
  return result;
}

function scanAuthoritativeCutFileContent(state, rootPath = "$"){
  const scanner = window.CuttingFileContentFirewall?.scanCuttingFileContent;
  if (typeof scanner !== "function"){
    return { scannedRootPath:rootPath, contaminated:true, blockingFindingCount:1, findings:[{
      path:rootPath, reason:"firewall_unavailable", detectedType:"FirewallAvailability",
      approximateSize:null, sizeUnit:null, parentRootCollection:"$", blocksAuthoritativeSave:true
    }] };
  }
  return scanner(state, { rootPath });
}

const inventoryIdentityRepairAuthorizations=new Map();
// CJD authorizes one exact job-to-trash move, never general array shrinkage.
const cuttingJobDeletionAuthorizations = new Map();
const cuttingJobDeletionProofs = new WeakSet();
const cuttingJobDeletionTransactions = new WeakSet();
let cuttingJobDeletionInProgress = false;
let activeCuttingJobHistoryMutation = null;
const cuttingJobHistoryRestoreAuthorizations = new Map();
const cuttingJobHistoryRestoreProofs = new WeakSet();
const cuttingJobHistoryRestoreTransactions = new WeakSet();

function reportCloudSaveSecondaryError(result, error){
  const warning = `Persistence result retained after reporting failed: ${String(error?.message || error)}`;
  try { console.warn(warning, error); } catch (_loggingError){ /* Preserve the known write classification even if logging fails. */ }
  return { ...result, warnings:[...(result?.warnings || []), warning] };
}

function cuttingJobSaveIsIndeterminate(result){
  return !result || result.indeterminate === true || result.stateWriteCompleted === true
    || (result.stateWriteAttempted === true && result.definiteFailure !== true && result.saved !== true);
}

function requireCuttingJobCloudVerification(result){
  const uncertain = { ...result, saved:false, indeterminate:true,
    error:"Completion is uncertain. Reload authoritative cloud state to verify before retrying." };
  window.__lastIndeterminateSave = uncertain;
  return reportCuttingJobRecovery(uncertain);
}

function reportCuttingJobRecovery(result){
  window.__autosaveDisabled = true; window.__recoveryInspectMode = true;
  try { renderRecoveryDiagnosticsPanel(); } catch (error){ return reportCloudSaveSecondaryError(result, error); }
  return result;
}

function validateCuttingJobHistoryRestoreSave(remote, pending, proof){
  if (!proof) return { valid:true };
  if (!cuttingJobHistoryRestoreProofs.has(proof) || Date.now() > proof.expiresAt
    || remote?.syncMeta?.rev !== proof.expectedRevision
    || cuttingJobDeletionProtectedKey(remote) !== proof.sourceKey
    || cuttingJobDeletionProtectedKey(pending) !== proof.pendingKey) return { valid:false, error:"History restoration source, result, or revision changed; nothing was authorized." };
  return { valid:true };
}

function cuttingJobHistoryBusinessKey(snapshot){
  const state = { ...snapshot };
  delete state.syncMeta; delete state.saveMeta; delete state.syncProcessLog;
  return stableStringifyForIntegrity(state);
}

function recordCuttingJobHistorySnapshot(snapshot){
  const json = JSON.stringify(snapshot);
  if (currentSnapshotJSON && cuttingJobHistoryBusinessKey(JSON.parse(currentSnapshotJSON)) === cuttingJobHistoryBusinessKey(snapshot)) currentSnapshotJSON = json;
  else captureHistoryState(json);
}

function beginCuttingJobHistoryMutation(mutation){
  mutation.historySnapshots = [];
  mutation.stagedSnapshot = cloneStructured(snapshotState({ skipLocalFileCacheSync:true }));
  activeCuttingJobHistoryMutation = mutation;
}

function reconcileCuttingJobHistorySnapshot(snapshot, mutation){
  const state = cloneStructured(snapshot), jobs = state[mutation.collection];
  const orderOwned = stableStringifyForIntegrity(jobs.map(job => String(job?.id))) === stableStringifyForIntegrity(mutation.stagedSnapshot[mutation.collection].map(job => String(job?.id)));
  const matches = jobs.filter(job => String(job?.id) === mutation.id);
  if (mutation.restoring){
    if (matches.length !== 1 || stableStringifyForIntegrity(matches[0]) !== mutation.restoredKey) return null;
    jobs.splice(jobs.indexOf(matches[0]), 1);
    if (state.deletedItems.some(entry => entry.id === mutation.trash.id)) return null;
    state.deletedItems.splice(Math.min(mutation.trashIndex??0,state.deletedItems.length),0,cloneStructured(mutation.trash));
  } else {
    if (matches.length) return null;
    jobs.splice(Math.min(mutation.before.findIndex(job => String(job?.id) === mutation.id), jobs.length), 0, cloneStructured(mutation.job));
    const index = state.deletedItems.findIndex(entry => entry.id === mutation.trash.id);
    if (index < 0 || stableStringifyForIntegrity(state.deletedItems[index]) !== mutation.trashKey) return null;
    state.deletedItems.splice(index, 1);
  }
  for (const change of mutation.priorities){
    const job = jobs.find(entry => String(entry?.id) === String(change.job.id));
    if (job && job.priority === change.after){
      if (change.had) job.priority = change.before;
      else delete job.priority;
    }
  }
  const beforeIds = mutation.before.map(job => String(job?.id));
  if (orderOwned && jobs.length === beforeIds.length && jobs.every(job => beforeIds.includes(String(job?.id)))){
    const byId = new Map(jobs.map(job => [String(job?.id), job]));
    state[mutation.collection] = beforeIds.map(id => byId.get(id));
  }
  return state;
}

function finishCuttingJobHistoryMutation(mutation, confirmed, replay = false){
  if (activeCuttingJobHistoryMutation === mutation) activeCuttingJobHistoryMutation = null;
  if (confirmed && replay) return { historyBaseline:mutation.stagedSnapshot, historySnapshots:mutation.historySnapshots };
  if (confirmed) recordCuttingJobHistorySnapshot(mutation.stagedSnapshot);
  for (const snapshot of mutation.historySnapshots){
    const state = confirmed ? snapshot : reconcileCuttingJobHistorySnapshot(snapshot, mutation);
    if (state) recordCuttingJobHistorySnapshot(state);
  }
  recordCuttingJobHistorySnapshot(snapshotState({ skipLocalFileCacheSync:true }));
  return {};
}

function cuttingJobDeletionFailure(error){
  return { saved:false, blocked:true, definiteFailure:true, indeterminate:false, stateWriteAttempted:false,
    stateWriteCompleted:false, errorCode:"cutting_job_deletion_rejected", error };
}

function saveCloudNowForHistory(saveOptions = {}){
  const priorSuppression = suppressHistory;
  try {
    // Suppress only this flush's synchronous capture, never concurrent edits
    // captured while the queued persistence is being awaited.
    suppressHistory = true;
    return saveCloudNow(saveOptions);
  } finally { suppressHistory = priorSuppression; }
}

function cuttingJobDeletionProtectedKey(state){
  const keys = Array.from(new Set(PROTECTED_FIELD_REGISTRY.map(entry => entry.path.split(".")[0]).concat("deletedItems"))).sort();
  return stableStringifyForIntegrity(keys.map(key => [key, Object.prototype.hasOwnProperty.call(state || {}, key), state?.[key]]));
}

function cuttingJobDeletionArray(source, collection, id){
  const remaining = source.filter(job => String(job?.id) !== id).map(job => cloneStructured(job));
  if (collection === "cuttingJobs"){
    // Same stable priority sort and contiguous priorities as the Jobs table.
    const priority = job => Number.isFinite(Number(job?.priority)) && Number(job.priority) > 0 ? Math.max(1, Math.floor(Number(job.priority))) : 1;
    remaining.sort((a, b) => priority(a) - priority(b));
    remaining.forEach((job, index) => { job.priority = index + 1; });
  }
  return remaining;
}

function validateCuttingJobDeletionSave(remote, pending, proof = null){
  const collections = ["cuttingJobs", "completedCuttingJobs"];
  if (!proof){
    // Completion retains the stable ID in completed history. Ordinary record
    // loss, even below the count thresholds, must not masquerade as deletion.
    const counts = state => Object.fromEntries(collections.map(key => {
      const result = new Map();
      for (const job of (Array.isArray(state?.[key]) ? state[key] : [])){
        const id = String(job?.id); result.set(id, (result.get(id) || 0) + 1);
      }
      return [key, result];
    }));
    const prior = counts(remote), next = counts(pending);
    const lost = collections.some(key => Array.from(prior[key]).some(([id, count]) => {
      const completedTransfer = key === "cuttingJobs" ? Math.max(0, (next.completedCuttingJobs.get(id) || 0) - (prior.completedCuttingJobs.get(id) || 0)) : 0;
      return (next[key].get(id) || 0) + completedTransfer < count;
    }));
    return lost ? { valid:false, error:"Cutting-job loss requires an exact job-to-trash authorization." } : { valid:true };
  }
  if (!cuttingJobDeletionProofs.has(proof) || Date.now() > proof.expiresAt) return { valid:false, error:"Cutting-job deletion authorization is invalid or expired." };
  if (remote?.syncMeta?.rev !== proof.expectedRevision) return { valid:false, error:"Cutting-job deletion revision changed; reload before retrying." };
  if (cuttingJobDeletionProtectedKey(remote) !== proof.sourceKey) return { valid:false, error:"Cutting-job deletion source or unrelated protected data changed." };
  if (cuttingJobDeletionProtectedKey(pending) !== proof.pendingKey) return { valid:false, error:"Cutting-job deletion result or trash preservation changed." };
  const matches = collections.flatMap(key => (Array.isArray(remote?.[key]) ? remote[key] : []).filter(job => String(job?.id) === proof.id).map(job => ({ key, job })));
  if (matches.length !== 1 || matches[0].key !== proof.collection || stableStringifyForIntegrity(matches[0].job) !== proof.payloadKey) return { valid:false, error:"Cutting-job deletion identity or payload is ambiguous or changed." };
  if (!Array.isArray(remote.deletedItems) || !Array.isArray(pending.deletedItems)) return { valid:false, error:"Cutting-job deletion requires authoritative trash." };
  const entries = pending.deletedItems.filter(entry => entry?.id === proof.trash.id);
  if (entries.length !== 1 || stableStringifyForIntegrity(entries[0]) !== stableStringifyForIntegrity(proof.trash)
    || entries[0].type !== (proof.collection === "cuttingJobs" ? "job" : "completed-job")
    || stableStringifyForIntegrity(entries[0].payload) !== proof.payloadKey) return { valid:false, error:"The exact deleted job is not preserved in matching trash." };
  const expected = { ...remote, [proof.collection]:cuttingJobDeletionArray(remote[proof.collection], proof.collection, proof.id), deletedItems:[proof.trash, ...remote.deletedItems] };
  if (remote.deletedItems.some(entry => entry?.id === proof.trash.id) || cuttingJobDeletionProtectedKey(expected) !== cuttingJobDeletionProtectedKey(pending)) return { valid:false, error:"Only one job and its bounded priority changes may move into new trash." };
  return { valid:true };
}

function authorizeCuttingJobDeletion(before, pending, collection, id, trash, expectedRevision){
  if (!["cuttingJobs", "completedCuttingJobs"].includes(collection) || !id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) return { authorized:false, error:"Invalid cutting-job deletion identity or revision." };
  const source = before?.[collection];
  const matches = Array.isArray(source) ? source.filter(job => String(job?.id) === id) : [];
  if (matches.length !== 1) return { authorized:false, error:"Select one unambiguous cutting job." };
  const proof = Object.freeze({ collection, id, expectedRevision, sourceKey:cuttingJobDeletionProtectedKey(before),
    pendingKey:cuttingJobDeletionProtectedKey(pending), payloadKey:stableStringifyForIntegrity(matches[0]),
    trash:cloneStructured(trash), expiresAt:Date.now() + 60000 });
  cuttingJobDeletionProofs.add(proof);
  const checked = validateCuttingJobDeletionSave(before, pending, proof);
  if (!checked.valid){ cuttingJobDeletionProofs.delete(proof); return { authorized:false, error:checked.error }; }
  const token = genId("cutting_job_deletion");
  cuttingJobDeletionAuthorizations.set(token, proof);
  return { authorized:true, token };
}

function consumeCuttingJobDeletionAuthorization(token, pending, expectedRevision){
  const proof = cuttingJobDeletionAuthorizations.get(token);
  cuttingJobDeletionAuthorizations.delete(token);
  if (!proof || proof.expectedRevision !== expectedRevision || Date.now() > proof.expiresAt
    || cuttingJobDeletionProtectedKey(pending) !== proof.pendingKey) return { authorized:false, error:"Cutting-job deletion authorization is missing, stale, altered, or already used." };
  return { authorized:true, proof };
}

function cuttingJobDeletionSafetyBaseline(state, pending, proof){
  // Called only after exact proof validation; all other guard inputs stay intact.
  return proof && state ? { ...state, [proof.collection]:pending[proof.collection] } : state;
}

function rollbackCuttingJobDeletion(mutation){
  const { collection, id, job, before, staged, trash, priorities } = mutation;
  const current = window[collection];
  const allJobs = [...(window.cuttingJobs || []), ...(window.completedCuttingJobs || [])];
  if (current !== staged || allJobs.some(entry => String(entry?.id) === id)) return false;
  const stagedIds = cuttingJobDeletionArray(before, collection, id).map(entry => String(entry?.id));
  const orderOwned = stableStringifyForIntegrity(current.map(entry => String(entry?.id))) === stableStringifyForIntegrity(stagedIds);
  for (const change of priorities){
    if (current.includes(change.job) && change.job.priority === change.after){
      if (change.had) change.job.priority = change.before;
      else delete change.job.priority;
    }
  }
  if (orderOwned){
    const byId = new Map(current.map(entry => [String(entry?.id), entry]));
    current.splice(0, current.length, ...before.map(entry => String(entry?.id) === id ? job : byId.get(String(entry?.id))));
  } else {
    const originalIndex = before.findIndex(entry => String(entry?.id) === id);
    current.splice(Math.min(originalIndex, current.length), 0, job);
  }
  const trashIndex = window.deletedItems?.findIndex(entry => entry === trash);
  if (trashIndex >= 0 && stableStringifyForIntegrity(window.deletedItems[trashIndex]) === mutation.trashKey) window.deletedItems.splice(trashIndex, 1);
  else return false;
  refreshGlobalCollections();
  // Replace this operation's rejected staged backup using the existing helper.
  persistLocalStateBackup(snapshotState({ skipLocalFileCacheSync:true }));
  return true;
}

async function deleteCuttingJob(collection, jobId, historyTarget = null){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("deleting");
  try {
  if (cuttingJobDeletionInProgress) return cuttingJobDeletionFailure("Another cutting-job deletion is still saving.");
  if (!["cuttingJobs", "completedCuttingJobs"].includes(collection) || jobId == null || String(jobId) === "") return cuttingJobDeletionFailure("Select a valid cutting job.");
  if (!canWriteCloud("cutting-job deletion") || !FB.ready || !FB.user || isVercelPreviewRuntime()) return cuttingJobDeletionFailure("Cloud writes are unavailable; the cutting job was not removed.");
  const id = String(jobId);
  const matches = [...(window.cuttingJobs || []), ...(window.completedCuttingJobs || [])].filter(job => String(job?.id) === id);
  if (matches.length !== 1 || !(window[collection] || []).includes(matches[0])) return cuttingJobDeletionFailure("Select one unambiguous cutting job; duplicate or missing IDs cannot be deleted.");
  const job = matches[0];
  const originalPayloadKey = stableStringifyForIntegrity(job);
  if (!historyTarget && (typeof window.confirm !== "function" || !window.confirm(`Remove cutting job "${String(job.name || id)}"? It will be placed in Trash and can be restored for 30 days.`))) return { saved:false, cancelled:true };
  cuttingJobDeletionInProgress = true;
  let mutation = null, token = null, writeOutcome = null;
  try {
    // Finish earlier saves before binding this operation to one cloud revision.
    if (hasPendingLocalChanges){
      const settled = await (historyTarget ? saveCloudNowForHistory({firebaseOperationToken:firebaseOperation?.token}) : saveCloudNow({firebaseOperationToken:firebaseOperation?.token}));
      if (!settled?.saved || !settled.stateWriteCompleted) return cuttingJobDeletionFailure("Existing changes could not be confirmed; the cutting job was not removed.");
    } else await cloudSaveQueue;
    if (!canWriteCloud("cutting-job deletion")) return cuttingJobDeletionFailure("Cloud writes are blocked; the cutting job was not removed.");
    refreshGlobalCollections();
    const before = compactStateForStorage(snapshotState({ skipLocalFileCacheSync:true }));
    const expectedRevision = window.__loadedCloudRevisionForSaveGuard;
    before.syncMeta = { ...before.syncMeta, rev:expectedRevision };
    if (stableStringifyForIntegrity(job) !== originalPayloadKey || cuttingJobDeletionProtectedKey(before) !== cuttingJobDeletionProtectedKey(window.__lastLoadedCloudState)) return cuttingJobDeletionFailure("The job or protected state changed; save/reload and review before deleting.");
    const type = collection === "cuttingJobs" ? "job" : "completed-job";
    // Preserve existing trash verbatim; addDeletedItem also purges/schedules a
    // separate save, so this bounded operation stages the same schema itself.
    const trash = historyTarget ? cloneStructured(historyTarget.deletedItems?.[0])
      : { id:genId(`trash_${type}`), type, payload:cloneStructured(job), meta:{}, label:buildTrashLabel(type, job, {}), deletedAt:new Date().toISOString() };
    if (!trash || !Number.isFinite(Date.parse(trash.deletedAt)) || Date.now() - Date.parse(trash.deletedAt) > 30 * 24 * 60 * 60 * 1000) return cuttingJobDeletionFailure("History deletion requires a recoverable matching trash record.");
    const next = historyTarget || { ...before, [collection]:cuttingJobDeletionArray(before[collection], collection, id), deletedItems:[trash, ...before.deletedItems] };
    const authorization = authorizeCuttingJobDeletion(before, next, collection, id, trash, expectedRevision);
    if (!authorization.authorized) return cuttingJobDeletionFailure(authorization.error);
    token = authorization.token;
    const originals = new Map(window[collection].map(entry => [String(entry?.id), entry]));
    const priorities = [];
    const staged = next[collection].map(entry => {
      const live = originals.get(String(entry?.id));
      if (collection === "cuttingJobs"){
        priorities.push({ job:live, had:Object.prototype.hasOwnProperty.call(live, "priority"), before:live.priority, after:entry.priority });
        live.priority = entry.priority;
      }
      return live;
    });
    mutation = { collection, id, job, before:before[collection], staged, trash, priorities, trashKey:stableStringifyForIntegrity(trash) };
    window[collection] = staged;
    window.deletedItems.unshift(trash);
    refreshGlobalCollections();
    beginCuttingJobHistoryMutation(mutation);
    let result;
    try { result = await saveCloudNow({ firebaseOperationToken:firebaseOperation?.token, expectedRevision, cuttingJobDeletionToken:token }); }
    catch (error){ result = { saved:false, indeterminate:true, error:String(error?.message || error) }; }
    writeOutcome = result;
    if (result?.saved === true && result.stateWriteCompleted === true){
      return { ...result, ...finishCuttingJobHistoryMutation(mutation, true, Boolean(historyTarget)) };
    }
    if (cuttingJobSaveIsIndeterminate(result)) return requireCuttingJobCloudVerification({ ...result, historySnapshots:mutation.historySnapshots });
    const rolledBack = rollbackCuttingJobDeletion(mutation);
    if (rolledBack) finishCuttingJobHistoryMutation(mutation, false);
    const failed = { ...result, saved:false, rolledBack, error:rolledBack ? `Job was not deleted: ${result.error || "cloud save failed"}` : "Deletion failed and local state changed. Reload authoritative cloud state before retrying." };
    return rolledBack ? failed : reportCuttingJobRecovery(failed);
  } catch (error){
    if (writeOutcome?.saved && writeOutcome.stateWriteCompleted) return reportCloudSaveSecondaryError(writeOutcome, error);
    if (writeOutcome && cuttingJobSaveIsIndeterminate(writeOutcome)) return requireCuttingJobCloudVerification(reportCloudSaveSecondaryError(writeOutcome, error));
    const rolledBack = !mutation || rollbackCuttingJobDeletion(mutation);
    if (mutation && rolledBack) finishCuttingJobHistoryMutation(mutation, false);
    const failed = { ...cuttingJobDeletionFailure(String(error?.message || error)), rolledBack };
    return rolledBack ? failed : reportCuttingJobRecovery(failed);
  } finally {
    if (activeCuttingJobHistoryMutation === mutation) activeCuttingJobHistoryMutation = null;
    if (token) cuttingJobDeletionAuthorizations.delete(token);
    cuttingJobDeletionInProgress = false;
  }
  } finally { firebaseOperation?.release(); }
}
window.deleteCuttingJob = deleteCuttingJob;

function rollbackCuttingJobHistoryRestore(mutation){
  const current = window[mutation.collection];
  if (current !== mutation.staged || window.deletedItems !== mutation.trashArray
    || !current.includes(mutation.job) || stableStringifyForIntegrity(mutation.job) !== mutation.restoredKey
    || window.deletedItems.some(entry => entry.id === mutation.trash.id)) return false;
  const orderOwned = stableStringifyForIntegrity(current.map(job => String(job?.id))) === stableStringifyForIntegrity(mutation.stagedSnapshot[mutation.collection].map(job => String(job?.id)));
  current.splice(current.indexOf(mutation.job), 1);
  for (const change of mutation.priorities){
    if (current.includes(change.job) && change.job.priority === change.after){
      if (change.had) change.job.priority = change.before;
      else delete change.job.priority;
    }
  }
  if (orderOwned){
    const byId = new Map(current.map(job => [String(job?.id), job]));
    current.splice(0, current.length, ...mutation.before.map(job => byId.get(String(job?.id))));
  }
  window.deletedItems.splice(Math.min(mutation.trashIndex??0,window.deletedItems.length),0,mutation.trash);
  refreshGlobalCollections();
  persistLocalStateBackup(snapshotState({ skipLocalFileCacheSync:true }));
  return true;
}

async function restoreCuttingJobHistory(collection, id, target, archiveId = null, expectedArchiveKey = null){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("updating");
  try {
  if (cuttingJobDeletionInProgress || !canWriteCloud("cutting-job history restoration")) return cuttingJobDeletionFailure("Another operation or recovery review prevents history restoration.");
  cuttingJobDeletionInProgress = true;
  let mutation = null, writeOutcome = null, token = null;
  try {
    if (hasPendingLocalChanges){
      const settled = await saveCloudNowForHistory({firebaseOperationToken:firebaseOperation?.token});
      if (!settled?.saved || !settled.stateWriteCompleted) return cuttingJobDeletionFailure("Existing changes could not be confirmed before history restoration.");
    } else await cloudSaveQueue;
    if (!canWriteCloud("cutting-job history restoration")) return cuttingJobDeletionFailure("Cloud writes are blocked.");
    const before = compactStateForStorage(snapshotState({ skipLocalFileCacheSync:true }));
    const archiveIndex=archiveId===null?0:before.deletedItems?.findIndex(entry=>String(entry?.id)===archiveId);
    const archive=before.deletedItems?.[archiveIndex];
    if(archiveId!==null){
      if(!["cuttingJobs","completedCuttingJobs"].includes(collection)||!archive||before.deletedItems.filter(entry=>String(entry?.id)===archiveId).length!==1
        ||stableStringifyForIntegrity(archive)!==expectedArchiveKey||!Number.isFinite(Date.parse(archive.deletedAt))
        ||Date.now()-Date.parse(archive.deletedAt)>30*24*60*60*1000)return cuttingJobDeletionFailure("The selected job archive is missing, changed, ambiguous or expired.");
      if(!archive.payload||typeof archive.payload!=="object"||Array.isArray(archive.payload)||archive.payload.id==null||!String(archive.payload.id).trim()||String(archive.payload.id)!==id)return cuttingJobDeletionFailure("The archived job identity is invalid.");
      const payload=cloneStructured(archive.payload),others=[...before.cuttingJobs,...before.completedCuttingJobs];
      if(payload?.cutNumber&&others.some(job=>job?.cutNumber===payload.cutNumber))return cuttingJobDeletionFailure("The archived cut number is now in use. Review chronology before restoring.");
      const restored=before[collection].map(cloneStructured);
      const priority=Number(payload?.priority),position=collection==="cuttingJobs"&&Number.isFinite(priority)&&priority>0?Math.min(restored.length,Math.max(0,Math.floor(priority)-1)):restored.length;
      restored.splice(position,0,payload);
      if(collection==="cuttingJobs")restored.forEach((job,index)=>{if(index!==position)job.priority=index+1;});
      target={...before,[collection]:restored,deletedItems:before.deletedItems.filter((_,index)=>index!==archiveIndex)};
    }
    const restored = target[collection].filter(job => String(job?.id) === id);
    const existing = [...before.cuttingJobs, ...before.completedCuttingJobs].filter(job => String(job?.id) === id);
    if (existing.length || restored.length !== 1 || !archive || archive.type !== (collection === "cuttingJobs" ? "job" : "completed-job")
      || stableStringifyForIntegrity(archive.payload) !== stableStringifyForIntegrity(restored[0])
      || cuttingJobDeletionProtectedKey(before) !== cuttingJobDeletionProtectedKey(window.__lastLoadedCloudState)) return cuttingJobDeletionFailure("History restoration does not match one exact archived job and the current cloud baseline.");
    const inverse = { ...target, [collection]:cuttingJobDeletionArray(target[collection], collection, id), deletedItems:[...target.deletedItems.slice(0,archiveIndex),archive,...target.deletedItems.slice(archiveIndex)] };
    if (cuttingJobDeletionProtectedKey(inverse) !== cuttingJobDeletionProtectedKey(before)) return cuttingJobDeletionFailure("History restoration would change unrelated protected data.");
    const expectedRevision = window.__loadedCloudRevisionForSaveGuard;
    const proof = Object.freeze({ expectedRevision, sourceKey:cuttingJobDeletionProtectedKey(before), pendingKey:cuttingJobDeletionProtectedKey(target), expiresAt:Date.now() + 60000 });
    cuttingJobHistoryRestoreProofs.add(proof);
    token = genId("cutting_job_history_restore");
    cuttingJobHistoryRestoreAuthorizations.set(token, proof);
    const originals = new Map(window[collection].map(job => [String(job?.id), job]));
    const job = cloneStructured(archive.payload), priorities = [];
    const staged = target[collection].map(entry => {
      if (String(entry?.id) === id) return job;
      const live = originals.get(String(entry?.id));
      if (collection === "cuttingJobs"){
        priorities.push({ job:live, had:Object.prototype.hasOwnProperty.call(live, "priority"), before:live.priority, after:entry.priority });
        if (Object.prototype.hasOwnProperty.call(entry, "priority")) live.priority = entry.priority;
        else delete live.priority;
      }
      return live;
    });
    mutation = { restoring:true, collection, id, job, restoredKey:stableStringifyForIntegrity(job), before:before[collection], staged,
      trash:window.deletedItems[archiveIndex], trashIndex:archiveIndex, trashArray:window.deletedItems, priorities };
    window[collection] = staged; window.deletedItems.splice(archiveIndex,1); refreshGlobalCollections();
    beginCuttingJobHistoryMutation(mutation);
    const saving = saveCloudNowForHistory({ firebaseOperationToken:firebaseOperation?.token, expectedRevision, cuttingJobHistoryRestoreToken:token });
    try { writeOutcome = await saving; }
    catch (error){ writeOutcome = { saved:false, indeterminate:true, error:String(error?.message || error) }; }
    if (writeOutcome?.saved && writeOutcome.stateWriteCompleted) return { ...writeOutcome, ...finishCuttingJobHistoryMutation(mutation, true, true) };
    if (cuttingJobSaveIsIndeterminate(writeOutcome)) return requireCuttingJobCloudVerification({ ...writeOutcome, historySnapshots:mutation.historySnapshots });
    const rolledBack = rollbackCuttingJobHistoryRestore(mutation);
    if (rolledBack) finishCuttingJobHistoryMutation(mutation, false);
    const failed = { ...writeOutcome, saved:false, rolledBack, error:"History restoration was not confirmed; the owned restoration was rolled back or retained for recovery review." };
    return rolledBack ? failed : reportCuttingJobRecovery(failed);
  } catch (error){
    if (writeOutcome?.saved && writeOutcome.stateWriteCompleted) return reportCloudSaveSecondaryError(writeOutcome, error);
    if (writeOutcome && cuttingJobSaveIsIndeterminate(writeOutcome)) return requireCuttingJobCloudVerification(reportCloudSaveSecondaryError(writeOutcome, error));
    const rolledBack = !mutation || rollbackCuttingJobHistoryRestore(mutation);
    if (mutation && rolledBack) finishCuttingJobHistoryMutation(mutation, false);
    const failed = { ...cuttingJobDeletionFailure(String(error?.message || error)), rolledBack };
    return rolledBack ? failed : reportCuttingJobRecovery(failed);
  } finally {
    if (token) cuttingJobHistoryRestoreAuthorizations.delete(token);
    if (activeCuttingJobHistoryMutation === mutation) activeCuttingJobHistoryMutation = null;
    cuttingJobDeletionInProgress = false;
  }
  } finally { firebaseOperation?.release(); }
}
async function writeReviewedGlobalIdentityRepair(next,{source,expectedRevision}){
  const api=window.OMAXGlobalIdentityRepair,plan=api.preview(source);
  if(window.__lastIndeterminateSave||window.__globalIdentityVerificationPending||window.__lastImportVerificationError||window.__lastInventoryIdentityRepairError)throw Error("Unresolved write verification blocks identity repair.");
  if(plan.blockers.length||plan.sourceRevision!==expectedRevision||stableStringify(api.repairedState(source,plan))!==stableStringify(next))throw Error("Exact global identity repair authorization was rejected.");
  const integrity=checkAuthoritativeIdentityIntegrity(next);
  if(!integrity.valid)throw Error("Proposed global repair fails the central integrity/protected gate: "+integrity.blockers.join(" "));
  const token=Symbol("reviewed global identity repair");
  inventoryIdentityRepairAuthorizations.set(token,{sourceKey:stableStringify(source),pendingKey:stableStringify(next),expectedRevision});
  try{return await writeAuthoritativeStateSnapshot(next,{merge:true},{expectedRevision,inventoryIdentityRepairToken:token});}
  finally{inventoryIdentityRepairAuthorizations.delete(token);}
}
async function writeReviewedInventoryIdentityRepair(next,{source,expectedRevision}){
  const api=window.OMAXInventoryIdentityRepair,plan=api.preview(source);
  if(plan.blockers.length||plan.sourceRevision!==expectedRevision||stableStringify(api.repairedState(source,plan))!==stableStringify(next))throw Error("Exact inventory repair authorization was rejected.");
  if(window.OMAXGlobalIdentityRepair&&!window.OMAXGlobalIdentityRepair.integrity(next).valid)throw Error("Inventory-only repair cannot bypass unresolved global identities. Review the combined global plan.");
  const token=Symbol("reviewed inventory identity repair");
  inventoryIdentityRepairAuthorizations.set(token,{sourceKey:stableStringify(source),pendingKey:stableStringify(next),expectedRevision});
  try{return await writeAuthoritativeStateSnapshot(next,{merge:true},{expectedRevision,inventoryIdentityRepairToken:token});}
  finally{inventoryIdentityRepairAuthorizations.delete(token);}
}

async function writeAuthoritativeStateSnapshot(state, setOptions = { merge:true }, options = {}){
  const shardedBackend=authoritativeBackendMode==="sharded";
  if(shardedBackend && !MCAP_SHARDED_WRITES_ACTIVE)
    return {saved:false,blocked:true,definiteFailure:true,indeterminate:false,
      stateWriteAttempted:false,stateWriteCompleted:false,
      errorCode:"storage_writes_not_activated",
      error:"Storage authority is read-only while full migration integration is under review."};
  const target=options.authoritativeTarget;
  if(target&&!cuttingJobSaveTargetIsCurrent(target))return {saved:false,blocked:true,definiteFailure:true,stateWriteAttempted:false,stateWriteCompleted:false,error:"Cutting-job workspace/backend changed before the transaction."};
  const identityProof=inventoryIdentityRepairAuthorizations.get(options.inventoryIdentityRepairToken);
  const identityAuthorized=identityProof&&FB.ready&&FB.user&&window.__cloudLoadAttemptComplete&&window.__initialAdoptComplete&&!window.__localBackupOnlyMode
    &&options.expectedRevision===identityProof.expectedRevision&&stableStringify(state)===identityProof.pendingKey;
  if (!identityAuthorized && !canWriteCloud(options.inventoryDeletionProof ? "inventory archive transfer" : options.maintenanceCalendarCancellation ? "maintenance calendar cancellation" : options.maintenanceTaskDeletionProof ? "maintenance task deletion" : options.waterQualityMutation ? "water quality commit" : options.pumpLogMutation ? "pump log commit" : options.pumpBaselineMutation ? "pump baseline commit" : "authoritative transaction")) return { saved:false, blocked:true, definiteFailure:true, indeterminate:false, stateWriteAttempted:false, stateWriteCompleted:false, error:"Cloud writes are currently blocked." };
  const deletionProof = options.cuttingJobDeletionProof;
  if (deletionProof){
    if (!cuttingJobDeletionProofs.has(deletionProof) || cuttingJobDeletionTransactions.has(deletionProof)) return cuttingJobDeletionFailure("Cutting-job deletion transaction authorization is invalid or already used.");
    cuttingJobDeletionTransactions.add(deletionProof);
  }
  const historyRestoreProof = options.cuttingJobHistoryRestoreProof;
  if (historyRestoreProof){
    if (!cuttingJobHistoryRestoreProofs.has(historyRestoreProof) || cuttingJobHistoryRestoreTransactions.has(historyRestoreProof)) return cuttingJobDeletionFailure("History restoration transaction proof is invalid or already used.");
    cuttingJobHistoryRestoreTransactions.add(historyRestoreProof);
  }
  const writer = shardedBackend ? window.OMAXShardedCommit?.save : window.OMAXAtomicPersistence?.save;
  if (typeof writer !== "function" || !window.CuttingFileContentFirewall){
    return { saved:false, blocked:true, definiteFailure:true, indeterminate:false, error:"Cutting-file content firewall is unavailable.", errorCode:"cutting_file_firewall_unavailable", stateWriteAttempted:false, stateWriteCompleted:false, findings:scanAuthoritativeCutFileContent(state).findings };
  }
  const expectedRevision = options.expectedRevision ?? Number(window.__loadedCloudRevisionForSaveGuard || 0);
  const loadedState = window.__lastLoadedCloudState;
  const totalHistoryBaseline = loadedState?.syncMeta?.rev === expectedRevision && Array.isArray(loadedState.totalHistory)
    ? loadedState.totalHistory.map(entry => ({ ...entry })) : null;
  // Same protected mutation prepare() / data-loss guards for both backends.
  // Storage coordinator handles immutable upload + independent readback +
  // atomic CAS of stateIndexV1; it never writes the old monolithic state.
  const shardedArgs = shardedBackend ? {
    app:FB.app,reader:window.OMAXShardedReadback,
    stager:window.OMAXWorkingShards,sharder:window.OMAXShardedState,
    working:window.OMAXWorkingStorage,cryptoApi:crypto,
    fetchImpl:fetch.bind(window),
    newId:()=>crypto.randomUUID().replace(/-/g,"_"),
    now:()=>new Date().toISOString()
  } : {};
  const result = await writer({ ...shardedArgs,db:target?.db||FB.db,
    docRef:target?.docRef||FB.docRef, state, setOptions,
    expectedRevision,
    clientId:getCloudSyncClientId(), scan:scanAuthoritativeCutFileContent,
    prepare:(pending, remote)=>{
      if(target&&!cuttingJobSaveTargetIsCurrent(target))throw Object.assign(Error("Cutting-job workspace/backend changed during the transaction."),{definite:true,code:"chronology_target_changed"});
      if (options.validateSourceState && options.validateSourceState(JSON.parse(JSON.stringify(remote))) !== true){
        throw Object.assign(new Error("Mutation source or local evidence changed."), { definite:true, code:"mutation_source_changed" });
      }
      if(identityAuthorized){
        if(stableStringify(remote)!==identityProof.sourceKey||stableStringify(pending)!==identityProof.pendingKey)throw Object.assign(new Error("Inventory repair source or exact authorized changes no longer match."),{definite:true,code:"inventory_repair_conflict"});
        if(!shardedBackend&&estimatePayloadBytes(pending)>=FIRESTORE_BLOCK_BYTES)throw Object.assign(new Error("Inventory repair payload is too large."),{definite:true,code:"payload_too_large"});
        return pending;
      }
      const proof = options.repairProof;
      const deletionCheck = validateCuttingJobDeletionSave(remote, pending, deletionProof);
      if (!deletionCheck.valid) throw Object.assign(new Error(deletionCheck.error), { definite:true, code:"cutting_job_deletion_rejected" });
      const historyRestoreCheck = validateCuttingJobHistoryRestoreSave(remote, pending, historyRestoreProof);
      if (!historyRestoreCheck.valid) throw Object.assign(new Error(historyRestoreCheck.error), { definite:true, code:"cutting_job_history_restore_rejected" });
      if (proof && !validateMaintenanceV2RepairRemoteBaseline(proof, remote)) throw Object.assign(new Error("Latest V2 state no longer matches the authorized repair baseline."), { definite:true, code:"repair_conflict" });
      // A confirmed completion is a transfer of one intact stable identity,
      // not a reduction of protected business data. Validate the exact prepared
      // result before projecting that transfer into the guard baselines. All
      // unrelated fields and guards remain unchanged, including job-to-trash.
      const completionId=options.cuttingJobCompletionId;
      const completionSafetyBaseline=baseline=>{
        if(!completionId||!baseline)return baseline;
        const active=baseline.cuttingJobs||[],completed=baseline.completedCuttingJobs||[];
        const matches=active.filter(job=>job.id===completionId);
        if(matches.length!==1||completed.some(job=>job.id===completionId))return baseline;
        return {...baseline,cuttingJobs:active.filter(job=>job.id!==completionId),completedCuttingJobs:[...completed,matches[0]]};
      };
      if(completionId){
        const prior=(remote.cuttingJobs||[]).filter(job=>job.id===completionId),after=(pending.completedCuttingJobs||[]).filter(job=>job.id===completionId);
        const derived=new Set(["completedAtISO","actualHours","efficiency","priority","cutNumber","cutDateISO","cutOrderWithinDay","cutChronologyHistory","notes","material","materialCost","materialQty","chargeRate"]);
        const preserved=prior.length===1&&after.length===1&&Object.keys(prior[0]).filter(key=>!derived.has(key)).every(key=>stableStringify(prior[0][key])===stableStringify(after[0][key]));
        if(!preserved||(remote.completedCuttingJobs||[]).some(job=>job.id===completionId)||(pending.cuttingJobs||[]).some(job=>job.id===completionId)
          ||pending.cuttingJobs.length!==remote.cuttingJobs.length-1||pending.completedCuttingJobs.length!==remote.completedCuttingJobs.length+1
          ||!window.CuttingJobDateEditing?.dateKey(after[0]?.completedAtISO)||typeof options.validatePreparedState!=="function"||options.validatePreparedState(JSON.parse(JSON.stringify(pending)))!==true)
          throw Object.assign(new Error("Completion must preserve the exact job in completed history."),{definite:true,code:"cutting_job_completion_rejected"});
      }
      const inventoryDeletionSafety=baseline=>options.inventoryDeletionProof ? window.OMAXInventoryArchive.safetyBaseline(baseline,pending,options.inventoryDeletionProof) : baseline;
      const taskDeletionSafety=baseline=>inventoryDeletionSafety(options.maintenanceTaskDeletionProof ? window.OMAXMaintenanceTaskArchive.safetyBaseline(baseline,pending,options.maintenanceTaskDeletionProof) : baseline);
      const safetyRemote = taskDeletionSafety(completionSafetyBaseline(cuttingJobDeletionSafetyBaseline(proof ? { ...remote, maintenanceOccurrencesV2:pending.maintenanceOccurrencesV2 } : remote, pending, deletionProof)));
      const safetyBaseline = taskDeletionSafety(completionSafetyBaseline(cuttingJobDeletionSafetyBaseline(proof ? { ...window.__lastLoadedCloudState, maintenanceOccurrencesV2:pending.maintenanceOccurrencesV2 } : window.__lastLoadedCloudState, pending, deletionProof)));
      const backup = readLocalStateBackup();
      const matchesTaskEvidence=(evidence,backupOnly=false)=>evidence
        && ["tasksInterval","tasksAsReq"].every(field=>stableStringifyForIntegrity(evidence[field])===stableStringifyForIntegrity(remote[field]))
        && stableStringifyForIntegrity(backupOnly ? (evidence.deletedItems||[]) : evidence.deletedItems)
          ===stableStringifyForIntegrity(backupOnly ? (remote.deletedItems||[]).filter(entry=>["task","inventory"].includes(entry?.type)) : remote.deletedItems);
      const projectTaskTransfer=evidence=>({...evidence,tasksInterval:pending.tasksInterval,tasksAsReq:pending.tasksAsReq,deletedItems:pending.deletedItems});
      const matchingTaskBackup=options.maintenanceTaskDeletionProof && backup
        && Number(backup.syncMeta?.rev || 0)<=Number(remote.syncMeta?.rev || 0)
        && matchesTaskEvidence(backup,true);
      let safetyBackup = matchingTaskBackup
        ? projectTaskTransfer(backup)
        : completionSafetyBaseline(cuttingJobDeletionSafetyBaseline(proof ? { ...backup, maintenanceOccurrencesV2:pending.maintenanceOccurrencesV2 } : backup, pending, deletionProof));
      const windowEvidence=completionSafetyBaseline(buildWindowProtectedStateForCoverage());
      // The whole-state transfer was proven above. Coverage may follow it only
      // when this additional evidence has the exact same task records/archives.
      let safetyWindow=options.maintenanceTaskDeletionProof && matchesTaskEvidence({...windowEvidence,deletedItems:window.deletedItems}) ? projectTaskTransfer(windowEvidence) : windowEvidence;
      if(options.inventoryDeletionProof){
        // Backups can omit operational Trash, but must contain all retained
        // task/inventory identities and exactly match the source stock.
        const retained=state=>(state?.deletedItems||[]).filter(entry=>["task","inventory"].includes(entry?.type));
        const matchesInventoryEvidence=evidence=>evidence
          && stableStringifyForIntegrity(evidence.inventory)===stableStringifyForIntegrity(remote.inventory)
          && stableStringifyForIntegrity(retained(evidence))===stableStringifyForIntegrity(retained(remote));
        const project=evidence=>({...evidence,inventory:pending.inventory,deletedItems:pending.deletedItems});
        if(backup&&Number(backup.syncMeta?.rev||0)<=Number(remote.syncMeta?.rev||0)&&matchesInventoryEvidence(backup))safetyBackup=project(backup);
        if(matchesInventoryEvidence({...windowEvidence,deletedItems:window.deletedItems}))safetyWindow=project(windowEvidence);
      }
      const preflight = validateProtectedSavePreflight({ baselineState:safetyBaseline, pendingState:pending, latestRemoteState:safetyRemote, localBackupState:safetyBackup, windowState:safetyWindow, coverageReport:getSaveSchemaCoverageReport({ pendingSnapshot:pending }), reason:"atomic authoritative save", revisionConflict:{ blocked:false }, allowFirstRun:false });
      if (preflight.blocked || detectDangerousProtectedFieldReduction(safetyRemote, pending).blocked) throw Object.assign(new Error("Protected-state transaction preflight blocked the write."), { definite:true, code:"protected_preflight_blocked" });
      if (remote.pumpEff?.baselineHistory !== undefined || pending.pumpEff?.baselineHistory !== undefined){
        const retention=validatePumpBaselineRetention(remote.pumpEff,pending.pumpEff);
        if (!retention.valid) throw Object.assign(new Error(retention.error),{definite:true,code:"pump_baseline_retention"});
      }
      if (!deletionProof && !historyRestoreProof){
        // An exact isolated mutation must not normalize unrelated evidence.
        // Only fields proven identical to this transaction's remote snapshot
        // are retained verbatim; differences still use the existing merges.
        // Captured-target chronology mutations have the same exact-state contract.
        const mergeUnlessIdentical=(field,merge,baseline)=>options.validatePreparedState && (options.validateSourceState || target)
          && stableStringifyForIntegrity(pending[field])===stableStringifyForIntegrity(remote[field])
          ? pending[field] : merge(pending[field],remote[field],baseline);
        pending.totalHistory = mergeUnlessIdentical("totalHistory",mergeTotalHistoryForSave,totalHistoryBaseline);
        // An isolated day repair already proves its exact source and prepared state.
        // Preserve other daily records/provenance instead of normalizing the array.
        if (!(options.preserveExactDailyCutHours && options.validateSourceState && options.validatePreparedState)) pending.dailyCutHours = mergeUnlessIdentical("dailyCutHours",mergeDailyCutHoursForSave);
        if (options.pumpLogMutation){
          // Date-keyed merging would resurrect the original day after a correction.
          // Only the exact single-record operation can retain its prepared pump field.
          const expectedPump = window.preparePumpLogChange(remote.pumpEff, options.pumpLogMutation);
          if (!options.validateSourceState || !options.validatePreparedState
            || stableStringifyForIntegrity(pending.pumpEff) !== stableStringifyForIntegrity(expectedPump))
            throw Object.assign(Error("Pump log change differs from the selected record."), {definite:true,code:"pump_log_mutation_rejected"});
        } else pending.pumpEff = mergeUnlessIdentical("pumpEff",mergePumpEffForSave);
      }
      if (!shardedBackend && estimatePayloadBytes(pending) >= FIRESTORE_BLOCK_BYTES) throw Object.assign(new Error("Merged state payload is too large."), { definite:true, code:"payload_too_large" });
      // Additional restriction after all existing protected merges. Validation
      // receives an isolated copy and cannot alter the guarded save or bypass
      // CAS, identity, content, size or protected-state gates.
      if (options.validatePreparedState){
        try {
          if (options.validatePreparedState(JSON.parse(JSON.stringify(pending))) !== true) throw Error(options.validateSourceState ? "Prepared mutation changed; review again." : "Prepared chronology state changed; review again.");
        } catch (error){
          throw Object.assign(new Error(String(error?.message || error)), { definite:true, code:options.validateSourceState ? "mutation_state_changed" : "chronology_state_changed" });
        }
      }
      // Inventory edits and Trash changes must pass the same FK check as a
      // reload, before transaction.set can commit a dangling reference.
      if(window.OMAXGlobalIdentityRepair&&(stableStringifyForIntegrity(remote.inventory)!==stableStringifyForIntegrity(pending.inventory)
        ||stableStringifyForIntegrity(remote.deletedItems)!==stableStringifyForIntegrity(pending.deletedItems))){
        const integrity=window.OMAXGlobalIdentityRepair.integrity(pending);
        if(!integrity.valid)throw Object.assign(Error(integrity.blockers.join(" ")),{definite:true,code:"inventory_identity_rejected"});
      }
      return pending;
    }
  });
  if (result.indeterminate){
    window.__autosaveDisabled = true;
    window.__recoveryInspectMode = true;
    window.__lastIndeterminateSave = result;
  }
  try {
    if (result.saved && result.committedState) Object.assign(state, result.committedState);
    if (result.errorCode === "authoritative_state_missing") enterMissingStateRecovery();
    if (result.indeterminate) renderRecoveryDiagnosticsPanel();
  } catch (error){ return reportCloudSaveSecondaryError(result, error); }
  return result;
}

function captureCuttingJobSaveTarget(){
  const sharded=authoritativeBackendMode==="sharded";
  const target={db:FB.db,docRef:FB.docRef,path:String(sharded?window.OMAXShardedCommit.INDEX_PATH:FB.docRef?.path||""),projectId:String(FB.app?.options?.projectId||""),actorUid:String(FB.user?.uid||""),backend:window.OMAXDevSafe?.active?"disposable":sharded?"sharded":"firestore"};
  if(!target.db||!target.docRef||!target.path||!cuttingJobSaveTargetIsCurrent(target))throw Error("Cutting-job workspace/backend is unavailable or changed.");
  return Object.freeze(target);
}
function cuttingJobSaveTargetIsCurrent(target){
  const sharded=authoritativeBackendMode==="sharded";
  const path=sharded?window.OMAXShardedCommit.INDEX_PATH:FB.docRef?.path;
  if(!target || target.db!==FB.db || target.docRef!==FB.docRef || target.path!==path || target.projectId!==String(FB.app?.options?.projectId||"") || target.actorUid!==String(FB.user?.uid||"") || target.backend!==(window.OMAXDevSafe?.active?"disposable":sharded?"sharded":"firestore"))return false;
  const aliases=[FB.workspaceRef,window.workspaceRef].filter(Boolean);
  return (!target.docRef.firestore||target.docRef.firestore===target.db)&&aliases.every(ref=>ref.path===target.docRef.path&&(!ref.firestore||ref.firestore===target.db));
}
async function readCuttingJobAuthoritativeSnapshot(target){
  if(!cuttingJobSaveTargetIsCurrent(target))throw Error("Cutting-job workspace/backend changed before server verification.");
  if(authoritativeBackendMode === "sharded"){
    const data=await readShardedAuthoritativeState();
    if(!cuttingJobSaveTargetIsCurrent(target))throw Error("Cutting-job workspace/backend changed during Storage verification.");
    return {state:data,fromCache:false,hasPendingWrites:false,path:target.path,backendMatches:true};
  }
  const snapshot=await target.docRef.get({source:"server"});
  return {state:snapshot?.exists?snapshot.data():null,fromCache:snapshot?.metadata?.fromCache,hasPendingWrites:snapshot?.metadata?.hasPendingWrites,path:snapshot?.ref?.path||target.path,backendMatches:!snapshot?.ref?.firestore||snapshot.ref.firestore===target.db};
}
function refreshCuttingJobVerificationNotice(){
  if(typeof document==="undefined"||typeof document.querySelectorAll!=="function")return;
  document.querySelectorAll("[data-cutting-job-verification-notice]").forEach(node=>{node.hidden=!window.__cuttingJobDisplayUnconfirmed;});
}
window.refreshCuttingJobVerificationNotice=refreshCuttingJobVerificationNotice;

// Foundation adapter only. The reviewed UI supplies an exact preview binding.
const cuttingJobChronologyMutationApi = window.CuttingJobChronology?.createMutationApi({
  operations:window.OMAXFirebaseOperations,
  canWrite:()=>canWriteCloud("cutting-job chronology") && !hasPendingLocalChanges
    && !isVercelPreviewRuntime() && !window.__lastIndeterminateSave,
  localVersion:()=>({
    revision:window.__loadedCloudRevisionForSaveGuard, mutation:lastLocalMutationAt,
    actorUid:String(FB.user?.uid||""),state:getCuttingJobChronologyLocalState()
  }),
  captureTarget:captureCuttingJobSaveTarget,
  targetIsCurrent:cuttingJobSaveTargetIsCurrent,
  readState:async target=>{
    const snapshot=await readCuttingJobAuthoritativeSnapshot(target);
    if(snapshot.fromCache!==false||snapshot.hasPendingWrites!==false||snapshot.path!==target.path||snapshot.backendMatches===false)throw Error("Cutting-job baseline requires a confirmed server snapshot.");
    return snapshot.state;
  },
  readVerificationState:readCuttingJobAuthoritativeSnapshot,
  baselineMatches:source=>stableStringify(source)===stableStringify(window.__lastLoadedCloudState)
    && stableStringify(source)===stableStringify(getCuttingJobChronologyLocalState()),
  writeState:(next,expectedRevision,validatePreparedState,operation,target)=>writeAuthoritativeStateSnapshot(next,{merge:true},{expectedRevision,validatePreparedState,authoritativeTarget:target,cuttingJobCompletionId:operation?.type==="complete"?operation.id:null}),
  adoptVerifiedState:cloud=>{
    const adopted=adoptIdentityCheckedAuthoritativeState(cloud)?.recovery===false;
    if(adopted){window.__cuttingJobDisplayUnconfirmed=false;refreshCuttingJobVerificationNotice();}
    return adopted;
  },
  prepareBusinessMutation:(source,operation,options)=>window.CuttingJobDateEditing.prepareMutation(source,operation,{
    ...options,buildCompletedJob,
    normalizePriorities:(list,targetId)=>{
      const target=list.find(job=>job.id===targetId);
      if(!target){normalizeJobPriorityOrder(list);return;}
      const other=list.filter(job=>job.id!==targetId);normalizeJobPriorityOrder(other);
      const index=Math.max(0,Math.min(other.length,(Number(target.priority)||1)-1));other.splice(index,0,target);
      other.forEach((job,index)=>{job.priority=index+1;});
    },
    validateCategory:(job,state)=>window.CuttingJobHistory.validateManualProjectCategory(job.cat,job.projectNumber,state.jobFolders||[],[...state.cuttingJobs,...state.completedCuttingJobs],[...state.cuttingJobs,...state.completedCuttingJobs].find(original=>original.id===job.id)||null).ok===true
  }),
  audit:()=>({operationId:genId("cut_chronology"),atISO:new Date().toISOString(),actorUid:String(FB.user?.uid||"")}),
  suspend:result=>{
    window.__autosaveDisabled=true;
    window.__recoveryInspectMode=true;
    window.__lastIndeterminateSave=result;
    window.__cuttingJobDisplayUnconfirmed=true;refreshCuttingJobVerificationNotice();
    renderRecoveryDiagnosticsPanel();
  }
});

window.isCuttingJobChronologySaving=()=>cuttingJobChronologyMutationApi?.isBusy?.()===true;
window.cuttingJobChronologyWorkflow = window.CuttingJobChronologyReview?.createWorkflow({
  canWrite:()=>canWriteCloud("cutting-job chronology")&&!hasPendingLocalChanges&&!isVercelPreviewRuntime()&&!window.__lastIndeterminateSave,
  state:()=>getCuttingJobChronologyLocalState(),
  version:()=>({revision:window.__loadedCloudRevisionForSaveGuard,mutation:lastLocalMutationAt,actorUid:String(FB.user?.uid||"")}),
  audit:()=>({operationId:genId("cut_chronology"),atISO:new Date().toISOString(),actorUid:String(FB.user?.uid||"")}),
  coordinator:cuttingJobChronologyMutationApi,
  suspend:result=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastIndeterminateSave=result;renderRecoveryDiagnosticsPanel();}
});

function getCuttingJobChronologyLocalState(){
  // Normal adoption does not populate every recovery-display global. Preserve
  // loaded metadata/evidence and read current supported fields from the ordinary
  // snapshot. This projection never writes and never invents chronology.
  const source=window.__lastLoadedCloudState||{},live={};
  const snapshot=compactStateForStorage(snapshotState({skipLocalFileCacheSync:true}));
  for(const field of Object.keys(source)){
    if(["schema","syncMeta","saveMeta","syncProcessLog"].includes(field)){live[field]=source[field];continue;}
    live[field]=Object.prototype.hasOwnProperty.call(snapshot,field)?snapshot[field]:source[field];
  }
  return live;
}

function getInventoryIdentityRepairLocalState(){
  const source=window.__lastLoadedCloudState||{},live={};
  const displayFields=new Set(window.__inventoryIdentityDisplayFields||[]);
  Object.keys(source).forEach(name=>{live[name]=displayFields.has(name)?window[name]:window.__inventoryIdentityLocalEvidence?.[name];});
  const bindings={totalHistory,tasksInterval,tasksAsReq,inventory,cuttingJobs,completedCuttingJobs,orderRequests,garnetCleanings,dailyCutHours,opportunityRollups,weeklyCostReports,receiptTrackerWeeks,maintenanceTasksV2,maintenanceCalendarInstancesV2,maintenanceOccurrencesV2,deletedItems,appConfig,jobFolders,orderRequestTab};
  Object.keys(bindings).forEach(name=>{if(Object.prototype.hasOwnProperty.call(source,name))live[name]=bindings[name];});
  return live;
}

// A single independent reader for current Storage-backed authority, shared by
// all specialized transaction and verification paths. Missing/changed indices,
// incomplete shards and missing permissions must block, never fall back.
async function readShardedAuthoritativeState(){
  if(!FB.ready||!FB.user||authoritativeBackendMode !== "sharded"
    ||typeof window.OMAXAuthorityRouter?.fromBrowser!=="function")
    throw Error("Storage authority cannot be independently verified.");
  const routed=await window.OMAXAuthorityRouter.fromBrowser();
  if(routed?.mode!=="sharded"||routed?.verified!==true)
    throw Error("Storage authority changed or failed readback.");
  return routed.state;
}

// Firebase v8 document.get({source:"server"}) uses a SnapshotListener and can
// reuse an active view that has not observed a just-committed transaction yet.
// Transaction.get performs a backend lookup independent of that view. This
// transaction is read-only: never queue set/update/delete during verification.
async function readInventoryMaterialAuthoritativeState(){
  const db = FB.db, docRef = FB.docRef;
  if (!FB.ready || !docRef || typeof db?.runTransaction !== "function")
    throw Error("A backend transaction read is unavailable; material verification cannot use a cached view.");
  if(authoritativeBackendMode === "sharded"){
    const state=await readShardedAuthoritativeState();
    if(!FB.ready || FB.db!==db || FB.docRef!==docRef)
      throw Error("Material authority changed during Storage verification.");
    return {revision:state.syncMeta.rev,state,path:window.OMAXShardedCommit.INDEX_PATH,readSource:"storage_manifest_verified"};
  }
  return db.runTransaction(async transaction=>{
    const snapshot = await transaction.get(docRef);
    const state = snapshot?.exists ? (typeof snapshot.data === "function" ? snapshot.data() : snapshot.data) : null;
    return {revision:state?.syncMeta?.rev ?? null, state, path:docRef.path, readSource:"backend_transaction"};
  });
}

// Task deletion/restoration writes one exact archive transfer through the CAS writer.
async function readMaintenanceTaskAuthoritativeState(target){
  if(!cuttingJobSaveTargetIsCurrent(target)||typeof target.db?.runTransaction!=="function")
    throw Error("Task archive transfer requires an independent backend transaction read for the captured workspace.");
  if(authoritativeBackendMode === "sharded"){
    const state=await readShardedAuthoritativeState();
    if(!cuttingJobSaveTargetIsCurrent(target))
      throw Error("Task archive transfer workspace/backend changed during Storage verification.");
    return state;
  }
  // Firebase v8 server-get can still return a stale listener view after commit.
  // Read only through the captured backend; never fall back to document.get.
  const state=await target.db.runTransaction(async transaction=>{
    if(!cuttingJobSaveTargetIsCurrent(target))throw Error("Task archive transfer workspace/backend changed before verification.");
    const snapshot=await transaction.get(target.docRef);
    if(snapshot?.metadata?.fromCache||snapshot?.metadata?.hasPendingWrites)throw Error("Authoritative verification cannot accept cached or pending-write evidence.");
    if((snapshot?.ref?.path && snapshot.ref.path!==target.path)
      ||(snapshot?.ref?.firestore && snapshot.ref.firestore!==target.db))throw Error("Task archive transfer verification returned another document/backend.");
    return snapshot?.exists ? snapshot.data() : null;
  });
  if(!cuttingJobSaveTargetIsCurrent(target))throw Error("Task archive transfer workspace/backend changed during verification.");
  return state;
}

window.inventoryDeletionApi=window.OMAXInventoryArchive?.createApi({
  operations:window.OMAXFirebaseOperations,
  canWrite:()=>FB.ready&&Boolean(FB.user)&&!hasPendingLocalChanges&&window.__cloudLoadAttemptComplete&&window.__initialAdoptComplete
    &&!isRecoveryMode()&&!window.__autosaveDisabled&&!window.__localBackupOnlyMode&&!isVercelPreviewRuntime()
    &&!window.__lastIndeterminateSave&&!window.__globalIdentityVerificationPending&&!window.__lastImportVerificationError&&!window.__lastInventoryIdentityRepairError
    &&!window.maintenanceTaskDeletionApi?.isBusy()&&!window.maintenanceCalendarCancellationApi?.isBusy()&&!window.__inventoryMaterialMutationPending&&!window.inventoryMaterialMutationApi?.isBusy()&&!window.isCuttingJobChronologySaving?.()
    &&!window.__pumpBaselineMutationPending&&!window.__pumpLogMutationPending&&!window.__waterQualityMutationPending,
  settle:async()=>{await cloudSaveQueue;if(hasPendingLocalChanges)throw Error("Other changes are still pending. Wait for their save before moving inventory.");},
  captureTarget:captureCuttingJobSaveTarget,targetIsCurrent:cuttingJobSaveTargetIsCurrent,
  version:()=>({revision:window.__loadedCloudRevisionForSaveGuard,mutation:lastLocalMutationAt}),
  read:readMaintenanceTaskAuthoritativeState,
  matches:source=>stableStringify(source)===stableStringify(window.__lastLoadedCloudState)&&stableStringify(source)===stableStringify(getCuttingJobChronologyLocalState()),
  newId:()=>genId("trash_inventory"),
  validate:state=>checkAuthoritativeIdentityIntegrity(state).valid===true,
  write:(next,expectedRevision,validateSourceState,validatePreparedState,inventoryDeletionProof,target)=>{
    const queued=cloudSaveQueue.then(()=>writeAuthoritativeStateSnapshot(next,{mergeFields:["inventory","deletedItems","syncMeta"]},{expectedRevision,validateSourceState,validatePreparedState,inventoryDeletionProof,authoritativeTarget:target}));
    cloudSaveQueue=queued.catch(()=>{});return queued;
  },
  adopt:state=>adoptIdentityCheckedAuthoritativeState(state)?.recovery===false,
  suspend:result=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastIndeterminateSave=window.__lastIndeterminateSave||result;renderRecoveryDiagnosticsPanel();}
});

window.maintenanceTaskDeletionApi=window.OMAXMaintenanceTaskArchive?.createApi({
  operations:window.OMAXFirebaseOperations,
  canWrite:()=>FB.ready&&Boolean(FB.user)&&!hasPendingLocalChanges&&window.__cloudLoadAttemptComplete&&window.__initialAdoptComplete
    &&!isRecoveryMode()&&!window.__autosaveDisabled&&!window.__localBackupOnlyMode&&!isVercelPreviewRuntime()
    &&!window.__lastIndeterminateSave&&!window.__globalIdentityVerificationPending&&!window.__lastImportVerificationError&&!window.__lastInventoryIdentityRepairError
    &&!window.inventoryDeletionApi?.isBusy()&&!window.maintenanceCalendarCancellationApi?.isBusy()&&!window.__inventoryMaterialMutationPending&&!window.inventoryMaterialMutationApi?.isBusy()&&!window.isCuttingJobChronologySaving?.()
    &&!window.__pumpBaselineMutationPending&&!window.__pumpLogMutationPending&&!window.__waterQualityMutationPending,
  settle:async()=>{await cloudSaveQueue;if(hasPendingLocalChanges)throw Error("Other changes are still pending. Wait for their save before moving a task.");},
  captureTarget:captureCuttingJobSaveTarget,targetIsCurrent:cuttingJobSaveTargetIsCurrent,
  version:()=>({revision:window.__loadedCloudRevisionForSaveGuard,mutation:lastLocalMutationAt}),
  read:readMaintenanceTaskAuthoritativeState,
  matches:source=>stableStringify(source)===stableStringify(window.__lastLoadedCloudState)&&stableStringify(source)===stableStringify(getCuttingJobChronologyLocalState()),
  newId:()=>genId("trash_task"),
  validate:state=>checkAuthoritativeIdentityIntegrity(state).valid===true,
  write:(next,expectedRevision,validateSourceState,validatePreparedState,maintenanceTaskDeletionProof,target)=>{
    const queued=cloudSaveQueue.then(()=>writeAuthoritativeStateSnapshot(next,{merge:true},{expectedRevision,validateSourceState,validatePreparedState,maintenanceTaskDeletionProof,authoritativeTarget:target}));
    cloudSaveQueue=queued.catch(()=>{});return queued;
  },
  adopt:(state,proof)=>{
    const adopted=adoptIdentityCheckedAuthoritativeState(state)?.recovery===false;
    if(adopted){
      // Existing local Data Flow log only; no second save or owning archive.
      try{recordDataFlowEvent(`maintenance task ${proof.operation==="restore"?"restore":"delete"}: ${proof.id}; archive: ${proof.trash.id}`,state);}catch(error){console.warn("Task transfer log unavailable",error);}
    }
    return adopted;
  },
  suspend:result=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastIndeterminateSave=window.__lastIndeterminateSave||result;renderRecoveryDiagnosticsPanel();}
});

window.maintenanceCalendarCancellationApi=window.OMAXMaintenanceCalendarCancellation?.createApi({
  operations:window.OMAXFirebaseOperations,
  canWrite:()=>canWriteCloud("maintenance calendar cancellation")&&FB.ready&&Boolean(FB.user)&&!hasPendingLocalChanges&&!isVercelPreviewRuntime()
    &&!window.__lastIndeterminateSave&&!window.__globalIdentityVerificationPending&&!window.__lastImportVerificationError&&!window.__lastInventoryIdentityRepairError
    &&!window.maintenanceTaskDeletionApi?.isBusy()&&!window.inventoryMaterialMutationApi?.isBusy()&&!window.__inventoryMaterialMutationPending&&!window.isCuttingJobChronologySaving?.()
    &&!window.__pumpBaselineMutationPending&&!window.__pumpLogMutationPending&&!window.__waterQualityMutationPending,
  settle:async()=>{await cloudSaveQueue;if(hasPendingLocalChanges)throw Error("Other changes are pending; finish them before cancelling maintenance.");},
  local:getCuttingJobChronologyLocalState,
  version:()=>({revision:window.__loadedCloudRevisionForSaveGuard,mutation:lastLocalMutationAt}),
  captureTarget:captureCuttingJobSaveTarget,targetIsCurrent:cuttingJobSaveTargetIsCurrent,
  read:readMaintenanceTaskAuthoritativeState,
  matches:source=>stableStringify(source)===stableStringify(window.__lastLoadedCloudState)&&stableStringify(source)===stableStringify(getCuttingJobChronologyLocalState()),
  actor:()=>String(FB.user?.uid||""),newId:()=>genId("calendar_cancel"),now:()=>new Date().toISOString(),
  validate:state=>checkAuthoritativeIdentityIntegrity(state).valid===true,
  backup:source=>{
    persistLocalStateBackup(source);
    if(stableStringifyForIntegrity(readLocalStateBackup())!==stableStringifyForIntegrity(compactStateForStorage(source,{forBackup:true})))
      throw Error("The maintenance transaction backup could not be verified. Export/review local storage before retrying.");
  },
  write:(next,expectedRevision,validateSourceState,validatePreparedState,target)=>{
    const fields=["tasksInterval","tasksAsReq","maintenanceCalendarInstancesV2","maintenanceOccurrencesV2"].filter(name=>stableStringify(next[name])!==stableStringify(window.__lastLoadedCloudState?.[name]));
    const queued=cloudSaveQueue.then(()=>writeAuthoritativeStateSnapshot(next,{mergeFields:[...fields,"syncMeta"]},{expectedRevision,validateSourceState,validatePreparedState,maintenanceCalendarCancellation:true,authoritativeTarget:target}));
    cloudSaveQueue=queued.catch(()=>{});return queued;
  },
  adopt:state=>adoptIdentityCheckedAuthoritativeState(state)?.recovery===false,
  suspend:result=>{
    window.__autosaveDisabled=true;window.__recoveryInspectMode=true;
    window.__lastMaintenanceCancellationEvidence=result.evidence||window.__lastMaintenanceCancellationEvidence;
    window.__lastIndeterminateSave=window.__lastIndeterminateSave||result;
    renderRecoveryDiagnosticsPanel();
  }
});
window.addEventListener?.("beforeunload",event=>{if(window.maintenanceCalendarCancellationApi?.isBusy()){event.preventDefault();event.returnValue="";}});

let inventoryMaterialOwnedSuspension = null;
const inventoryMaterialMutationApi = window.OMAXInventoryMaterialMutations?.createApi({
  operations:window.OMAXFirebaseOperations,
  canWrite:()=>canWriteCloud("Material Inventory") && FB.ready && Boolean(FB.user) && !isVercelPreviewRuntime() && !window.__lastIndeterminateSave,
  settle:async()=>{
    await cloudSaveQueue;
    // Do not initiate a normalizing whole-app save from a material action.
    if (hasPendingLocalChanges) throw Error("Other changes are still pending. Wait for their save, or reload/review before editing materials.");
  },
  lock:value=>{window.__inventoryMaterialMutationPending=value;},
  localState:getInventoryIdentityRepairLocalState,
  localVersion:()=>({revision:window.__loadedCloudRevisionForSaveGuard, mutation:lastLocalMutationAt}),
  loadedRevision:()=>window.__loadedCloudRevisionForSaveGuard,
  baselineMatches:source=>stableStringify(source)===stableStringify(window.__lastLoadedCloudState)
    && window.OMAXInventoryMaterialMutations.key(window.OMAXInventoryMaterialMutations.business(source))===window.OMAXInventoryMaterialMutations.key(window.OMAXInventoryMaterialMutations.business(getInventoryIdentityRepairLocalState())),
  readAuthoritativeState:readInventoryMaterialAuthoritativeState,
  clientId:getCloudSyncClientId,
  validate:state=>window.OMAXGlobalIdentityRepair?.integrity(state).valid===true && !scanAuthoritativeCutFileContent(state).contaminated,
  writeState:(next,expectedRevision,validateSourceState,validatePreparedState)=>{
    const queued=cloudSaveQueue.then(async()=>{
      // Replace the complete owned map (including an undone newly added type),
      // while leaving every unrelated top-level field physically untouched.
      const result=await writeAuthoritativeStateSnapshot(next,{mergeFields:["inventoryMaterials","syncMeta"]},{expectedRevision,validateSourceState,validatePreparedState});
      inventoryMaterialOwnedSuspension=result.indeterminate ? window.__lastIndeterminateSave : null;
      return result;
    });
    cloudSaveQueue=queued.catch(()=>{});
    return queued;
  },
  adoptVerifiedState:(cloud,{uncertain})=>{
    if (uncertain && window.__lastIndeterminateSave){
      if (!inventoryMaterialOwnedSuspension || window.__lastIndeterminateSave!==inventoryMaterialOwnedSuspension) return false;
      // Clear only this write's uncertainty after exact server proof. The
      // central adoption gate still checks every other recovery blocker.
      window.__lastIndeterminateSave=null;
    }
    inventoryMaterialOwnedSuspension=null;
    return adoptIdentityCheckedAuthoritativeState(cloud)?.recovery===false;
  },
  suspend:result=>{
    window.__autosaveDisabled=true;window.__recoveryInspectMode=true;
    window.__lastInventoryMaterialMutationEvidence=result;
    window.__lastIndeterminateSave=result;
    try { renderRecoveryDiagnosticsPanel(); } catch (error){ console.warn("Material verification diagnostics failed",error); }
  }
});
window.inventoryMaterialMutationApi=inventoryMaterialMutationApi;
window.addEventListener?.("beforeunload",event=>{
  if (!inventoryMaterialMutationApi?.isBusy()) return;
  event.preventDefault();event.returnValue="";
});
const inventoryIdentityRepairApi=window.OMAXInventoryIdentityRepair?.createApi({
  operations:window.OMAXFirebaseOperations,
  localState:getInventoryIdentityRepairLocalState,
  loadedRevision:()=>window.__loadedCloudRevisionForSaveGuard,
  readCloud:readCurrentCloudStateReadOnly,
  canApply:()=>Boolean(FB.ready&&FB.user&&FB.docRef&&window.__cloudLoadAttemptComplete&&window.__initialAdoptComplete&&!window.__localBackupOnlyMode),
  backup:state=>exportJsonDownload(`omax-inventory-identity-pre-repair-${Date.now()}.json`,state),
  write:writeReviewedInventoryIdentityRepair,
  suspend:reason=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastInventoryIdentityRepairError=reason;renderRecoveryDiagnosticsPanel();},
  adoptVerified:state=>{
    window.__lastLoadedCloudState=cloneStructured(state);window.__loadedCloudRevisionForSaveGuard=state.syncMeta.rev;lastAppliedCloudRevision=state.syncMeta.rev;
    adoptState(cloneStructured(state),{preserveAuthoritative:true});window.__inventoryIdentityIssues=inspectInventoryIdentities(state.inventory,state.inventoryFolders||[]);
    window.__recoveryReason="Inventory identity repair was server-verified. Data remains read-only for review; ordinary saves are still disabled.";
    renderRecoveryDiagnosticsPanel();if(typeof route==="function")route();
  }
});
window.previewInventoryIdentityRepair=()=>inventoryIdentityRepairApi.preview();
window.applyInventoryIdentityRepair=async()=>({saved:false,blocked:true,error:"Inventory-only apply is superseded by the separately reviewed global identity plan."});

const globalIdentityRepairApi=window.OMAXGlobalIdentityRepair?.createApi({
  operations:window.OMAXFirebaseOperations,
  localState:getInventoryIdentityRepairLocalState,
  loadedRevision:()=>window.__loadedCloudRevisionForSaveGuard,
  readCloud:readCurrentCloudStateReadOnly,
  canApply:()=>Boolean(FB.ready&&FB.user&&FB.docRef&&window.__cloudLoadAttemptComplete&&window.__initialAdoptComplete&&!window.__localBackupOnlyMode&&!window.__lastIndeterminateSave&&!window.__globalIdentityVerificationPending&&!window.__lastImportVerificationError&&!window.__lastInventoryIdentityRepairError&&!isVercelPreviewRuntime()&&!["recovery","readonly","diagnostics"].some(name=>new URLSearchParams(window.location?.search||"").get(name)==="1")),
  backup:state=>exportJsonDownload(`omax-global-identity-pre-repair-${Date.now()}.json`,state),
  write:writeReviewedGlobalIdentityRepair,
  suspend:reason=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__globalIdentityVerificationPending=true;window.__recoveryReason=reason;renderRecoveryDiagnosticsPanel();},
  adoptVerified:async state=>{
    // This state is the API's fresh, exact, post-commit SERVER result. Adoption
    // is synchronous so a second asynchronous load cannot erase a new edit.
    const result=adoptIdentityCheckedAuthoritativeState(state);
    if(!result?.loaded||result.recovery)throw Error("Server-verified repair still has recovery blockers: "+(window.__recoveryReason||result?.reason));
    if(typeof route==="function")route();
  }
});
window.previewGlobalIdentityRepair=()=>globalIdentityRepairApi.preview();
window.applyGlobalIdentityRepair=(reviewedPreview,options)=>globalIdentityRepairApi.apply(reviewedPreview,options);

function inspectLocalJsonCache(key, rootPath, unavailable){
  try {
    if (!window.localStorage) { unavailable.push(key); return null; }
    const raw = window.localStorage.getItem(key);
    if (raw == null) return null;
    try { return { value:JSON.parse(raw), rootPath }; }
    catch (_) { return { value:raw, rootPath }; }
  } catch (_) { unavailable.push(key); return null; }
}

function auditCuttingFileContentExposure(){
  const unavailableCaches = [];
  const sources = [
    { name:"currentSnapshot", value:snapshotState({ skipLocalFileCacheSync:true }), rootPath:"$.currentSnapshot", localOnly:false },
    { name:"cuttingJobs", value:window.cuttingJobs, rootPath:"$.cuttingJobs", localOnly:false },
    { name:"completedCuttingJobs", value:window.completedCuttingJobs, rootPath:"$.completedCuttingJobs", localOnly:false },
    { name:"deletedItems", value:window.deletedItems, rootPath:"$.deletedItems", localOnly:false },
    { name:"lastLoadedAuthoritativeCloudBaseline", value:window.__lastLoadedCloudState, rootPath:"$.lastLoadedAuthoritativeCloudBaseline", localOnly:false }
  ];
  [
    [JOB_FILE_CACHE_KEY, "jobFileCache"],
    ["cutting_job_onedrive_preview_cache_v1", "oneDrivePreviewCache"],
    [LOCAL_STATE_BACKUP_KEY, "localStateBackup"]
  ].forEach(([key,name])=>{
    const inspected = inspectLocalJsonCache(key, `$.${name}`, unavailableCaches);
    if (inspected) sources.push({ name, value:inspected.value, rootPath:inspected.rootPath, localOnly:true });
  });
  const findingsBySource = {};
  let blockingFindingCount = 0;
  let localCacheFindingCount = 0;
  let authoritativeSnapshotWouldPass = false;
  sources.forEach(source=>{
    const result = scanAuthoritativeCutFileContent(source.value, source.rootPath);
    findingsBySource[source.name] = result.findings;
    blockingFindingCount += result.blockingFindingCount;
    if (source.localOnly) localCacheFindingCount += result.blockingFindingCount;
    if (source.name === "currentSnapshot") authoritativeSnapshotWouldPass = !result.contaminated;
  });
  return {
    generatedAtISO:new Date().toISOString(),
    contaminated:blockingFindingCount > 0,
    blockingFindingCount,
    findingsBySource,
    authoritativeSnapshotWouldPass,
    findingExistsOnlyInLocalCache:localCacheFindingCount > 0 && blockingFindingCount === localCacheFindingCount,
    localCacheFindingCount,
    cachesThatCouldNotBeInspected:unavailableCaches.sort(),
    automaticCleanupActions:[]
  };
}

function getCloudCutFileStorageDiagnostics(){
  const location = typeof window.location === "object" ? window.location : { hostname:"", href:"" };
  const currentFirewall = scanAuthoritativeCutFileContent(snapshotState({ skipLocalFileCacheSync:true }), "$.currentSnapshot");
  const projectId = String(FB.app?.options?.projectId || window.FIREBASE_CONFIG?.projectId || "");
  const cfr03 = typeof window.getCfr03StorageRoundTripDiagnostics === "function"
    ? window.getCfr03StorageRoundTripDiagnostics()
    : {
        storageRulesExpectedVersion:"CFR-03A-deny-all-v1", productionUploadsEnabled:false,
        productionDownloadsEnabled:false, cfr03TestHelperAvailable:false,
        cfr03TestNamespace:"workspaces/{workspaceId}/cfr03-tests/{uid}/{testId}/cfr03-test.json",
        workspaceMembershipMechanism:"none-authoritative-found", productionAuthorizationReady:false,
        productionAuthorizationBlockers:["No authoritative workspace membership record, role, or custom claim is available to Storage rules."],
        lastCfr03TestResult:null
      };
  return {
    generatedAtISO:new Date().toISOString(), hostname:String(location.hostname || ""), url:String(location.href || ""),
    isVercelPreviewHostname:/\.vercel\.app$/i.test(String(location.hostname || "")),
    firebaseProjectId:projectId, configuredStorageBucket:CUT_FILE_STORAGE_BUCKET,
    storageSdkAvailable:typeof window.firebase?.storage === "function",
    storageServiceInitializationAttempted:Boolean(FB.storageInitializationAttempted),
    storageServiceInitialized:Boolean(FB.storage), storageInitializationError:FB.storageInitializationError || "",
    signedIn:Boolean(FB.user), uid:FB.user?.uid || null, workspaceId:WORKSPACE_ID,
    authoritativeFirestoreDocumentPath:FB.docRef?.path || `workspaces/${WORKSPACE_ID}/app/state`,
    pointsToProductionFirebase:projectId === "wj-tracker-v2", uploadsEnabled:false, downloadsEnabled:false,
    storageRulesActuallyTested:false, firewallAvailable:typeof window.CuttingFileContentFirewall?.scanCuttingFileContent === "function",
    currentSnapshotFirewallSummary:{ contaminated:currentFirewall.contaminated, blockingFindingCount:currentFirewall.blockingFindingCount, wouldPass:!currentFirewall.contaminated },
    ...cfr03
  };
}

window.auditCuttingFileContentExposure = auditCuttingFileContentExposure;
window.getCloudCutFileStorageDiagnostics = getCloudCutFileStorageDiagnostics;
window.runMaintenanceCalendarMutation = window.OMAXMaintenanceCalendarIntegrity.createMutationRunner({
  operations:window.OMAXFirebaseOperations,
  state:()=>compactStateForStorage(snapshotState({skipLocalFileCacheSync:true})),
  captureTarget:captureCuttingJobSaveTarget,
  targetIsCurrent:cuttingJobSaveTargetIsCurrent,
  readCloud:target=>readMaintenanceTaskAuthoritativeState(target),
  loadedRevision:()=>Number(window.__loadedCloudRevisionForSaveGuard||0),
  canWrite:()=>canWriteCloud("maintenance calendar action"),
  apply:(key,value)=>{window[key]=value;refreshGlobalCollections();},
  save:options=>saveCloudNow(options),
  checkpoint:()=>({undo:undoStack.slice(),redo:redoStack.slice(),current:currentSnapshotJSON}),
  restoreCheckpoint:checkpoint=>{
    undoStack.splice(0,undoStack.length,...checkpoint.undo);redoStack.splice(0,redoStack.length,...checkpoint.redo);currentSnapshotJSON=checkpoint.current;
    persistLocalStateBackup(snapshotState({skipLocalFileCacheSync:true}));
  },
  suspend:reason=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastImportVerificationError=window.__lastImportVerificationError||reason;renderRecoveryDiagnosticsPanel();}
});
window.inspectMaintenanceCalendarIntegrity = (options={})=>window.OMAXMaintenanceCalendarIntegrity.inspect(window,{...options,projectedRepeatRows:window.__maintenanceCalendarProjectedRepeatRows||[]});
window.inspectMaintenanceCalendarCloud = async (options={})=>window.OMAXMaintenanceCalendarIntegrity.inspect(await readCurrentCloudStateReadOnly(),options);

window.historicalImport = window.OMAXHistoricalImport.createApi({
  operations:window.OMAXFirebaseOperations,
  state:()=>compactStateForStorage(snapshotState({ skipLocalFileCacheSync:true })),
  canWrite:()=>canWriteCloud("historical reconciliation") && Boolean(FB.user),
  readCloud:readCurrentCloudStateReadOnly,
  loadedRevision:()=>Number(window.__loadedCloudRevisionForSaveGuard || 0),
  scan:scanAuthoritativeCutFileContent,
  backup:async state=>exportJsonDownload(`omax-pre-import-${Date.now()}.json`,{ state, integrity:buildDataIntegritySummary(state), syncMeta:state.syncMeta }),
  createTask:(definition,order)=>window.OMAXMaintenanceRecoveryTaskSetup.buildAsRequiredTask({
    id:genId(definition.name),name:definition.name,manualLink:"",storeLink:"",pn:definition.pn,price:definition.price,note:"",
    cat:typeof window.ROOT_FOLDER_ID==="string"?window.ROOT_FOLDER_ID:"root",parentTask:null,order,downtimeHours:definition.downtimeHours
  }),
  apply:(key,value)=>{window[key]=value;refreshGlobalCollections();if(key==="tasksAsReq")window._maintOrderCounter=value.reduce((max,task)=>Math.max(max,Number(task?.order)||0),Number(window._maintOrderCounter)||0);},
  save:options=>saveCloudNow(options),
  suspend:reason=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastImportVerificationError=reason;renderRecoveryDiagnosticsPanel();}
});
window.getWorkspaceAuthorizationDiagnostics = function(){
  const api = window.Cfr04WorkspaceMetadata;
  const uid = FB.user?.uid || "";
  let membershipDocRef = null;
  if (uid && FB.db && api){
    try { membershipDocRef = FB.db.doc(api.membershipPath(WORKSPACE_ID, uid)); }
    catch (_error) { membershipDocRef = null; }
  }
  return api.getWorkspaceAuthorizationDiagnostics({ uid, workspaceId:WORKSPACE_ID, membershipDocRef });
};
const cfr05SessionGates = window.Cfr05CloudCuttingFiles?.createSessionGates();
window.configureCfr05OperatorSession = function(confirmation, confirmations = {}){
  return cfr05SessionGates.configureOperatorSession({ ...confirmations, confirmation, hostname:window.location.hostname });
};
window.clearCfr05OperatorSession = function(){ return cfr05SessionGates.clear(); };
window.cfr05CloudCuttingFiles = window.Cfr05CloudCuttingFiles?.createApi(window, {
  foundation:window.Cfr04WorkspaceMetadata,
  gates:cfr05SessionGates,
  environment:()=>({
    firebaseInitialized:Boolean(FB.app&&FB.db&&FB.storage),
    readOnly:isRecoveryMode()||window.__autosaveDisabled===true,
    projectId:String(FB.app?.options?.projectId||window.FIREBASE_CONFIG?.projectId||""),
    bucket:String(FB.app?.options?.storageBucket||CUT_FILE_STORAGE_BUCKET||""),
    workspaceId:WORKSPACE_ID,
    authenticated:Boolean(FB.user),
    uid:String(FB.user?.uid||"")
  })
});
window.uploadCfr05CuttingFile = async function(jobId, file, onStage){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("saving");
  try {
  if(!canWriteCloud("cutting-file upload"))throw Error("Recovery/read-only mode blocks cutting-file uploads.");
  const uid=FB.user?.uid||"", workspaceId=WORKSPACE_ID, api=window.Cfr04WorkspaceMetadata;
  let membership={valid:false,active:false,role:null,path:null};
  if(uid&&FB.db&&api){
    const path=api.membershipPath(workspaceId,uid),snap=await FB.db.doc(path).get(),data=snap.exists?snap.data():null;
    const validation=api.validateWorkspaceMembershipRecord(data,{uid,workspaceId});
    membership={valid:validation.valid,active:data?.active===true,role:data?.role||null,path};
  }
  return await window.cfr05CloudCuttingFiles.upload({uid,workspaceId,jobId,file,membership,storage:FB.storage,firestore:FB.db,onStage,
    jobExists:id=>(Array.isArray(window.cuttingJobs)&&window.cuttingJobs.some(job=>String(job?.id)===String(id)))||(Array.isArray(window.completedCuttingJobs)&&window.completedCuttingJobs.some(job=>String(job?.id)===String(id)))});
  } finally { firebaseOperation?.release(); }
};
window.getCfr05Membership = async function(){
  const uid=FB.user?.uid||"",workspaceId=WORKSPACE_ID,api=window.Cfr04WorkspaceMetadata;
  if(!uid||!FB.db||!api)return{uid,workspaceId,membership:{valid:false,active:false,role:null,path:null}};
  const path=api.membershipPath(workspaceId,uid),snap=await FB.db.doc(path).get(),data=snap.exists?snap.data():null,validation=api.validateWorkspaceMembershipRecord(data,{uid,workspaceId});
  return{uid,workspaceId,membership:{valid:validation.valid,active:data?.active===true,role:data?.role||null,path}};
};
window.listCfr05CloudFiles = async function(jobId){const auth=await window.getCfr05Membership();return window.cfr05CloudCuttingFiles.listJobFiles({...auth,jobId,firestore:FB.db});};
window.openCfr05CloudFile = async function(jobId,fileId,callbacks = {}){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("loading");
  try {
  const auth=await window.getCfr05Membership(),path=window.Cfr04WorkspaceMetadata.filePath(auth.workspaceId,jobId,fileId);
  return await window.cfr05CloudCuttingFiles.download({...auth,fileDocRef:FB.db.doc(path),expected:{workspaceId:auth.workspaceId,jobId,fileId},storage:FB.storage,fetch:window.fetch.bind(window),AbortController:window.AbortController,setTimeout:window.setTimeout.bind(window),clearTimeout:window.clearTimeout.bind(window),URL:window.URL,openObjectUrl:callbacks.openObjectUrl,displayPreview:callbacks.displayPreview,
    previewDispatch:(extension,buffer)=>{if(extension==="dxf"&&window.dxfPreview){const text=window.dxfPreview.arrayBufferToText(buffer);return window.dxfPreview.renderCadToSvgDataUrl(text)||null;}return null;}});
  } finally { firebaseOperation?.release(); }
};
function getCuttingJobImporterState(){
  const state={};
  Object.defineProperties(state,{
    cuttingJobs:{get:()=>window.cuttingJobs,set:value=>{window.cuttingJobs=value;cuttingJobs=value;}},
    completedCuttingJobs:{get:()=>window.completedCuttingJobs,set:value=>{window.completedCuttingJobs=value;completedCuttingJobs=value;}}
  });
  ["tasksInterval","tasksAsReq","settingsFolders","appConfig","weeklyCostReports","purchases","inventory","inventoryFolders","inventoryMaterials","receiptTrackerWeeks","orderRequests","dailyCutHours","totalHistory","garnetCleanings","pumpEff","maintenanceTasksV2","maintenanceCalendarInstancesV2","maintenanceOccurrencesV2","dashboardLayout","costLayout","jobLayout","deletedItems"].forEach(key=>Object.defineProperty(state,key,{get:()=>window[key]}));
  return state;
}
function createCuttingJobImportPreviewTrace(){
  const report={loadedRevision:Number(window.__loadedCloudRevisionForSaveGuard||0),initialMutationVersion:typeof lastLocalMutationAt==="number"?lastLocalMutationAt:0,samples:[]};
  let previous=null;
  const addSample=sample=>{if(report.samples.length<10)report.samples.push(sample);};
  return{report,addSample,record:phase=>{
    const snapshot=compactStateForStorage(snapshotState({skipLocalFileCacheSync:true}));
    const data=Object.fromEntries(Object.entries(window.CuttingJobImporter.normalizeComparisonState(snapshot)||{}).filter(([key])=>!["syncMeta","saveMeta","syncProcessLog"].includes(key))),signature=stableStringify(data);
    addSample({phase,loadedRevision:Number(window.__loadedCloudRevisionForSaveGuard||0),signatureLength:signature.length,fingerprint:window.CuttingJobImporter.comparisonFingerprint(signature),firstChangedPath:previous?window.CuttingJobImporter.firstDifferencePath(previous,data):""});
    previous=data;
  }};
}
function settleCuttingJobImportPreview(){
  // Cross queued microtasks, two rendering frames, and the following task.
  // This drains already scheduled UI work without invoking a renderer or save.
  return new Promise((resolve,reject)=>{
    let frame=null,task=null,finished=false;
    const finish=error=>{if(finished)return;finished=true;clearTimeout(timeout);if(task!=null)clearTimeout(task);if(frame!=null&&typeof cancelAnimationFrame==="function")cancelAnimationFrame(frame);error?reject(error):resolve();};
    const timeout=setTimeout(()=>finish(Error("Preview preparation render cycle did not settle within 1 second; preview again.")),1000);
    Promise.resolve().then(()=>{
      if(finished)return;
      if(typeof requestAnimationFrame!=="function"){task=setTimeout(()=>finish(),0);return;}
      frame=requestAnimationFrame(()=>{if(finished)return;frame=requestAnimationFrame(()=>{if(finished)return;task=setTimeout(()=>finish(),0);});});
    });
  });
}
// Only receipts issued by a synchronous trusted confirmation click are accepted.
const cuttingJobImportBackupReceipts=new WeakMap();
async function readCuttingJobImportCloudState(){
  let timeout;try{return await Promise.race([readCurrentCloudStateReadOnly(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error("Current cloud read timed out after 30 seconds.")),30000);})]);}finally{clearTimeout(timeout);}
}
async function prepareCuttingJobImportBackup({previewTrace}={}){
  if(!window.cuttingJobImporter?.canPrepareBackup())throw Error("Authenticated current cloud baseline required.");
  const business=value=>Object.fromEntries(Object.entries(window.CuttingJobImporter.normalizeComparisonState(value)||{}).filter(([key])=>!["syncMeta","saveMeta","syncProcessLog"].includes(key)));
  const stable=await window.CuttingJobImporter.stabilizePreviewBaseline({snapshot:()=>compactStateForStorage(snapshotState({skipLocalFileCacheSync:true})),readCloud:readCuttingJobImportCloudState,loadedRevision:()=>window.__loadedCloudRevisionForSaveGuard,localMutationVersion:()=>typeof lastLocalMutationAt==="number"?lastLocalMutationAt:0,settle:settleCuttingJobImportPreview,signature:stableStringify,initialRevision:previewTrace?.report.loadedRevision??window.__loadedCloudRevisionForSaveGuard,initialMutationVersion:previewTrace?.report.initialMutationVersion??(typeof lastLocalMutationAt==="number"?lastLocalMutationAt:0),onSample:previewTrace?.addSample});
  const baseline=stable.baseline;
  if(!window.cuttingJobImporter.canPrepareBackup())throw Object.assign(Error("Authenticated current cloud baseline required."),{previewPreparation:stable.diagnostics});
  const materialSettingsRaw=localStorage.getItem("job_material_pricing_v1");
  let materialSettings=null;try{materialSettings=JSON.parse(materialSettingsRaw||"null");}catch(_){}
  const prepared={baselineSignature:stableStringify(window.CuttingJobImporter.normalizeComparisonState(baseline)),businessSignature:stableStringify(business(baseline)),materialSettingsRaw,revision:stable.revision,diagnostics:stable.diagnostics};
  prepared.download=window.CuttingJobImportDownload.prepare(`omax-cutting-job-import-backup-${Date.now()}.json`,{...baseline,cjiLocalMaterialSettings:materialSettings});
  prepared.validate=()=>{
    if(!window.cuttingJobImporter.canPrepareBackup()||Number(window.__loadedCloudRevisionForSaveGuard||0)!==prepared.revision||localStorage.getItem("job_material_pricing_v1")!==materialSettingsRaw||stableStringify(business(compactStateForStorage(snapshotState({skipLocalFileCacheSync:true}))))!==prepared.businessSignature)throw Error("Prepared backup or local review is stale; preview again.");
  };
  return prepared;
}
window.cuttingJobImporter = window.CuttingJobImporter?.createApi({
  operations:window.OMAXFirebaseOperations,
  xlsx:window.CjiXlsxParser,
  state:getCuttingJobImporterState,
  categories:()=>Array.isArray(window.jobFolders)?window.jobFolders:[],
  materials:()=>window.getLiveJobMaterialSettings?.().materials||[],
  materialSettings:()=>window.getLiveJobMaterialSettings?.()||{wasteFactor:NaN,materials:[]},
  createCategory:name=>addJobFolder(name,typeof window.JOB_ROOT_FOLDER_ID==="string"?window.JOB_ROOT_FOLDER_ID:"jobs_root"),
  removeCategories:ids=>{const removed=new Set(ids);window.jobFolders=window.jobFolders.filter(category=>!removed.has(String(category.id)));jobFolders=window.jobFolders;},
  createMaterial:name=>{let settings;try{settings=JSON.parse(localStorage.getItem("job_material_pricing_v1")||"null");}catch(_){settings=null;}if(!settings||typeof settings!=="object")settings={wasteFactor:10,materials:[]};if(!Array.isArray(settings.materials))settings.materials=[];const material={name:String(name).trim(),density:0.1,pricePerLb:1};settings.materials.push(material);localStorage.setItem("job_material_pricing_v1",JSON.stringify(settings));return material;},
  captureDefinitionState:()=>({categories:structuredClone(window.jobFolders||[]),materialSettingsRaw:localStorage.getItem("job_material_pricing_v1")}),
  restoreDefinitionState:value=>{setJobFolders(value.categories);jobFolders=window.jobFolders;if(value.materialSettingsRaw==null)localStorage.removeItem("job_material_pricing_v1");else localStorage.setItem("job_material_pricing_v1",value.materialSettingsRaw);},
  restoreCategories:value=>{setJobFolders(value);jobFolders=window.jobFolders;},
  restoreMaterials:value=>{let settings;try{settings=JSON.parse(localStorage.getItem("job_material_pricing_v1")||"null");}catch(_){settings=null;}if(!settings||typeof settings!=="object")settings={wasteFactor:10,materials:[]};settings.materials=value;localStorage.setItem("job_material_pricing_v1",JSON.stringify(settings));},
  authenticatedBaseline:()=>Boolean(canWriteCloud("cutting-job import")&&FB.ready&&FB.user&&FB.docRef&&window.__lastLoadedCloudState&&!window.__localBackupOnlyMode),
  revalidateBaseline:async()=>{
    if(!canWriteCloud("cutting-job import")||!FB.docRef||!FB.user)return false;
    const latest=await readCuttingJobImportCloudState();
    const business=state=>Object.fromEntries(Object.entries(window.CuttingJobImporter.normalizeComparisonState(state)||{}).filter(([key])=>!["syncMeta","saveMeta","syncProcessLog"].includes(key)));
    const current=compactStateForStorage(snapshotState({skipLocalFileCacheSync:true}));
    const valid=latest&&Number(latest.syncMeta?.rev||0)===Number(window.__loadedCloudRevisionForSaveGuard||0)&&stableStringify(business(current))===stableStringify(business(latest));
    if(valid)window.__cjiAuthoritativeBaseline=cloneStructured(latest);
    return Boolean(valid);
  },
  backup:async({backupReceipt}={})=>{
    const prepared=backupReceipt&&cuttingJobImportBackupReceipts.get(backupReceipt);
    if(!prepared||backupReceipt.triggerStarted!==true)throw Error("Mandatory backup download could not be started from the confirmation click.");
    cuttingJobImportBackupReceipts.delete(backupReceipt);
    const state=await readCuttingJobImportCloudState();
    if(!state||stableStringify(window.CuttingJobImporter.normalizeComparisonState(state))!==stableStringify(window.CuttingJobImporter.normalizeComparisonState(window.__cjiAuthoritativeBaseline))||stableStringify(window.CuttingJobImporter.normalizeComparisonState(state))!==prepared.baselineSignature||localStorage.getItem("job_material_pricing_v1")!==prepared.materialSettingsRaw)throw Error("Authoritative baseline or backup changed before import; preview again.");
    return true;
  },
  verifyCloud:async({plannedIds,expectedState,expectedCategories})=>{
    const cloud=await readCuttingJobImportCloudState();
    const jobs=[...(cloud?.cuttingJobs||[]),...(cloud?.completedCuttingJobs||[])];
    const unrelated=value=>Object.fromEntries(Object.entries(window.CuttingJobImporter.normalizeComparisonState(value)||{}).filter(([key])=>!["cuttingJobs","completedCuttingJobs","jobFolders","syncMeta","saveMeta","syncProcessLog"].includes(key)));
    return Boolean(cloud)&&stableStringify(cloud.jobFolders)===stableStringify(expectedCategories)&&stableStringify(cloud.cuttingJobs)===stableStringify(expectedState.cuttingJobs)&&stableStringify(cloud.completedCuttingJobs)===stableStringify(expectedState.completedCuttingJobs)&&plannedIds.every(id=>jobs.filter(job=>job.import_event_id===id).length===1)&&stableStringify(unrelated(cloud))===stableStringify(unrelated(window.__cjiAuthoritativeBaseline));
  },
  suspend:reason=>{window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastImportVerificationError=reason;renderRecoveryDiagnosticsPanel();},
  saveCloudNow:options=>saveCloudNow(options)
});
const cuttingJobRepairBackup=async()=>{const state=snapshotState({skipLocalFileCacheSync:true});let materialSettings=null;try{materialSettings=JSON.parse(localStorage.getItem("job_material_pricing_v1")||"null");}catch(_){}if(!exportJsonDownload(`omax-cutting-job-repair-backup-${Date.now()}.json`,{...state,cjiLocalMaterialSettings:materialSettings}))throw new Error("Full-state backup download did not start.");return true;};
const cuttingJobRepairEnv={state:getCuttingJobImporterState,categories:()=>window.jobFolders||[],baseline:()=>window.__lastLoadedCloudState,setCategories:value=>{setJobFolders(value);jobFolders=window.jobFolders;},revalidateBaseline:async()=>{if(!FB.docRef||!FB.user)return false;const state=await readCurrentCloudStateReadOnly();if(!state)return false;return Number(state.syncMeta?.rev||0)===Number((window.__lastLoadedCloudState||{}).syncMeta?.rev||0);},backup:cuttingJobRepairBackup,saveCloudNow:()=>saveCloudNow()};
const runReadOnlyCuttingJobRepairAudit=window.CuttingJobRepair.createReadOnlyAuditRunner(cuttingJobRepairEnv);
window.auditCuttingJobHistoryRepair=()=>({...runReadOnlyCuttingJobRepairAudit(),
  financial:window.OMAXFinancialReconciliation.audit(window.completedCuttingJobs,{profit:computeCuttingJobProfit})});
window.runCuttingJobHistoryRepair=()=>window.CuttingJobRepair.repair(cuttingJobRepairEnv,{confirmed:true});
(function installCuttingJobImporterAdmin(){
  const dialog=document.getElementById("cuttingJobImportAdmin"),close=document.getElementById("cuttingJobImportClose"),file=document.getElementById("cuttingJobImportFile"),previewBtn=document.getElementById("cuttingJobImportPreview"),reviewed=document.getElementById("cuttingJobImportReviewed"),run=document.getElementById("cuttingJobImportRun"),status=document.getElementById("cuttingJobImportStatus"),rows=document.getElementById("cuttingJobImportRows");
  if(!dialog||!close||!file||!previewBtn||!reviewed||!run||!status||!rows||!window.cuttingJobImporter)return;const repairAudit=document.getElementById("cuttingJobRepairAudit"),repairRun=document.getElementById("cuttingJobRepairRun");let parsed=null,classified=null,lastTrigger=null,lastRepairAudit=null,preparedBackup=null,actionBusy=false,actionSuspended=false;const safe=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
  const confirmDialog=document.getElementById("cuttingJobImportConfirm"),confirmRun=document.getElementById("cuttingJobImportConfirmRun"),confirmCancel=document.getElementById("cuttingJobImportConfirmCancel"),confirmMessage=document.getElementById("cuttingJobImportConfirmMessage");
  if(!confirmDialog||!confirmRun||!confirmCancel||!confirmMessage)return;
  const progress=stage=>{rows.dataset.lastImportStage=stage;status.textContent=stage;};
  const discardBackup=()=>{preparedBackup?.download.dispose();preparedBackup=null;};
  const readyRows=()=>Array.isArray(classified)?classified.filter(x=>x.status==="ready"):[],syncRun=()=>{run.disabled=actionBusy||actionSuspended||!preparedBackup||!parsed||!classified||readyRows().length===0||!reviewed.checked||window.cuttingJobImporter.isBusy();},clearReview=()=>{reviewed.checked=false;syncRun();},lock=value=>{close.disabled=value;confirmRun.disabled=value;confirmCancel.disabled=value;file.disabled=value;previewBtn.disabled=value;reviewed.disabled=value;if(value)run.disabled=true;else syncRun();};
  const openDialog=trigger=>{lastTrigger=trigger||null;if(!dialog.open)dialog.showModal();requestAnimationFrame(()=>{try{file.focus({preventScroll:true});}catch(_){file.focus();}});};
  const closeDialog=()=>{if(actionBusy)return;discardBackup();clearReview();if(dialog.open)dialog.close();if(lastTrigger?.isConnected)lastTrigger.focus();lastTrigger=null;};
  document.addEventListener("click",event=>{const trigger=event.target?.closest?.("[data-cutting-job-import-open]");if(trigger){event.preventDefault();openDialog(trigger);}});
  close.addEventListener("click",closeDialog);dialog.addEventListener("cancel",event=>{event.preventDefault();closeDialog();});
  repairAudit?.addEventListener("click",()=>{lastRepairAudit=window.auditCuttingJobHistoryRepair();repairRun.disabled=Boolean(lastRepairAudit.blockingError);status.textContent=lastRepairAudit.blockingError?`Audit blocked: ${lastRepairAudit.blockingError}`:`Read-only audit: ${lastRepairAudit.jobCount} jobs; ${lastRepairAudit.repairPlan.created.length} categories to create; ${lastRepairAudit.repairPlan.renamed.length} to rename; ${lastRepairAudit.repairPlan.assignments.length} assignments reviewed.`;if(lastRepairAudit.legacy1111.jobIds.length||lastRepairAudit.legacy1111.folderIds.length)status.textContent+=" Historical 1111 review required: "+lastRepairAudit.legacy1111.jobIds.length+" jobs, "+lastRepairAudit.legacy1111.folderIds.length+" folders (no migration).";if(lastRepairAudit.categoryOwnershipDiagnostics?.length)status.textContent+=" "+lastRepairAudit.categoryOwnershipDiagnostics.map(item=>item.message).join(" ");rows.dataset.lastRepairAudit=JSON.stringify(lastRepairAudit);});
  repairAudit?.addEventListener("click",async()=>{
    const panel=document.getElementById("cuttingJobFinancialAudit"),captured=lastRepairAudit,financial=captured?.financial;
    if (!panel || !financial) return;
    panel.hidden=false;delete panel.dataset.sourceReady;panel.textContent="Checking retained source evidence against reviewed reference entries…";
    let verified=financial;
    try { verified=await window.OMAXFinancialReconciliation.verifySources(financial); }
    catch (_) { verified={...financial,sourceVerification:null}; }
    if (lastRepairAudit!==captured) return;
    const readLatest=()=>window.OMAXFinancialReconciliation.audit(window.completedCuttingJobs,{profit:computeCuttingJobProfit});
    const latest=readLatest();
    if (JSON.stringify(latest.rows)!==JSON.stringify(financial.rows) || JSON.stringify(latest.previewWindow)!==JSON.stringify(financial.previewWindow)){
      panel.textContent="Loaded records or the local financial date changed. Run the read-only audit again.";return;
    }
    captured.financial=verified;rows.dataset.lastRepairAudit=JSON.stringify(captured);
    panel.innerHTML=renderCuttingJobFinancialAudit(verified);bindCuttingJobFinancialPreview(panel,verified,readLatest);panel.dataset.sourceReady="true";
    status.textContent+=` Financial audit: ${financial.resolved} supported durations resolved; ${financial.durationConflicts} duration reviews; ${financial.duplicateGroups.length} possible cross-import duplicate groups. No financial records changed.`;
  });
  repairRun?.addEventListener("click",async()=>{if(!lastRepairAudit||lastRepairAudit.blockingError||!window.confirm("Download a full backup, repair the audited category assignments, and resequence every cut?"))return;repairRun.disabled=true;status.textContent="Revalidating, backing up, repairing, and saving…";const result=await window.runCuttingJobHistoryRepair();rows.dataset.lastRepairResult=JSON.stringify(result);status.textContent=result.saveCompleted?`Repair saved: ${result.assignments.length} jobs assigned and ${result.resequence.total} cuts numbered.`:result.saveIndeterminate?"Repair save outcome indeterminate. Refresh and read-verify; do not retry.":`Repair not completed: ${result.error}`;lastRepairAudit=null;});
  window.openReviewedCuttingJobImporter=()=>openDialog(null);window.closeReviewedCuttingJobImporter=closeDialog;
  file.addEventListener("change",()=>{discardBackup();parsed=null;classified=null;rows.innerHTML="";clearReview();});reviewed.addEventListener("change",syncRun);
  previewBtn.addEventListener("click",async()=>{if(actionBusy||actionSuspended)return;discardBackup();clearReview();progress("Preparing backup…");if(!file.files?.[0]){status.textContent="Choose an import file.";return;}actionBusy=true;lock(true);let previewTrace=null;delete rows.dataset.lastPreviewPreparation;try{previewTrace=createCuttingJobImportPreviewTrace();previewTrace.record("preview-start");parsed=await window.cuttingJobImporter.parseFile(file.files[0]);previewTrace.record("parsed");classified=window.cuttingJobImporter.preview(parsed);previewTrace.record("classified");const th=(label,cls="")=>`<th class="${cls}">${label}</th>`,td=(value,cls="")=>`<td class="${cls}">${safe(value)}</td>`;rows.innerHTML=`<table><thead><tr>${th("Row","cji-col-number")}${th("Event")}${th("Project")}${th("Category")}${th("Category status")}${th("Raw dimensions")}${th("Length ft","cji-col-number")}${th("Width ft","cji-col-number")}${th("Material","cji-col-material")}${th("Density","cji-col-number")}${th("$/lb","cji-col-number")}${th("Waste","cji-col-number")}${th("Weight lb","cji-col-number")}${th("Material cost","cji-col-number")}${th("Cost status")}${th("Status")}${th("Reasons","cji-col-text")}${th("Warnings","cji-col-text")}${th("Notes","cji-col-text")}</tr></thead><tbody>${classified.map(x=>{const c=x.calculation,material=c.previewMaterialName||x.row.material||"Missing / unresolved",kind=c.materialMatchKind||"unresolved";return `<tr>${td(x.raw.__sourceRowNumber||x.index+1,"cji-col-number")}${td(x.row.import_event_id)}${td(x.row.project_number)}${td(x.categoryResolution.categoryName||x.row.category)}${td(["conflict","ambiguous"].includes(x.categoryResolution.status)?"Conflict / Review":x.categoryResolution.status==="matched"?"Existing":x.status==="ready"?(x.categoryResolution.status==="rename"?"Rename existing":"Will create"):"Review")}${td(c.rawDimensions)}${td(c.pathLengthFt??"—","cji-col-number")}${td(c.pathWidthFt??"—","cji-col-number")}<td class="cji-col-material">${safe(material)}<span class="cji-material-kind">${safe(kind)}</span></td>${td(c.density??"—","cji-col-number")}${td(c.pricePerLb??"—","cji-col-number")}${td(c.wasteFactor==null?"—":`${c.wasteFactor}%`,"cji-col-number")}${td(c.calculatedWeight==null?"—":c.calculatedWeight.toFixed(2),"cji-col-number")}${td(c.calculatedMaterialCost==null?"—":`$${c.calculatedMaterialCost.toFixed(2)}`,"cji-col-number")}${td(c.costStatus)}${td(x.status)}${td(x.reasons.join(" "),"cji-col-text")}${td(x.warnings.join(" "),"cji-col-text")}${td(x.row.review_notes||"—","cji-col-text")}</tr>`;}).join("")}</tbody></table>`;previewTrace.record("rendered");const count=predicate=>classified.filter(predicate).length,plan=window.CuttingJobImporter.definitionPlan(classified),summary=[["Legacy category review",plan.categoryOwnershipDiagnostics.length],["Parsed",classified.length],["Ready",count(x=>x.status==="ready")],["Unresolved",count(x=>x.status==="unresolved")],["A36 assumed",count(x=>x.materialResolution.assumed&&x.materialResolution.status==="matched")],["Exact reuse",count(x=>x.calculation.materialMatchKind==="exact")],["Alias reuse",count(x=>x.calculation.materialMatchKind==="alias")],["RC50 unresolved",count(x=>/^RC50$/i.test(x.row.material)&&x.status==="unresolved")],["Cost complete",count(x=>x.calculation.costStatus==="cost-complete")],["Cost incomplete",count(x=>x.calculation.costStatus==="cost-incomplete")],["Categories create/rename/reuse",`${plan.newCategories.length}/${plan.renamedCategories.length}/${plan.existingCategories.length}`]];rows.dataset.categoryOwnershipReview=JSON.stringify(plan.categoryOwnershipDiagnostics);previewTrace.record("definition-plan");if(readyRows().length){previewTrace.record("prepare-entry");preparedBackup=await prepareCuttingJobImportBackup({previewTrace});if(JSON.stringify(window.cuttingJobImporter.preview(parsed))!==JSON.stringify(classified))throw Error("Reviewed preview changed while preparing backup; preview again.");}rows.dataset.lastPreviewPreparation=JSON.stringify({...preparedBackup?.diagnostics,status:preparedBackup?"ready":"no-ready-rows",samples:previewTrace.report.samples});status.innerHTML=summary.map(([label,value])=>`<span class="cutting-job-import-summary-item"><strong>${safe(label)}:</strong> ${safe(value)}</span>`).join("");}catch(error){rows.dataset.lastPreviewPreparation=JSON.stringify({...(error.previewPreparation||preparedBackup?.diagnostics),status:"blocked",samples:previewTrace?.report.samples||[],error:window.CuttingJobImportDownload.boundedError(error)});discardBackup();parsed=null;classified=null;rows.innerHTML="";status.textContent=`Import stopped — preparing backup: ${window.CuttingJobImportDownload.boundedError(error)}`;}finally{actionBusy=false;clearReview();lock(false);}});
  run.addEventListener("click",()=>{
    const ready=readyRows();if(run.disabled||actionBusy||actionSuspended||!parsed||!reviewed.checked||!ready.length||!preparedBackup)return;
    const plan=window.CuttingJobImporter.definitionPlan(classified);
    confirmMessage.textContent=`Append ${ready.length} ready jobs: ${ready.filter(x=>x.row.record_status==="active").length} active, ${ready.filter(x=>x.row.record_status==="completed").length} completed. Create ${plan.newCategories.length}, rename ${plan.renamedCategories.length}, and reuse ${plan.existingCategories.length} categories. ${plan.renamedCategories.map(change=>change.from+" -> "+change.to+" ("+change.id+")").join("; ")} ${classified.filter(x=>x.status==="unresolved").length} unresolved rows remain excluded.`;
    confirmDialog.showModal();
  });
  confirmCancel.addEventListener("click",()=>{if(!actionBusy){confirmDialog.close();clearReview();}});
  confirmDialog.addEventListener("cancel",event=>{event.preventDefault();if(!actionBusy){confirmDialog.close();clearReview();}});
  confirmRun.addEventListener("click",async event=>{
    if(actionBusy||actionSuspended||!preparedBackup||!reviewed.checked||!parsed)return;
    actionBusy=true;lock(true);let stage="Preparing backup…",submissionStarted=false;
    const report=value=>{stage=value;progress(value);};
    try{
      report(stage);preparedBackup.validate();
      if(JSON.stringify(window.cuttingJobImporter.preview(parsed))!==JSON.stringify(classified))throw Error("Reviewed preview changed; preview again.");
      report("Downloading backup…");
      // No await, timer, cloud read, or native confirm between this trusted click and trigger.
      const backupReceipt=preparedBackup.download.trigger(event);
      cuttingJobImportBackupReceipts.set(backupReceipt,preparedBackup);
      rows.dataset.lastBackupResult=JSON.stringify(backupReceipt);
      confirmDialog.close();submissionStarted=true;
      const result=await window.cuttingJobImporter.submit(parsed,{confirmed:true,reviewedPreview:classified,backupReceipt,expectedRevision:preparedBackup.revision,onProgress:report});
      rows.dataset.lastImportResult=JSON.stringify({...result,saveError:window.CuttingJobImportDownload.boundedError(result.saveError)});
      actionSuspended=result.saveIndeterminate||result.rollbackReviewRequired||false;
      progress(result.saveCompleted?`Import complete — ${result.importedEventIds.length} reviewed jobs. Backup download started; check browser Downloads.`:actionSuspended?"Import suspended — save outcome requires refresh and read verification; do not retry.":`Import stopped — ${stage}: ${window.CuttingJobImportDownload.boundedError(result.saveError)}`);
    }catch(error){
      if(submissionStarted){actionSuspended=true;window.__autosaveDisabled=true;window.__recoveryInspectMode=true;}
      const message=`Import ${actionSuspended?"suspended":"stopped"} — ${stage}: ${window.CuttingJobImportDownload.boundedError(error)}`;
      progress(message);rows.dataset.lastImportResult=JSON.stringify({stage,saveError:window.CuttingJobImportDownload.boundedError(error),saveIndeterminate:actionSuspended});
    }finally{
      discardBackup();actionBusy=false;clearReview();lock(actionSuspended);close.disabled=false;if(confirmDialog.open)confirmDialog.close();
    }
  });
})();

/* ======================== HISTORY ========================= */
const HISTORY_LIMIT = 50;
const undoStack = [];
const redoStack = [];
let currentSnapshotJSON = null;
let suppressHistory = false;
let skipNextHistoryCapture = false;
let historyApplicationInProgress = false;

function syncRenderTotalsFromHistory(){
  const len = Array.isArray(totalHistory) ? totalHistory.length : 0;
  const last = len ? totalHistory[len - 1] : null;
  const prev = len > 1 ? totalHistory[len - 2] : null;

  const curHours = last != null ? Number(last.hours) : NaN;
  const prevHours = prev != null ? Number(prev.hours) : NaN;

  const cur = Number.isFinite(curHours) ? curHours : null;
  const prevVal = Number.isFinite(prevHours) ? prevHours : null;
  const delta = (cur != null && prevVal != null) ? Math.max(0, cur - prevVal) : null;

  RENDER_TOTAL = cur;
  RENDER_DELTA = delta;
  window.RENDER_TOTAL = RENDER_TOTAL;
  window.RENDER_DELTA = RENDER_DELTA;
}

function resetHistoryToCurrent(options={}){
  try {
    currentSnapshotJSON = JSON.stringify(options.authoritativeState??snapshotState());
  } catch (err) {
    console.warn("Failed to seed history snapshot:", err);
    currentSnapshotJSON = null;
  }
  undoStack.length = 0;
  redoStack.length = 0;
  syncRenderTotalsFromHistory();
}

function captureHistorySnapshot(){
  if (suppressHistory) return;
  if (activeCuttingJobHistoryMutation){
    activeCuttingJobHistoryMutation.historySnapshots.push(cloneStructured(snapshotState({ skipLocalFileCacheSync:true })));
    return;
  }
  if (skipNextHistoryCapture){
    skipNextHistoryCapture = false;
    return;
  }
  try {
    captureHistoryState(JSON.stringify(snapshotState()));
  } catch (err) {
    console.warn("History capture failed:", err);
  }
}

function captureHistoryState(nextSnapshot){
  if (nextSnapshot === currentSnapshotJSON) return;
  if (currentSnapshotJSON){
    undoStack.push(currentSnapshotJSON);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  }
  currentSnapshotJSON = nextSnapshot;
  redoStack.length = 0;
}

async function applyHistorySnapshot(json, onConfirmed = null){
  if (!json) return false;
  if(window.inventoryDeletionApi?.isBusy()||window.maintenanceCalendarCancellationApi?.isBusy()||window.maintenanceTaskDeletionApi?.isBusy()){toast("A verified archive/calendar operation is pending; history was not changed.");return false;}
  if (cuttingJobDeletionInProgress){ toast("A cutting-job operation is still saving; history was not changed."); return false; }
  let data;
  try {
    data = JSON.parse(json);
  } catch (err) {
    console.warn("Could not parse history snapshot:", err);
    return false;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)){ toast("History snapshot is invalid; nothing was changed."); return false; }
  const current = compactStateForStorage(snapshotState({ skipLocalFileCacheSync:true }));
  const removed = [], added = [];
  for (const collection of ["cuttingJobs", "completedCuttingJobs"]){
    if (!Array.isArray(data[collection])){ toast("History contains invalid cutting-job state; nothing was changed."); return false; }
    const previousIds = new Set(current[collection].map(job => String(job?.id)));
    const nextIds = new Set(data[collection].map(job => String(job?.id)));
    current[collection].filter(job => !nextIds.has(String(job?.id))).forEach(job => removed.push({ collection, id:String(job.id) }));
    data[collection].filter(job => !previousIds.has(String(job?.id))).forEach(job => added.push({ collection, id:String(job.id) }));
    if (previousIds.size !== current[collection].length || nextIds.size !== data[collection].length){ toast("History job identity is ambiguous; nothing was changed."); return false; }
  }
  if (removed.length || added.length){
    let result;
    if (removed.length === 1 && !added.length) result = await deleteCuttingJob(removed[0].collection, removed[0].id, data);
    else if (added.length === 1 && !removed.length) result = await restoreCuttingJobHistory(added[0].collection, added[0].id, data);
    else { toast("History cannot remove or transfer multiple cutting jobs; nothing was changed."); return false; }
    if (!result.saved){ toast(result.error || "History change was not confirmed."); return false; }
    if (onConfirmed) onConfirmed();
    currentSnapshotJSON = JSON.stringify(result.historyBaseline || snapshotState({ skipLocalFileCacheSync:true }));
    for (const snapshot of (result.historySnapshots || [])) recordCuttingJobHistorySnapshot(snapshot);
    recordCuttingJobHistorySnapshot(snapshotState({ skipLocalFileCacheSync:true }));
    if (typeof route === "function"){ try { route(); } catch (error){ console.warn("Route after confirmed job history failed", error); } }
    return true;
  }
  // History retains the same default protected-data checks before adoption;
  // this is a preflight, never an exemption for a whole historical snapshot.
  const pending = compactStateForStorage(data);
  const preflight = validateProtectedSavePreflight({ baselineState:window.__lastLoadedCloudState, latestRemoteState:window.__lastLoadedCloudState,
    pendingState:pending, localBackupState:readLocalStateBackup(), windowState:buildWindowProtectedStateForCoverage(),
    coverageReport:getSaveSchemaCoverageReport({ pendingSnapshot:pending }), reason:"history application", allowFirstRun:false });
  if (preflight.blocked || detectDangerousProtectedFieldReduction(window.__lastLoadedCloudState, pending).blocked || scanAuthoritativeCutFileContent(data).contaminated){
    toast("Protected-data history change was rejected; nothing was changed."); return false;
  }
  suppressHistory = true;
  try {
    adoptState(data);
    currentSnapshotJSON = json;
  } catch (err) {
    console.warn("Failed to apply history snapshot:", err);
    return false;
  } finally {
    suppressHistory = false;
  }
  if (typeof route === "function") {
    try { route(); } catch (err) { console.warn("Route after history failed:", err); }
  }
  skipNextHistoryCapture = true;
  saveCloudDebounced();
  if (onConfirmed) onConfirmed();
  return true;
}

async function undoLastChange(){
  if (historyApplicationInProgress) return false;
  if (!undoStack.length){
    toast("Nothing to undo");
    return false;
  }
  const target = undoStack[undoStack.length - 1];
  const previous = currentSnapshotJSON;
  historyApplicationInProgress = true;
  try { if (await applyHistorySnapshot(target, ()=>{
    if (undoStack[undoStack.length - 1] !== target) return;
    undoStack.pop();
    if (previous){
      redoStack.push(previous);
      if (redoStack.length > HISTORY_LIMIT) redoStack.shift();
    }
  })){
    toast("Undid last change");
    return true;
  }
  return false;
  } finally { historyApplicationInProgress = false; }
}

async function redoLastUndo(){
  if (historyApplicationInProgress) return false;
  if (!redoStack.length){
    toast("Nothing to redo");
    return false;
  }
  const target = redoStack[redoStack.length - 1];
  const previous = currentSnapshotJSON;
  historyApplicationInProgress = true;
  try { if (await applyHistorySnapshot(target, ()=>{
    if (redoStack[redoStack.length - 1] !== target) return;
    redoStack.pop();
    if (previous){
      undoStack.push(previous);
      if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    }
  })){
    toast("Redid change");
    return true;
  }
  return false;
  } finally { historyApplicationInProgress = false; }
}

resetHistoryToCurrent();

/* ======= Minimal folder model used by the explorer UI ======= */
setSettingsFolders(window.settingsFolders || window.folders);

/* ================ Explorer helper functions ================= */
function childrenFolders(parentId){
  const key = String(parentId ?? "");
  const folders = Array.isArray(window.settingsFolders) ? window.settingsFolders : [];
  return folders.filter(f => String((f?.parent ?? "")) === key);
}

function topTasksInCat(folderId){
  switch (folderId) {
    case "interval": return tasksInterval;
    case "asreq":    return tasksAsReq;
    default:         return tasksInterval.concat(tasksAsReq);
  }
}

/* Ensure every task carries a category tag used by calendar/explorer */
function ensureTaskCategories(){
  if(window.__inventoryIdentityRecoveryDisplay)return;
  tasksInterval.forEach(t => {
    if (!t) return;
    if (!t.cat) t.cat = "interval";
    if (!Array.isArray(t.completedDates)) t.completedDates = [];
    if (typeof window.normalizeTaskRecurrence === "function"){
      try { window.normalizeTaskRecurrence(t); } catch (_err){}
    }
  });
  tasksAsReq.forEach(t =>    {
    if (!t) return;
    if (!t.cat) t.cat = "asreq";
    if (typeof window.normalizeTaskRecurrence === "function"){
      try { window.normalizeTaskRecurrence(t); } catch (_err){}
    }
  });
}

function detectMaintenanceRecordSystem(record){
  if (!record || typeof record !== "object") return "legacy";
  if (record.system === "v2") return "v2";
  if ("eventType" in record || "effectiveDateISO" in record || "recordedAtISO" in record || "payload" in record) return "v2";
  if (Number(record.schemaVersion) >= 2) return "v2";
  return "legacy";
}

function createMaintenanceCompatibilityRow(base){
  const lifecycleStatus = base.lifecycleStatus != null ? String(base.lifecycleStatus) : (base.status || "unknown");
  return {
    streamId: base.streamId || "",
    sourceSystem: base.sourceSystem || "legacy",
    taskId: base.taskId || null,
    taskName: base.taskName || "",
    instanceId: base.instanceId || null,
    occurrenceId: base.occurrenceId || null,
    rootOccurrenceId: base.rootOccurrenceId || null,
    eventId: base.eventId || base.occurrenceId || null,
    originalDateISO: normalizeDateISO(base.originalDateISO || base.dateISO || ""),
    displayDateISO: normalizeDateISO(base.displayDateISO || base.effectiveDateISO || base.dateISO || ""),
    effectiveDateISO: normalizeDateISO(base.effectiveDateISO || base.displayDateISO || base.dateISO || ""),
    dateISO: normalizeDateISO(base.dateISO || base.effectiveDateISO || ""),
    status: base.status || lifecycleStatus,
    lifecycleStatus,
    eventType: base.eventType || null,
    eventRecordedAtISO: normalizeDateISO(base.eventRecordedAtISO || base.recordedAtISO || "") || null,
    isCompleted: base.isCompleted === true,
    isRemoved: base.isRemoved === true,
    isMoved: base.isMoved === true,
    isStoppedChain: base.isStoppedChain === true,
    repeatBasis: base.repeatBasis || null,
    repeatInterval: base.repeatInterval ?? null,
    instanceMode: base.instanceMode || null,
    loggedHours: base.loggedHours != null && Number.isFinite(Number(base.loggedHours)) ? Number(base.loggedHours) : (base.hours != null && Number.isFinite(Number(base.hours)) ? Number(base.hours) : null),
    note: base.note != null ? String(base.note) : null,
    hours: base.hours != null && Number.isFinite(Number(base.hours)) ? Number(base.hours) : null,
    categoryRef: base.categoryRef || null,
    categoryId: base.categoryId || base.categoryRef || null,
    inventoryRef: base.inventoryRef || null,
    costRef: base.costRef ?? null,
    partsCostSnapshot: base.partsCostSnapshot ?? null,
    calendarOnly: base.calendarOnly === true,
    settingsTaskId: base.settingsTaskId || null,
    linkRef: base.linkRef || null,
    provenance: base.provenance && typeof base.provenance === "object" ? { ...base.provenance } : {}
  };
}

function normalizeLegacyMaintenanceTask(task, mode){
  if (!task || typeof task !== "object") return null;
  const taskId = task.id != null ? String(task.id) : "";
  if (!taskId) return null;
  return createMaintenanceCompatibilityRow({
    streamId: `legacy-task:${mode}:${taskId}`,
    sourceSystem: "legacy",
    taskId,
    taskName: String(task.name || "").trim(),
    instanceId: null,
    occurrenceId: null,
    dateISO: normalizeDateISO(task.calendarDateISO || task.nextDueISO || task.lastDoneISO || ""),
    status: "task_definition",
    instanceMode: mode === "asreq" ? "one_time" : "repeat",
    note: null,
    hours: null,
    categoryRef: task.cat != null ? String(task.cat) : null,
    inventoryRef: task.inventoryId != null ? String(task.inventoryId) : null,
    costRef: task.price != null ? Number(task.price) : null,
    linkRef: task.storeLink != null ? String(task.storeLink) : null,
    provenance: {
      taskMode: mode,
      taskId,
      sourceField: "tasksInterval/tasksAsReq"
    }
  });
}

function buildMaintenanceCompatibilityStream(){
  const out = [];
  const normalizeLegacyEvents = (task, mode)=>{
    if (!task || typeof task !== "object") return;
    const taskId = task.id != null ? String(task.id) : "";
    if (!taskId) return;
    const taskName = String(task.name || "").trim();
    const instanceMode = mode === "asreq" ? "one_time" : "repeat";
    const categoryRef = task.cat != null ? String(task.cat) : null;
    const inventoryRef = task.inventoryId != null ? String(task.inventoryId) : null;
    const costRef = task.price != null ? Number(task.price) : null;
    const linkRef = task.storeLink != null ? String(task.storeLink) : null;
    const instanceId = task.templateId != null ? String(task.templateId) : null;
    const variant = task.variant != null ? String(task.variant) : null;
    const common = { sourceSystem: "legacy", taskId, taskName, instanceMode, categoryRef, inventoryRef, costRef, linkRef, instanceId };
    const pushEvent = (input)=> out.push(createMaintenanceCompatibilityRow({ ...common, ...input }));

    if (task.calendarDateISO){
      pushEvent({
        streamId: `legacy-calendar:${mode}:${taskId}:${task.calendarDateISO}`,
        status: "scheduled",
        eventType: "scheduled",
        dateISO: task.calendarDateISO,
        provenance: { sourceField: "calendarDateISO", taskMode: mode, taskId, templateId: instanceId, variant }
      });
    }
    (Array.isArray(task.completedDates) ? task.completedDates : []).forEach((date, idx)=>{
      pushEvent({
        streamId: `legacy-completed:${mode}:${taskId}:${idx}:${String(date)}`,
        occurrenceId: `legacy-completed:${taskId}:${String(date)}:${idx}`,
        status: "completed",
        eventType: "completed",
        dateISO: date,
        provenance: { sourceField: "completedDates", index: idx, taskMode: mode, taskId, templateId: instanceId, variant }
      });
    });
    (Array.isArray(task.manualHistory) ? task.manualHistory : []).forEach((entry, idx)=>{
      const dateISO = entry && typeof entry === "object" ? (entry.dateISO || entry.date || entry.doneDateISO) : entry;
      const note = entry && typeof entry === "object" ? (entry.note || entry.notes || null) : null;
      const hours = entry && typeof entry === "object" ? (entry.hours ?? entry.timeHours ?? null) : null;
      pushEvent({
        streamId: `legacy-manual:${mode}:${taskId}:${idx}`,
        occurrenceId: `legacy-manual:${taskId}:${idx}`,
        status: "completed",
        eventType: "manual_history",
        dateISO,
        note,
        hours,
        provenance: { sourceField: "manualHistory", index: idx, rawId: entry && entry.id != null ? String(entry.id) : null, taskMode: mode, taskId, templateId: instanceId, variant }
      });
    });
    (Array.isArray(task.removedOccurrences) ? task.removedOccurrences : []).forEach((entry, idx)=>{
      const dateISO = entry && typeof entry === "object" ? (entry.dateISO || entry.date || entry.when) : entry;
      pushEvent({
        streamId: `legacy-removed:${mode}:${taskId}:${idx}`,
        occurrenceId: `legacy-removed:${taskId}:${idx}`,
        status: "removed",
        eventType: "removed",
        dateISO,
        provenance: { sourceField: "removedOccurrences", index: idx, taskMode: mode, taskId, templateId: instanceId, variant }
      });
    });
    const notesMap = task.occurrenceNotes && typeof task.occurrenceNotes === "object" ? task.occurrenceNotes : {};
    Object.entries(notesMap).forEach(([dateKey, note])=>{
      pushEvent({
        streamId: `legacy-note:${mode}:${taskId}:${dateKey}`,
        occurrenceId: `legacy-note:${taskId}:${dateKey}`,
        status: "annotated",
        eventType: "note",
        dateISO: dateKey,
        note,
        provenance: { sourceField: "occurrenceNotes", key: dateKey, taskMode: mode, taskId, templateId: instanceId, variant }
      });
    });
    const hoursMap = task.occurrenceHours && typeof task.occurrenceHours === "object" ? task.occurrenceHours : {};
    Object.entries(hoursMap).forEach(([dateKey, hours])=>{
      pushEvent({
        streamId: `legacy-hours:${mode}:${taskId}:${dateKey}`,
        occurrenceId: `legacy-hours:${taskId}:${dateKey}`,
        status: "annotated",
        eventType: "hours",
        dateISO: dateKey,
        hours,
        provenance: { sourceField: "occurrenceHours", key: dateKey, taskMode: mode, taskId, templateId: instanceId, variant }
      });
    });
  };
  const intervalList = window.OMAXMaintenanceTaskArchive?.historicalTasks(window,"interval") || window.tasksInterval || [];
  const asReqList = window.OMAXMaintenanceTaskArchive?.historicalTasks(window,"asreq") || window.tasksAsReq || [];
  intervalList.forEach(task => {
    const row = normalizeLegacyMaintenanceTask(task, "interval");
    if (row) out.push(row);
    normalizeLegacyEvents(task, "interval");
  });
  asReqList.forEach(task => {
    const row = normalizeLegacyMaintenanceTask(task, "asreq");
    if (row) out.push(row);
    normalizeLegacyEvents(task, "asreq");
  });

  const v2Tasks = Array.isArray(window.maintenanceTasksV2) ? window.maintenanceTasksV2 : [];
  const v2Instances = Array.isArray(window.maintenanceCalendarInstancesV2) ? window.maintenanceCalendarInstancesV2 : [];
  const v2Occurrences = Array.isArray(window.maintenanceOccurrencesV2) ? window.maintenanceOccurrencesV2 : [];
  const taskMap = new Map();
  v2Tasks.forEach(task => {
    if (!task || typeof task !== "object") return;
    const id = task.id != null ? String(task.id) : "";
    if (!id) return;
    taskMap.set(id, window.OMAXMaintenanceTaskArchive?.displayTask(window,task) || task);
  });
  const instanceMap = new Map();
  v2Instances.forEach(instance => {
    if (!instance || typeof instance !== "object") return;
    const id = instance.id != null ? String(instance.id) : "";
    if (!id) return;
    instanceMap.set(id, instance);
  });

  const v2RootGroups = new Map();
  v2Occurrences.forEach((event, idx) => {
    if (!event || typeof event !== "object") return;
    if (detectMaintenanceRecordSystem(event) !== "v2") return;
    const rootOccurrenceId = event.rootOccurrenceId != null ? String(event.rootOccurrenceId) : "";
    if (!rootOccurrenceId) return;
    const list = v2RootGroups.get(rootOccurrenceId) || [];
    list.push({ event, idx });
    v2RootGroups.set(rootOccurrenceId, list);
  });

  let completedRowsEmitted = 0;
  let scheduledUncompletedRootsSkipped = 0;
  let removedSkippedRootsSkipped = 0;
  let movedCompletedRowsEmitted = 0;
  let duplicateRootsSkipped = 0;
  const emittedRoots = new Set();

  v2RootGroups.forEach((entries, rootOccurrenceId) => {
    const sorted = entries.slice().sort((a, b) => {
      const aTime = Date.parse(String(a.event.recordedAtISO || ""));
      const bTime = Date.parse(String(b.event.recordedAtISO || ""));
      const aValid = Number.isFinite(aTime);
      const bValid = Number.isFinite(bTime);
      if (aValid && bValid && aTime !== bTime) return aTime - bTime;
      if (aValid && !bValid) return -1;
      if (!aValid && bValid) return 1;
      return b.idx - a.idx;
    });
    const firstEvent = sorted[0]?.event || null;
    if (!firstEvent) return;
    const instanceId = firstEvent.instanceId != null ? String(firstEvent.instanceId) : "";
    const inst = instanceMap.get(instanceId) || null;
    const taskId = firstEvent.taskId != null ? String(firstEvent.taskId) : (inst && inst.taskId != null ? String(inst.taskId) : "");
    const task = taskMap.get(taskId) || null;

    const rootDateHint = String(rootOccurrenceId).match(/(\d{4}-\d{2}-\d{2})/)?.[1] || "";
    let originalDateISO = normalizeDateISO(firstEvent.originalDateISO || firstEvent.effectiveDateISO || firstEvent.dateISO || rootDateHint || "");
    let displayDateISO = normalizeDateISO(firstEvent.displayDateISO || firstEvent.effectiveDateISO || firstEvent.dateISO || originalDateISO || "");
    let effectiveDateISO = normalizeDateISO(firstEvent.effectiveDateISO || displayDateISO || originalDateISO || "");
    let lifecycleStatus = "scheduled";
    let note = null;
    let loggedHours = null;
    let partsCostSnapshot = null;
    let recoveryProvenance = null;
    let isMoved = false;
    let isStoppedChain = inst && String(inst.status || "") === "stopped";
    let latestEventType = null;
    let latestRecordedAtISO = null;
    const resolvedEventIds = [];

    sorted.forEach(({ event }) => {
      const eventType = String(event.eventType || event.type || "");
      latestEventType = eventType || latestEventType;
      latestRecordedAtISO = event.recordedAtISO || latestRecordedAtISO;
      if (event.id != null) resolvedEventIds.push(String(event.id));
      if (event.partsCostSnapshot != null && Number.isFinite(Number(event.partsCostSnapshot)) && Number(event.partsCostSnapshot) >= 0) partsCostSnapshot = Number(event.partsCostSnapshot);
      if (event.importProvenance) recoveryProvenance = event.importProvenance;

      const nextOriginal = normalizeDateISO(event.originalDateISO || event.payload?.originalDateISO || "");
      if (nextOriginal) originalDateISO = nextOriginal;
      const nextEffective = normalizeDateISO(event.effectiveDateISO || event.dateISO || "");
      if (nextEffective) effectiveDateISO = nextEffective;
      if (!displayDateISO) displayDateISO = effectiveDateISO || originalDateISO;

      if (eventType === "moved") {
        const movedTo = normalizeDateISO(event.payload?.toDateISO || event.displayDateISO || event.effectiveDateISO || "");
        if (movedTo) {
          displayDateISO = movedTo;
          isMoved = true;
        }
      }
      if (eventType === "note_set" && event.payload && event.payload.note != null) note = String(event.payload.note);
      else if (event.note != null) note = String(event.note);

      const payloadHours = event.payload && event.payload.hours;
      if ((eventType === "hours_set" || eventType === "completed") && Object.hasOwn(event.payload || {}, "hours")) loggedHours = payloadHours == null || payloadHours === "" ? null : (Number.isFinite(Number(payloadHours)) ? Number(payloadHours) : loggedHours);
      else if (event.loggedHours != null && Number.isFinite(Number(event.loggedHours))) loggedHours = Number(event.loggedHours);
      else if (event.hours != null && Number.isFinite(Number(event.hours))) loggedHours = Number(event.hours);

      if (eventType === "completed") lifecycleStatus = "completed";
      if (eventType === "uncompleted") lifecycleStatus = "scheduled";
      if (eventType === "removed") lifecycleStatus = "removed";
      if (eventType === "skipped") lifecycleStatus = "skipped";
      if (eventType === "stopped" || event.lifecycleStatus === "stopped") isStoppedChain = true;
      if (event.lifecycleStatus === "completed") lifecycleStatus = "completed";
      if (event.lifecycleStatus === "scheduled") lifecycleStatus = "scheduled";
      if (event.lifecycleStatus === "removed") lifecycleStatus = "removed";
      if (event.lifecycleStatus === "skipped") lifecycleStatus = "skipped";
      if (["canceled", "cancelled"].includes(eventType) || ["canceled", "cancelled"].includes(event.lifecycleStatus)) lifecycleStatus = "removed";
    });

    if (!displayDateISO) displayDateISO = normalizeDateISO(effectiveDateISO || originalDateISO || "");
    if (!effectiveDateISO) effectiveDateISO = normalizeDateISO(displayDateISO || originalDateISO || "");
    if (!originalDateISO) originalDateISO = normalizeDateISO(effectiveDateISO || displayDateISO || rootDateHint || "");

    if (lifecycleStatus === "removed" || lifecycleStatus === "skipped") {
      removedSkippedRootsSkipped += 1;
      return;
    }
    if (lifecycleStatus !== "completed") {
      scheduledUncompletedRootsSkipped += 1;
      return;
    }
    if (emittedRoots.has(rootOccurrenceId)) {
      duplicateRootsSkipped += 1;
      return;
    }
    emittedRoots.add(rootOccurrenceId);

    const repeatRule = inst && inst.repeatRule && typeof inst.repeatRule === "object" ? inst.repeatRule : null;
    const repeatBasis = (repeatRule && repeatRule.basis) || inst?.repeatBasis || firstEvent.repeatBasis || task?.repeatBasis || null;
    const repeatInterval = repeatBasis === "machine_hours"
      ? (repeatRule && repeatRule.intervalHours != null ? repeatRule.intervalHours : (inst?.repeatInterval ?? firstEvent.repeatInterval ?? task?.repeatInterval ?? null))
      : (repeatRule && repeatRule.every != null ? repeatRule.every : (inst?.repeatInterval ?? firstEvent.repeatInterval ?? task?.repeatInterval ?? null));

    out.push(createMaintenanceCompatibilityRow({
      streamId: `v2-occurrence:${rootOccurrenceId}`,
      sourceSystem: "v2",
      taskId: taskId || null,
      taskName: String((window.OMAXMaintenanceTaskArchive?.deletedFor(window,task) && task.name) || firstEvent.taskName || (task && task.name) || "").trim(),
      instanceId: instanceId || null,
      occurrenceId: rootOccurrenceId,
      rootOccurrenceId,
      originalDateISO,
      displayDateISO,
      effectiveDateISO,
      dateISO: displayDateISO,
      status: lifecycleStatus,
      lifecycleStatus,
      eventType: latestEventType,
      eventRecordedAtISO: latestRecordedAtISO || null,
      isCompleted: lifecycleStatus === "completed",
      isRemoved: lifecycleStatus === "removed",
      isMoved,
      isStoppedChain,
      repeatBasis,
      repeatInterval,
      instanceMode: inst && inst.instanceMode ? String(inst.instanceMode) : null,
      loggedHours,
      note,
      categoryRef: task && (task.categoryRef ?? task.folderId) != null ? String(task.categoryRef ?? task.folderId) : null,
      categoryId: task && (task.categoryId ?? task.cat) != null ? String(task.categoryId ?? task.cat) : null,
      inventoryRef: task && task.inventoryRef != null ? String(task.inventoryRef) : (task && task.inventoryId != null ? String(task.inventoryId) : null),
      partsCostSnapshot,
      costRef: partsCostSnapshot ?? (task && (task.cost ?? task.price ?? task.costProfileId) != null ? (task.cost ?? task.price ?? task.costProfileId) : null),
      calendarOnly: recoveryProvenance?.route === "calendar_only",
      settingsTaskId: task?.legacyTaskId || null,
      provenance: {
        importProvenance: recoveryProvenance,
        sourceArrays: ["maintenanceTasksV2", "maintenanceCalendarInstancesV2", "maintenanceOccurrencesV2"],
        sourceField: "maintenanceOccurrencesV2",
        taskId: taskId || null,
        instanceId: instanceId || null,
        rootOccurrenceId,
        resolvedEventIds,
        groupedEventCount: sorted.length,
        originalDateISO,
        displayDateISO,
        taskRecordSystem: task ? detectMaintenanceRecordSystem(task) : null,
        instanceRecordSystem: inst ? detectMaintenanceRecordSystem(inst) : null,
        occurrenceRecordSystem: "v2"
      }
    }));

    completedRowsEmitted += 1;
    if (isMoved) movedCompletedRowsEmitted += 1;
  });
  if (window.DEBUG_MODE){
    console.debug("[maintenance-v2-reporting]", {
      v2TasksCount: v2Tasks.length,
      v2InstancesCount: v2Instances.length,
      v2OccurrencesCount: v2Occurrences.length,
      rootGroupsCount: v2RootGroups.size,
      completedRowsEmitted,
      scheduledUncompletedRootsSkipped,
      removedSkippedRootsSkipped,
      movedCompletedRowsEmitted,
      duplicateRootsSkipped
    });
  }
  return out;
}

window.detectMaintenanceRecordSystem = detectMaintenanceRecordSystem;
window.buildMaintenanceCompatibilityStream = buildMaintenanceCompatibilityStream;
function runMaintenanceV2SafetyChecks(){
  const result = { ok: true, errors: [], warnings: [], info: [], counts: {} };
  const push = (bucket, code, message, meta)=> result[bucket].push({ code, message, meta: meta || null });
  const arraysToCheck = ["maintenanceTasksV2","maintenanceCalendarInstancesV2","maintenanceOccurrencesV2","tasksInterval","tasksAsReq","cuttingJobs","completedCuttingJobs","inventory","receiptTrackerWeeks","dailyCutHours"];
  arraysToCheck.forEach(key => {
    if (!Array.isArray(window[key])) push("warnings", "missing_array", `${key} is missing or not an array`, { key, type: typeof window[key] });
  });
  const inventoryMaterialsValue = window.inventoryMaterials;
  if (!(Array.isArray(inventoryMaterialsValue) || (inventoryMaterialsValue && typeof inventoryMaterialsValue === "object"))){
    push("warnings", "missing_inventory_materials", "inventoryMaterials is missing or not a valid object/array", { type: typeof inventoryMaterialsValue });
  }
  const maintenancePreference = (typeof window.getMaintenanceCalendarNewRecordsSystem === "function")
    ? window.getMaintenanceCalendarNewRecordsSystem()
    : "v2";
  const v2PreferenceActive = maintenancePreference === "v2";
  const suspiciousLegacyActiveCount = (()=>{
    const lists = [Array.isArray(window.tasksInterval) ? window.tasksInterval : [], Array.isArray(window.tasksAsReq) ? window.tasksAsReq : []];
    let count = 0;
    lists.forEach(list => list.forEach(task => {
      if (!task || typeof task !== "object") return;
      if (String(task.variant || "").toLowerCase() !== "instance") return;
      const done = Array.isArray(task.completedDates) && task.completedDates.length > 0;
      if (!done) count += 1;
    }));
    return count;
  })();
  const inventoryMaterialsCount = (()=>{
    if (Array.isArray(inventoryMaterialsValue)) return inventoryMaterialsValue.length;
    if (!inventoryMaterialsValue || typeof inventoryMaterialsValue !== "object") return 0;
    const types = Array.isArray(inventoryMaterialsValue.types) ? inventoryMaterialsValue.types.length : 0;
    const rows = Array.isArray(inventoryMaterialsValue.rows) ? inventoryMaterialsValue.rows.length : 0;
    const cols = Array.isArray(inventoryMaterialsValue.columns) ? inventoryMaterialsValue.columns.length : 0;
    return Math.max(types, rows, cols, Object.keys(inventoryMaterialsValue).length);
  })();
  const tasks = Array.isArray(window.maintenanceTasksV2) ? window.maintenanceTasksV2 : [];
  const instances = Array.isArray(window.maintenanceCalendarInstancesV2) ? window.maintenanceCalendarInstancesV2 : [];
  const occurrences = Array.isArray(window.maintenanceOccurrencesV2) ? window.maintenanceOccurrencesV2 : [];
  const taskMap = new Map(tasks.filter(t => t && t.id != null).map(t => [String(t.id), t]));
  const instanceMap = new Map(instances.filter(i => i && i.id != null).map(i => [String(i.id), i]));
  const occurrenceEventsByRoot = new Map();
  const occurrenceLifecycleEventTypes = new Set(["completed","uncompleted","moved","removed","skipped","note_set","hours_set"]);
  const lifecycleEventTypes = new Set(["completed","uncompleted","scheduled","removed","skipped"]);
  const chainEventTypes = new Set(["repeat_started","stopped"]);
  const activeCompletedRoots = new Set();
  const orphanCompletedRoots = new Set();
  const finalLifecycleByRoot = new Map();
  const finalEventTypeByRoot = new Map();
  occurrences.forEach((event, idx) => {
    if (!event || typeof event !== "object" || detectMaintenanceRecordSystem(event) !== "v2") return;
    const rootOccurrenceId = String(event.rootOccurrenceId || "");
    const eventType = String(event.eventType || event.type || "").toLowerCase();
    const instanceId = String(event.instanceId || "");
    const taskId = String(event.taskId || (instanceMap.get(instanceId)?.taskId || "") || "");
    const isOccurrenceLevel = occurrenceLifecycleEventTypes.has(eventType);
    const isChainLevel = chainEventTypes.has(eventType);
    if (String(event.instanceMode || instanceMap.get(instanceId)?.instanceMode || "").toLowerCase() === "repeat"){
      if (isOccurrenceLevel && !rootOccurrenceId) push("errors", "repeat_missing_root", "Repeat V2 occurrence-level event is missing rootOccurrenceId", { idx, eventType });
      if (!instanceId) push("errors", "repeat_missing_instance", "Repeat V2 event is missing instanceId", { idx, rootOccurrenceId });
      if (!taskId) push("errors", "repeat_missing_task", "Repeat V2 event taskId cannot be resolved", { idx, rootOccurrenceId, instanceId });
    }
    if (isChainLevel && !rootOccurrenceId) return;
    if (!rootOccurrenceId) return;
    const list = occurrenceEventsByRoot.get(rootOccurrenceId) || [];
    list.push({ event, idx, eventType });
    occurrenceEventsByRoot.set(rootOccurrenceId, list);
  });
  occurrenceEventsByRoot.forEach((entries, rootOccurrenceId) => {
    const sorted = entries.slice().sort((a, b) => {
      const aTime = Date.parse(String(a.event?.recordedAtISO || ""));
      const bTime = Date.parse(String(b.event?.recordedAtISO || ""));
      const aValid = Number.isFinite(aTime);
      const bValid = Number.isFinite(bTime);
      if (aValid && bValid && aTime !== bTime) return aTime - bTime;
      if (aValid && !bValid) return -1;
      if (!aValid && bValid) return 1;
      return a.idx - b.idx;
    });
    if (!sorted.length) return;
    let finalLifecycleStatus = "scheduled";
    let hasOrderingSignal = false;
    sorted.forEach(({ eventType, event }) => {
      const hasRecordedAt = Number.isFinite(Date.parse(String(event?.recordedAtISO || "")));
      if (hasRecordedAt) hasOrderingSignal = true;
      if (!lifecycleEventTypes.has(eventType)) return;
      if (eventType === "completed") finalLifecycleStatus = "completed";
      else if (eventType === "uncompleted" || eventType === "scheduled") finalLifecycleStatus = "scheduled";
      else if (eventType === "removed") finalLifecycleStatus = "removed";
      else if (eventType === "skipped") finalLifecycleStatus = "skipped";
      if (eventType) finalEventTypeByRoot.set(rootOccurrenceId, eventType);
    });
    if (!hasOrderingSignal && sorted.length > 1){
      push("warnings", "event_order_ambiguous", "Root timeline has multiple events without recordedAtISO ordering signal; index fallback used", { rootOccurrenceId, eventCount: sorted.length });
    }
    finalLifecycleByRoot.set(rootOccurrenceId, finalLifecycleStatus);
    if (finalLifecycleStatus === "completed") activeCompletedRoots.add(rootOccurrenceId);
  });
  instances.forEach((instance, idx) => {
    if (!instance || typeof instance !== "object") return;
    if (String(instance.instanceMode || "").toLowerCase() !== "repeat") return;
    const repeatRule = instance.repeatRule && typeof instance.repeatRule === "object" ? instance.repeatRule : null;
    const basis = String(repeatRule?.basis || "");
    if (!repeatRule) push("errors", "repeat_missing_rule", "Repeat instance is missing repeatRule", { idx, instanceId: instance.id || null });
    if (!["machine_hours","calendar_day","calendar_week","calendar_month"].includes(basis)) push("errors", "repeat_invalid_basis", "Repeat basis is invalid", { idx, instanceId: instance.id || null, basis });
    const endType = String(repeatRule?.endType || repeatRule?.endMode || "").toLowerCase();
    if (endType === "after_count" && !(Number.isFinite(Number(repeatRule?.endCount)) && Number(repeatRule.endCount) > 0)) push("errors", "repeat_invalid_end_count", "after_count repeat rule requires valid endCount", { idx, instanceId: instance.id || null });
    if (repeatRule && repeatRule.rollingPreviewOnly === true) push("warnings", "rolling_preview_only", "Repeat rule uses rolling preview only", { idx, instanceId: instance.id || null });
    if (endType === "after_count" && repeatRule?.rollingRefill === true) push("warnings", "after_count_rolling_refill", "after_count should not use rolling refill", { idx, instanceId: instance.id || null });
    if (basis === "machine_hours" && !(Number.isFinite(Number(repeatRule?.intervalHours)) && Number(repeatRule.intervalHours) > 0)) push("errors", "machine_hours_missing_interval", "machine_hours repeat rule requires intervalHours", { idx, instanceId: instance.id || null });
    const task = taskMap.get(String(instance.taskId || ""));
    if (basis === "machine_hours" && String(task?.mode || "").toLowerCase() === "asreq") push("warnings", "asreq_machine_hours", "As Required task is using machine_hours basis", { idx, instanceId: instance.id || null, taskId: instance.taskId || null });
  });
  const compatibilityRows = typeof window.buildMaintenanceCompatibilityStream === "function" ? (Array.isArray(window.buildMaintenanceCompatibilityStream()) ? window.buildMaintenanceCompatibilityStream() : []) : [];
  const v2Rows = compatibilityRows.filter(row => row && String(row.sourceSystem || "").toLowerCase() === "v2");
  const completedV2Rows = v2Rows.filter(row => row.isCompleted === true && String(row.lifecycleStatus || row.status || "").toLowerCase() === "completed");
  const v2CalendarChips = Array.isArray(window.taskEvents)
    ? window.taskEvents.filter(chip => chip && String(chip.sourceSystem || "").toLowerCase() === "v2" && String(chip.lifecycleStatus || chip.status || "").toLowerCase() === "completed")
    : [];
  const tableRows = Array.isArray(window.costAnalysisDataCenter?.maintenanceDataTable) ? window.costAnalysisDataCenter.maintenanceDataTable : [];
  const v2TableRows = tableRows.filter(row => String(row?.sourceSystem || "").toLowerCase() === "v2");
  const seenCompletedRoots = new Set();
  completedV2Rows.forEach(row => {
    const root = String(row.rootOccurrenceId || "");
    if (!root) push("errors", "v2_row_missing_root", "V2 completed reporting row missing rootOccurrenceId", { streamId: row.streamId || null });
    if (!String(row.displayDateISO || row.dateISO || "").trim()) push("warnings", "v2_row_missing_display_date", "V2 completed reporting row missing displayDateISO", { rootOccurrenceId: root || null });
    if (root && seenCompletedRoots.has(root)) push("warnings", "duplicate_root_reporting", "Duplicate V2 completed rootOccurrenceId in reporting rows", { rootOccurrenceId: root });
    if (root) seenCompletedRoots.add(root);
  });
  activeCompletedRoots.forEach(root => {
    if (!seenCompletedRoots.has(root)) orphanCompletedRoots.add(root);
  });
  orphanCompletedRoots.forEach(root => push("warnings", "completed_not_in_reporting", "Completed V2 root missing from reporting stream", { rootOccurrenceId: root }));
  finalLifecycleByRoot.forEach((status, rootOccurrenceId) => {
    if (status !== "removed") return;
    const entries = occurrenceEventsByRoot.get(rootOccurrenceId) || [];
    const hasRemovedEvent = entries.some(item => String(item?.eventType || "").toLowerCase() === "removed");
    if (!hasRemovedEvent){
      push("warnings", "removed_event_missing", "Root resolved as removed but no explicit removed event record was found", { rootOccurrenceId });
    }
  });
  const repeatInstances = instances.filter(instance => instance && String(instance.instanceMode || "").toLowerCase() === "repeat");
  const oneTimeInstances = instances.filter(instance => instance && String(instance.instanceMode || "").toLowerCase() !== "repeat");
  const stoppedRepeatInstances = repeatInstances.filter(instance => String(instance?.status || "").toLowerCase() === "stopped");
  const activeRepeatInstances = repeatInstances.filter(instance => String(instance?.status || "").toLowerCase() !== "stopped");
  const projectedRepeatVisibleCount = null;
  const projectedMachineHourCount = null;
  const projectedCalendarRepeatCount = null;
  const completedHistoryChipCount = null;
  push("info", "event_records_explainer", "V2 event records are append-only saved history events. Future repeat calendar chips may be projections and may not increase this number until completed, moved, removed, noted, or edited.");
  push("info", "projection_counts_unavailable", "Projected repeat visible counts are null because this checker is read-only and does not depend on rendered calendar projection state.");
  result.counts = {
    maintenanceCalendarNewRecordsSystem: maintenancePreference,
    maintenanceCalendarV2PreferenceActive: v2PreferenceActive,
    tasksIntervalCount: Array.isArray(window.tasksInterval) ? window.tasksInterval.length : 0,
    tasksAsReqCount: Array.isArray(window.tasksAsReq) ? window.tasksAsReq.length : 0,
    inventoryCount: Array.isArray(window.inventory) ? window.inventory.length : 0,
    inventoryMaterialsCount,
    receiptTrackerWeeksCount: Array.isArray(window.receiptTrackerWeeks) ? window.receiptTrackerWeeks.length : 0,
    dailyCutHoursCount: Array.isArray(window.dailyCutHours) ? window.dailyCutHours.length : 0,
    cuttingJobsCount: Array.isArray(window.cuttingJobs) ? window.cuttingJobs.length : (window.cuttingJobs && typeof window.cuttingJobs === "object" ? Object.keys(window.cuttingJobs).length : 0),
    completedCuttingJobsCount: Array.isArray(window.completedCuttingJobs) ? window.completedCuttingJobs.length : 0,
    pumpEffPresent: !!(window.pumpEff && typeof window.pumpEff === "object"),
    pumpEffRpmLogsCount: Array.isArray(window.pumpEff?.rpmLogs) ? window.pumpEff.rpmLogs.length : 0,
    pumpEffDailyLogsCount: Array.isArray(window.pumpEff?.dailyLogs) ? window.pumpEff.dailyLogs.length : 0,
    suspiciousLegacyActiveCount,
    v2EventRecordsCount: occurrences.length,
    v2TasksCount: tasks.length,
    v2InstancesCount: instances.length,
    completedV2RootsCount: activeCompletedRoots.size,
    compatibilityV2CompletedRowsCount: completedV2Rows.length,
    centralV2RowsCount: v2TableRows.length,
    calendarV2CompletedChipsCount: v2CalendarChips.length,
    orphanCandidateCount: orphanCompletedRoots.size,
    repeatInstancesCount: repeatInstances.length,
    oneTimeInstancesCount: oneTimeInstances.length,
    activeRepeatInstancesCount: activeRepeatInstances.length,
    stoppedRepeatInstancesCount: stoppedRepeatInstances.length,
    projectedRepeatVisibleCount,
    projectedMachineHourCount,
    projectedCalendarRepeatCount,
    completedHistoryChipCount
  };
  if (!Array.isArray(window.completedCuttingJobs)) push("errors", "missing_completed_cutting_jobs", "completedCuttingJobs is missing or invalid");
  if (!(Array.isArray(window.cuttingJobs) || (window.cuttingJobs && typeof window.cuttingJobs === "object"))) push("errors", "invalid_cutting_jobs", "cuttingJobs is neither an array nor object");
  result.ok = result.errors.length === 0;
  if (window.DEBUG_MODE) console.debug("[maintenance-v2-safety-checks]", result);
  return result;
}
window.runMaintenanceV2SafetyChecks = runMaintenanceV2SafetyChecks;

function ensureJobCategories(){
  if(window.__inventoryIdentityRecoveryDisplay)return;
  const folders = Array.isArray(window.jobFolders) ? window.jobFolders : defaultJobFolders();
  const rootId = folders.find(f => String(f.id) === JOB_ROOT_FOLDER_ID)
    ? JOB_ROOT_FOLDER_ID
    : (folders[0] ? String(folders[0].id) : JOB_ROOT_FOLDER_ID);
  const validIds = new Set(folders.map(f => String(f.id)));
  const normalize = (cat)=>{
    const key = cat != null ? String(cat) : rootId;
    return validIds.has(key) ? key : rootId;
  };
  cuttingJobs.forEach(job => {
    if (!job) return;
    job.cat = normalize(job.cat);
  });
  completedCuttingJobs.forEach(job => {
    if (!job) return;
    job.cat = normalize(job.cat);
  });
}

function ensureJobFolderState(){
  if (!Array.isArray(window.jobFolders)) window.jobFolders = defaultJobFolders();
  setJobFolders(window.jobFolders);
  return window.jobFolders;
}

function jobFolderChildren(parentId){
  const folders = ensureJobFolderState();
  const key = parentId == null ? null : String(parentId);
  return folders.filter(folder => {
    const parentKey = folder.parent == null ? null : String(folder.parent);
    return parentKey === key;
  });
}

function validateManualJobProjectCategory(cat, project, original = null){
  const jobs = [...(window.cuttingJobs || []), ...(window.completedCuttingJobs || [])];
  const result = window.CuttingJobHistory.validateManualProjectCategory(cat, project, window.jobFolders || [], jobs, original);
  if (!result.ok) toast(result.reason);
  return result;
}

function applyManualJobProjectCategory(job, result){
  if (!result.ok) throw new Error("Project/category validation is required.");
  if (!result.unchanged){ job.projectNumber = result.projectNumber; job.cat = result.cat; }
}

function addJobFolder(name, parentId, color, projectNumber){
  let ownership = null;
  if (projectNumber !== undefined){
    ownership = window.CuttingJobHistory.validateNewProjectCategory(projectNumber, name, window.jobFolders || [], [...(window.cuttingJobs || []), ...(window.completedCuttingJobs || [])]);
    if (!ownership.ok) throw new Error(ownership.reason);
  }
  const folders = ensureJobFolderState();
  const label = ownership ? ownership.name : (name || "").trim();
  const parentKey = parentId != null ? String(parentId) : JOB_ROOT_FOLDER_ID;
  const fallbackParent = folders.some(folder => String(folder.id) === parentKey)
    ? parentKey
    : JOB_ROOT_FOLDER_ID;
  const orderBase = folders.reduce((max, folder)=>{
    const val = Number(folder?.order);
    return Number.isFinite(val) && val > max ? val : max;
  }, (typeof window._jobFolderOrderCounter === "number" && Number.isFinite(window._jobFolderOrderCounter)) ? window._jobFolderOrderCounter : 0);
  const id = genId(label || "category");
  const folder = {
    id,
    name: label,
    parent: fallbackParent === JOB_ROOT_FOLDER_ID ? JOB_ROOT_FOLDER_ID : fallbackParent,
    order: orderBase + 1
  };
  const normalizedColor = normalizeHexColor(color);
  if (ownership) folder.projectNumber = ownership.projectNumber;
  if (normalizedColor) folder.color = normalizedColor;
  folders.push(folder);
  setJobFolders(folders);
  if (!ownership) ensureJobCategories();
  return folder;
}

function renameJobFolder(id, name){
  if (id == null) return null;
  const folders = ensureJobFolderState();
  const key = String(id);
  const target = folders.find(folder => String(folder.id) === key);
  if (!target) return null;
  target.name = (name || "").trim();
  setJobFolders(folders);
  return target;
}

function setJobFolderColor(id, color){
  if (id == null) return false;
  const folders = ensureJobFolderState();
  const key = String(id);
  const target = folders.find(folder => String(folder.id) === key);
  if (!target) return false;
  const normalized = normalizeHexColor(color);
  const current = normalizeHexColor(target.color);
  if (normalized === current){
    if (!normalized && !target.color) return false;
    if (normalized && target.color === normalized) return false;
  }
  if (normalized){
    target.color = normalized;
  } else if (Object.prototype.hasOwnProperty.call(target, "color")){
    delete target.color;
  }
  setJobFolders(folders);
  return true;
}

function removeJobFolder(id){
  if (id == null) return false;
  const folders = ensureJobFolderState();
  const key = String(id);
  if (key === JOB_ROOT_FOLDER_ID) return false;
  const hasChildren = folders.some(folder => String(folder.parent ?? "") === key);
  if (hasChildren) return false;
  const remaining = folders.filter(folder => String(folder.id) !== key);
  if (remaining.length === folders.length) return false;
  window.jobFolders = remaining;
  setJobFolders(window.jobFolders);
  ensureJobCategories();
  return true;
}

function jobFolderHasJobs(id){
  const key = id != null ? String(id) : JOB_ROOT_FOLDER_ID;
  return cuttingJobs.some(job => String(job?.cat ?? "") === key)
    || completedCuttingJobs.some(job => String(job?.cat ?? "") === key);
}


function gcd(a,b){
  let x = Math.abs(Number(a) || 0);
  let y = Math.abs(Number(b) || 0);
  while (y){
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatThicknessSixteenths(parts){
  const n = Number(parts) || 0;
  if (n <= 0) return "0";
  const whole = Math.floor(n / 16);
  const rem = n % 16;
  if (!rem) return `${whole}`;
  const d = gcd(rem, 16);
  const top = rem / d;
  const bot = 16 / d;
  return whole ? `${whole} ${top}/${bot}` : `${top}/${bot}`;
}

function buildMaterialThicknessList(){
  const out = [];
  for (let i = 1; i <= 32; i++){
    out.push({ key: `t_${i}`, sixteenths: i, label: formatThicknessSixteenths(i) + '"' });
  }
  return out;
}

function defaultInventoryMaterials(){
  const thicknesses = buildMaterialThicknessList();
  const makeSheet = ()=>({
    columns: ["QTY 4x8", "QTY 4x10", "QTY 5x10", "QTY 5x12"],
    rows: thicknesses.map(t => ({
      thickness: (t.sixteenths / 16).toFixed(4).replace(/0+$/, "").replace(/\.$/, ""),
      values: ["", "", "", ""]
    }))
  });
  return {
    activeType: "aluminum",
    types: [
      { id: "aluminum", name: "Aluminum" },
      { id: "steel", name: "Steel" },
      { id: "stainless_steel", name: "Stainless Steel" }
    ],
    sheets: {
      aluminum: makeSheet(),
      steel: makeSheet(),
      stainless_steel: makeSheet()
    }
  };
}

function normalizeInventoryMaterials(raw){
  const base = defaultInventoryMaterials();
  const data = raw && typeof raw === "object" ? raw : {};
  const typesRaw = Array.isArray(data.types) ? data.types : base.types;
  const used = new Set();
  const types = typesRaw
    .filter(Boolean)
    .map((entry, idx) => {
      let id = String(entry.id || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
      if (!id) id = `material_${idx+1}`;
      while (used.has(id)) id = `${id}_${idx+1}`;
      used.add(id);
      return { id, name: String(entry.name || id).trim() || id };
    });

  const sheetsRaw = data.sheets && typeof data.sheets === "object" ? data.sheets : {};
  const legacyRowsRaw = data.rows && typeof data.rows === "object" ? data.rows : {};
  const sheets = {};
  const formatQtyHeading = (raw)=>{
    const txt = String(raw || "").trim();
    if (!txt) return "QTY 4x8";
    const body = txt.replace(/^qty\s*/i, "").trim();
    return `QTY ${body || "4x8"}`;
  };

  types.forEach(type => {
    const rawSheet = sheetsRaw[type.id] && typeof sheetsRaw[type.id] === "object" ? sheetsRaw[type.id] : null;
    let columns = Array.isArray(rawSheet?.columns)
      ? rawSheet.columns.map(c => formatQtyHeading(c)).slice(0, 24)
      : [];
    let rows = Array.isArray(rawSheet?.rows)
      ? rawSheet.rows.map(row => {
        const values = Array.isArray(row?.values) ? row.values.map(v => String(v ?? "")) : [];
        return {
          thickness: String(row?.thickness || ""),
          values
        };
      })
      : [];

    if (!columns.length || !rows.length){
      const baseSheet = base.sheets[type.id] || base.sheets.aluminum;
      columns = Array.isArray(baseSheet?.columns) ? baseSheet.columns.slice() : ["qty"];
      columns = columns.map(c => formatQtyHeading(c));
      rows = Array.isArray(baseSheet?.rows)
        ? baseSheet.rows.map(r => ({ thickness: String(r.thickness || ""), values: Array.isArray(r.values) ? r.values.map(v => String(v ?? "")) : [] }))
        : [];
    }

    const legacyType = legacyRowsRaw[type.id] && typeof legacyRowsRaw[type.id] === "object" ? legacyRowsRaw[type.id] : null;
    if (legacyType && (!rawSheet || !Array.isArray(rawSheet.rows) || !rawSheet.rows.length)){
      const allSizes = [];
      Object.values(legacyType).forEach(pairs => {
        if (!Array.isArray(pairs)) return;
        pairs.forEach(pair => {
          const size = String(pair?.size || "").trim();
          if (size && !allSizes.includes(size)) allSizes.push(size);
        });
      });
      if (allSizes.length) columns = allSizes.map(size => `qty ${size}`);
      rows = Object.entries(legacyType).map(([key, pairs]) => {
        const six = Number(String(key).replace(/^t_/, ""));
        const thickness = Number.isFinite(six) && six > 0 ? (six / 16).toFixed(4).replace(/0+$/, "").replace(/\.$/, "") : String(key || "");
        const values = columns.map(col => {
          const size = String(col || "").replace(/^qty\s*/i, "").trim();
          const hit = Array.isArray(pairs) ? pairs.find(pair => String(pair?.size || "").trim() === size) : null;
          return String(hit?.amount ?? "");
        });
        return { thickness, values };
      });
    }

    columns = columns.length ? columns : ["qty"];
    rows = rows.length ? rows : [{ thickness: "", values: columns.map(() => "") }];
    rows = rows.map(row => ({
      thickness: String(row.thickness || ""),
      values: columns.map((_, idx) => String(Array.isArray(row.values) ? (row.values[idx] ?? "") : ""))
    }));
    rows = rows.filter(row => String(row.thickness || "").trim() !== "");
    if (!rows.length){
      rows = [{ thickness: "0.0625", values: columns.map(() => "") }];
    }
    const parseThicknessValue = (raw)=>{
      const txt = String(raw || "").replace(/"/g, "").trim();
      if (!txt) return Number.POSITIVE_INFINITY;
      const mixed = txt.match(/^(\d+)\s+(\d+)\/(\d+)$/);
      if (mixed){
        const whole = Number(mixed[1]);
        const top = Number(mixed[2]);
        const bot = Number(mixed[3]);
        if (Number.isFinite(whole) && Number.isFinite(top) && Number.isFinite(bot) && bot > 0) return whole + (top / bot);
      }
      const frac = txt.match(/^(\d+)\/(\d+)$/);
      if (frac){
        const top = Number(frac[1]);
        const bot = Number(frac[2]);
        if (Number.isFinite(top) && Number.isFinite(bot) && bot > 0) return top / bot;
      }
      const num = Number(txt);
      return Number.isFinite(num) ? num : Number.POSITIVE_INFINITY;
    };
    if (!rows.some(row => Math.abs(parseThicknessValue(row.thickness) - 0.0625) < 1e-6)){
      rows.push({ thickness: "0.0625", values: columns.map(() => "") });
    }
    rows.sort((a,b)=> parseThicknessValue(a.thickness) - parseThicknessValue(b.thickness));

    sheets[type.id] = { columns, rows };
  });

  let sharedColumns = [];
  if (types.length){
    const firstId = String(types[0].id);
    const firstCols = Array.isArray(sheets[firstId]?.columns) ? sheets[firstId].columns : [];
    sharedColumns = firstCols.length ? firstCols.map(formatQtyHeading) : ["QTY 4x8"];
  }
  if (!sharedColumns.length) sharedColumns = ["QTY 4x8"];
  types.forEach(type => {
    const sheet = sheets[type.id];
    if (!sheet) return;
    sheet.columns = sharedColumns.slice();
    if (!Array.isArray(sheet.rows) || !sheet.rows.length){
      sheet.rows = [{ thickness: "0.0625", values: sharedColumns.map(() => "") }];
    }
    sheet.rows.forEach(row => {
      if (!Array.isArray(row.values)) row.values = [];
      while (row.values.length < sharedColumns.length) row.values.push("");
      if (row.values.length > sharedColumns.length) row.values = row.values.slice(0, sharedColumns.length);
    });
  });

  const activeCandidate = String(data.activeType || base.activeType || (types[0] && types[0].id) || '');
  const activeType = activeCandidate === "__all" || types.some(t => t.id === activeCandidate)
    ? activeCandidate
    : (types[0] ? types[0].id : '');

  return { activeType, types, sheets };
}

function normalizeInventoryItem(raw){
  if (!raw || typeof raw !== "object") return null;
  const item = { ...raw };
  const newVal = Number(item.qtyNew);
  const oldVal = Number(item.qtyOld);
  const legacyVal = Number(item.qty);
  let qtyNew = Number.isFinite(newVal) && newVal >= 0 ? newVal : null;
  let qtyOld = Number.isFinite(oldVal) && oldVal >= 0 ? oldVal : null;
  if (qtyNew == null){
    qtyNew = Number.isFinite(legacyVal) && legacyVal >= 0 ? legacyVal : 0;
  }
  if (qtyOld == null){
    qtyOld = 0;
  }
  item.qtyNew = qtyNew;
  item.qtyOld = qtyOld;
  item.qty = qtyNew + qtyOld;
  if (!item.unit){ item.unit = "pcs"; }
  return item;
}


function ensureInventoryForAllMaintenanceTasks(){
  if(window.__inventoryIdentityRecoveryDisplay)return false;
  if (!Array.isArray(inventory)) inventory = [];
  const lists = [Array.isArray(tasksInterval) ? tasksInterval : [], Array.isArray(tasksAsReq) ? tasksAsReq : []];
  let changed = false;
  lists.forEach(list => {
    list.forEach(task => {
      if (!task || typeof task !== "object") return;
      const taskId = task.id != null ? String(task.id) : "";
      if (!taskId) return;
      let linked = null;
      const invId = task.inventoryId != null ? String(task.inventoryId) : "";
      if(window.OMAXInventoryArchive?.archivedForTask({inventory,deletedItems:window.deletedItems},task))return;
      if (invId){
        linked = inventory.find(item => item && String(item.id) === invId) || null;
      }
      if (!linked){
        linked = inventory.find(item => item && String(item.linkedTaskId || "") === taskId) || null;
      }
      if (!linked){
        linked = normalizeInventoryItem({
          id: genId("inventory"),
          name: task.name || "Maintenance part",
          qtyNew: 0,
          qtyOld: 0,
          unit: "pcs",
          note: task.condition || "",
          pn: task.pn || "",
          link: task.storeLink || "",
          price: task.price != null ? Number(task.price) : null,
          linkedTaskId: taskId,
          folderId: null
        });
        if (linked){
          inventory.unshift(linked);
          changed = true;
        }
      }
      if (!linked) return;
      if (String(task.inventoryId || "") !== String(linked.id)){
        task.inventoryId = linked.id;
        changed = true;
      }
      if (String(linked.linkedTaskId || "") !== taskId){
        linked.linkedTaskId = taskId;
        changed = true;
      }
    });
  });
  window.inventory = inventory;
  return changed;
}

function normalizeDailyCutHours(list){
  const map = new Map();
  if (Array.isArray(list)){
    list.forEach(raw => {
      if (!raw || typeof raw !== "object") return;
      const key = normalizeDateISO(raw.dateISO || raw.date || raw.dateIso);
      if (!key) return;
      const hours = clampDailyCutHours(raw.hours);
      const source = raw.source === "manual" ? "manual" : "auto";
      const updatedAt = typeof raw.updatedAtISO === "string"
        ? raw.updatedAtISO
        : (typeof raw.updatedAt === "string" ? raw.updatedAt : null);
      const existing = map.get(key);
      if (!existing){
        map.set(key, {
          dateISO: key,
          hours,
          source,
          updatedAtISO: updatedAt || null
        });
        return;
      }
      if (existing.source === "manual" && source !== "manual"){
        if (updatedAt && (!existing.updatedAtISO || existing.updatedAtISO < updatedAt)){
          existing.updatedAtISO = updatedAt;
        }
        return;
      }
      if (source === "manual" && existing.source !== "manual"){
        existing.source = "manual";
      }
      existing.hours = hours;
      if (updatedAt && (!existing.updatedAtISO || existing.updatedAtISO < updatedAt)){
        existing.updatedAtISO = updatedAt;
      }
    });
  }
  const normalized = Array.from(map.values());
  normalized.sort((a, b)=> a.dateISO.localeCompare(b.dateISO));
  return normalized;
}

function getDailyCutHoursEntry(dateISO){
  const key = normalizeDateISO(dateISO);
  if (!key || !Array.isArray(dailyCutHours)) return null;
  return dailyCutHours.find(entry => entry && entry.dateISO === key) || null;
}

function setDailyCutHoursEntry(dateISO, hours, { source = "manual", preserveManual = false } = {}){
  const key = normalizeDateISO(dateISO);
  if (!key) return false;
  if (!Array.isArray(dailyCutHours)){
    dailyCutHours = [];
    if (typeof window !== "undefined") window.dailyCutHours = dailyCutHours;
  }
  const value = clampDailyCutHours(hours);
  const src = source === "manual" ? "manual" : "auto";
  const idx = dailyCutHours.findIndex(entry => entry && entry.dateISO === key);
  const nowISO = new Date().toISOString();
  if (idx >= 0){
    const existing = dailyCutHours[idx] || {};
    if (preserveManual && existing.source === "manual" && src !== "manual"){
      return false;
    }
    const nextSource = (src === "manual")
      ? "manual"
      : (existing.source === "manual" && src !== "manual" && preserveManual)
        ? existing.source
        : (existing.source === "manual" && src !== "manual" ? existing.source : src);
    if (existing.hours === value && existing.source === nextSource){
      existing.updatedAtISO = existing.updatedAtISO || nowISO;
      return false;
    }
    dailyCutHours[idx] = {
      dateISO: key,
      hours: value,
      source: nextSource,
      updatedAtISO: nowISO
    };
  }else{
    dailyCutHours.push({
      dateISO: key,
      hours: value,
      source: src,
      updatedAtISO: nowISO
    });
  }
  dailyCutHours.sort((a, b)=> a.dateISO.localeCompare(b.dateISO));
  if (typeof window !== "undefined") window.dailyCutHours = dailyCutHours;
  return true;
}

function adoptAuthoritativeRecoveryState(doc){
  // Recovery adoption is a display of cloned evidence, not normalization or
  // provisioning. Never seed links, purge history or write browser caches here.
  const data=cloneStructured(doc)||{};
  const displayFields=["schema","syncMeta","saveMeta","syncProcessLog","totalHistory","tasksInterval","tasksAsReq","inventory","inventoryFolders","inventoryMaterials","inventoryTransactions","inventorySection","cuttingJobDatabase","cuttingJobs","completedCuttingJobs","orderRequests","garnetCleanings","dailyCutHours","opportunityRollups","weeklyCostReports","receiptTrackerWeeks","maintenanceTasksV2","maintenanceCalendarInstancesV2","maintenanceOccurrencesV2","deletedItems","appConfig","jobFolders","orderRequestTab","settingsFolders","folders","dashboardLayout","costLayout","jobLayout","pumpEff","oneDriveJobConfig","waterQualityChecks"];
  // Unknown source fields remain evidence, never overwrite runtime write gates
  // or browser globals. Live known fields and this evidence are checked at apply.
  window.__inventoryIdentityLocalEvidence=data;window.__inventoryIdentityDisplayFields=displayFields;
  window.waterQualityChecks = cloneStructured(data.waterQualityChecks || []);
  displayFields.forEach(name=>{if(Object.prototype.hasOwnProperty.call(data,name))window[name]=data[name];});
  totalHistory=Array.isArray(data.totalHistory)?data.totalHistory:[];
  tasksInterval=Array.isArray(data.tasksInterval)?data.tasksInterval:[];
  tasksAsReq=Array.isArray(data.tasksAsReq)?data.tasksAsReq:[];
  inventory=Array.isArray(data.inventory)?data.inventory:[];
  cuttingJobs=Array.isArray(data.cuttingJobs)?data.cuttingJobs:[];
  completedCuttingJobs=Array.isArray(data.completedCuttingJobs)?data.completedCuttingJobs:[];
  orderRequests=Array.isArray(data.orderRequests)?data.orderRequests:[];
  garnetCleanings=Array.isArray(data.garnetCleanings)?data.garnetCleanings:[];
  dailyCutHours=Array.isArray(data.dailyCutHours)?data.dailyCutHours:[];
  opportunityRollups=Array.isArray(data.opportunityRollups)?data.opportunityRollups:[];
  weeklyCostReports=Array.isArray(data.weeklyCostReports)?data.weeklyCostReports:[];
  receiptTrackerWeeks=Array.isArray(data.receiptTrackerWeeks)?data.receiptTrackerWeeks:[];
  maintenanceTasksV2=Array.isArray(data.maintenanceTasksV2)?data.maintenanceTasksV2:[];
  maintenanceCalendarInstancesV2=Array.isArray(data.maintenanceCalendarInstancesV2)?data.maintenanceCalendarInstancesV2:[];
  maintenanceOccurrencesV2=Array.isArray(data.maintenanceOccurrencesV2)?data.maintenanceOccurrencesV2:[];
  deletedItems=Array.isArray(data.deletedItems)?data.deletedItems:[];
  appConfig=data.appConfig||{};jobFolders=Array.isArray(data.jobFolders)?data.jobFolders:[];
  orderRequestTab=data.orderRequestTab||"active";
  Object.assign(window,{totalHistory,tasksInterval,tasksAsReq,inventory,cuttingJobs,completedCuttingJobs,orderRequests,garnetCleanings,dailyCutHours,opportunityRollups,weeklyCostReports,receiptTrackerWeeks,maintenanceTasksV2,maintenanceCalendarInstancesV2,maintenanceOccurrencesV2,deletedItems,appConfig,jobFolders,orderRequestTab});
  window.cloudDashboardLayout=cloneStructured(data.dashboardLayout||{});window.cloudDashboardLayoutLoaded=true;
  window.cloudCostLayout=cloneStructured(data.costLayout||{});window.cloudCostLayoutLoaded=true;
  window.cloudJobLayout=cloneStructured(data.jobLayout||{});window.cloudJobLayoutLoaded=true;
  window.__inventoryIdentityRecoveryDisplay=true;
  window.__opportunityStateReady=false;
  syncRenderTotalsFromHistory();
}

function renderInventoryIdentityRecoveryData(hash){
  if(!window.__inventoryIdentityRecoveryDisplay)return false;
  const content=document.getElementById("content");if(!content)return false;
  const data=window.__lastLoadedCloudState||{};
  const routes={"#/inventory":["inventory","inventoryFolders","inventoryMaterials"],"#/settings":["tasksInterval","tasksAsReq","maintenanceTasksV2","maintenanceCalendarInstancesV2","maintenanceOccurrencesV2","settingsFolders"],"#/jobs":["cuttingJobs","completedCuttingJobs"],"#/costs":["receiptTrackerWeeks","dailyCutHours","weeklyCostReports","totalHistory","pumpEff","garnetCleanings"],"#/order-request":["orderRequests"],"#/deleted":["deletedItems"]};
  const fields=routes[String(hash).split("?")[0]]||Object.keys(data).filter(name=>!["schema","syncMeta","saveMeta","syncProcessLog"].includes(name));
  content.replaceChildren();
  const heading=document.createElement("h2");heading.textContent="Authoritative cloud data — read-only recovery";content.appendChild(heading);
  const notice=document.createElement("p");notice.textContent=window.__recoveryReason||"Inventory identity review is required. Writes and editing are disabled; all source records are preserved.";content.appendChild(notice);
  for(const name of fields){
    const section=document.createElement("section"),title=document.createElement("h3"),value=data[name];section.dataset.recoveryCollection=name;
    title.textContent=`${name}: ${Array.isArray(value)?value.length:"authoritative value"}`;section.appendChild(title);
    const records=Array.isArray(value)?value:[value??null];
    records.forEach((record,index)=>{
      const detail=document.createElement("details"),summary=document.createElement("summary"),body=document.createElement("pre");detail.dataset.evidenceRow=String(index);
      summary.textContent=`${index}: ${record?.name||record?.id||record?.dateISO||"record"}`;
      body.textContent=JSON.stringify(record,null,2);body.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere";
      detail.append(summary,body);section.appendChild(detail);
    });
    content.appendChild(section);
  }
  renderRecoveryDiagnosticsPanel();return true;
}

function adoptState(doc, options = {}){
  if(options.preserveAuthoritative===true)return adoptAuthoritativeRecoveryState(doc);
  if (typeof window !== "undefined"){
    window.__opportunityStateReady = false;
  }
  const data = doc || {};
  window.waterQualityChecks = cloneStructured(data.waterQualityChecks || []);

  // Core lists (fallback to defaults if empty/missing)
  totalHistory = Array.isArray(data.totalHistory) ? data.totalHistory : [];
  tasksInterval = (Array.isArray(data.tasksInterval) && data.tasksInterval.length)
    ? data.tasksInterval
    : defaultIntervalTasks.slice();
  tasksAsReq = (Array.isArray(data.tasksAsReq) && data.tasksAsReq.length)
    ? data.tasksAsReq
    : defaultAsReqTasks.slice();
  inventory = Array.isArray(data.inventory)
    ? data.inventory.map(normalizeInventoryItem).filter(Boolean)
    : seedInventoryFromTasks();
  window.inventoryFolders = Array.isArray(data.inventoryFolders)
    ? data.inventoryFolders.filter(folder => folder && folder.id != null).map(folder => ({
      ...folder,
      id: String(folder.id),
      parent: folder.parent != null ? String(folder.parent) : null,
      name: String(folder.name || "Folder")
    }))
    : (Array.isArray(window.inventoryFolders) ? window.inventoryFolders : []);
  ensureInventoryForAllMaintenanceTasks();
  window.inventoryMaterials = normalizeInventoryMaterials(data.inventoryMaterials);
  window.inventoryTransactions = Array.isArray(data.inventoryTransactions)
    ? data.inventoryTransactions.map(entry => (entry && typeof entry === "object" ? { ...entry } : entry))
    : (Array.isArray(window.inventoryTransactions) ? window.inventoryTransactions : []);
  window.inventorySection = String(data.inventorySection || window.inventorySection || "items") === "material" ? "material" : "items";
  cuttingJobs = Array.isArray(data.cuttingJobs) ? data.cuttingJobs : [];
  completedCuttingJobs = Array.isArray(data.completedCuttingJobs) ? data.completedCuttingJobs : [];
  orderRequests = normalizeOrderRequests(Array.isArray(data.orderRequests) ? data.orderRequests : []);
  if (!orderRequests.some(req => req && req.status === "draft")){
    orderRequests.push(createOrderRequest());
  }
  garnetCleanings = Array.isArray(data.garnetCleanings) ? data.garnetCleanings : [];
  dailyCutHours = normalizeDailyCutHours(Array.isArray(data.dailyCutHours) ? data.dailyCutHours : []);
  opportunityRollups = Array.isArray(data.opportunityRollups) ? data.opportunityRollups : [];
  weeklyCostReports = Array.isArray(data.weeklyCostReports) ? data.weeklyCostReports.map(entry => ({ ...entry })) : [];
  receiptTrackerWeeks = Array.isArray(data.receiptTrackerWeeks) ? data.receiptTrackerWeeks.map(entry => ({ ...entry })) : [];
  maintenanceTasksV2 = Array.isArray(data.maintenanceTasksV2) ? data.maintenanceTasksV2.map(entry => ({ ...entry })) : [];
  maintenanceCalendarInstancesV2 = Array.isArray(data.maintenanceCalendarInstancesV2) ? data.maintenanceCalendarInstancesV2.map(entry => ({ ...entry })) : [];
  maintenanceOccurrencesV2 = Array.isArray(data.maintenanceOccurrencesV2) ? data.maintenanceOccurrencesV2.map(entry => ({ ...entry })) : [];
  if (data.cuttingJobDatabase && typeof data.cuttingJobDatabase === "object"){
    window.cuttingJobDatabase = cloneStructured(data.cuttingJobDatabase) || {};
  } else if (!window.cuttingJobDatabase || typeof window.cuttingJobDatabase !== "object"){
    window.cuttingJobDatabase = {};
  }
  window.syncProcessLog = Array.isArray(data.syncProcessLog)
    ? data.syncProcessLog.slice(0,100).map(entry => ({ ...entry }))
    : (Array.isArray(window.syncProcessLog) ? window.syncProcessLog.slice(0,100) : []);

  window.totalHistory = totalHistory;
  window.tasksInterval = tasksInterval;
  window.tasksAsReq = tasksAsReq;
  window.inventory = inventory;
  window.cuttingJobs = cuttingJobs;
  window.completedCuttingJobs = completedCuttingJobs;
  window.orderRequests = orderRequests;
  window.garnetCleanings = garnetCleanings;
  window.dailyCutHours = dailyCutHours;
  window.opportunityRollups = opportunityRollups;
  window.weeklyCostReports = weeklyCostReports;
  window.receiptTrackerWeeks = receiptTrackerWeeks;
  window.maintenanceTasksV2 = maintenanceTasksV2;
  window.maintenanceCalendarInstancesV2 = maintenanceCalendarInstancesV2;
  window.maintenanceOccurrencesV2 = maintenanceOccurrencesV2;
  deletedItems = normalizeDeletedItems(Array.isArray(data.deletedItems) ? data.deletedItems : deletedItems);
  window.deletedItems = deletedItems;
  purgeExpiredDeletedItems();
  if (!Array.isArray(window.pendingNewJobFiles)) window.pendingNewJobFiles = [];
  window.pendingNewJobFiles.length = 0;

  if (data.oneDriveJobConfig && typeof data.oneDriveJobConfig === "object"){
    window.oneDriveJobConfig = { ...data.oneDriveJobConfig };
    try {
      if (window.localStorage){
        window.localStorage.setItem("cutting_job_onedrive_config_v1", JSON.stringify(window.oneDriveJobConfig));
      }
    } catch (err){
      console.warn("Unable to persist OneDrive job config locally", err);
    }
  }
  if (typeof data.orderRequestTab === "string"){
    orderRequestTab = data.orderRequestTab;
    window.orderRequestTab = orderRequestTab;
  }
  if (typeof window.orderRequestTab !== "string" || !window.orderRequestTab){
    window.orderRequestTab = orderRequestTab || "active";
  }
  orderRequestTab = window.orderRequestTab;

  if (window.DEBUG_MODE){
    console.info("V2 maintenance storage ready", {
      tasks: Array.isArray(window.maintenanceTasksV2) ? window.maintenanceTasksV2.length : 0,
      instances: Array.isArray(window.maintenanceCalendarInstancesV2) ? window.maintenanceCalendarInstancesV2.length : 0,
      occurrences: Array.isArray(window.maintenanceOccurrencesV2) ? window.maintenanceOccurrencesV2.length : 0
    });
  }

  const rawFolders = Array.isArray(data.settingsFolders)
    ? data.settingsFolders
    : (Array.isArray(data.folders) ? data.folders : null);
  setSettingsFolders(rawFolders);

  const rawJobFolders = Array.isArray(data.jobFolders)
    ? data.jobFolders
    : null;
  setJobFolders(rawJobFolders);
  jobFolders = window.jobFolders;

  const docDashboardLayout = (data.dashboardLayout && typeof data.dashboardLayout === "object")
    ? data.dashboardLayout
    : {};
  const docCostLayout = (data.costLayout && typeof data.costLayout === "object")
    ? data.costLayout
    : {};
  const docJobLayout = (data.jobLayout && typeof data.jobLayout === "object")
    ? data.jobLayout
    : {};

  if (typeof window !== "undefined"){
    window.cloudDashboardLayout = cloneStructured(docDashboardLayout) || {};
    window.cloudDashboardLayoutLoaded = true;
    window.cloudCostLayout = cloneStructured(docCostLayout) || {};
    window.cloudCostLayoutLoaded = true;
    window.cloudJobLayout = cloneStructured(docJobLayout) || {};
    window.cloudJobLayoutLoaded = true;
  }

  try {
    if (typeof window.localStorage !== "undefined" && window.localStorage){
      const storage = window.localStorage;
      const dashKeys = Object.keys(window.cloudDashboardLayout || {});
      if (dashKeys.length){
        storage.setItem("dashboard_layout_windows_v1", JSON.stringify(window.cloudDashboardLayout));
      } else {
        storage.removeItem("dashboard_layout_windows_v1");
      }
      const costKeys = Object.keys(window.cloudCostLayout || {});
      if (costKeys.length){
        storage.setItem("cost_layout_windows_v1", JSON.stringify(window.cloudCostLayout));
      } else {
        storage.removeItem("cost_layout_windows_v1");
      }
      const jobKeys = Object.keys(window.cloudJobLayout || {});
      if (jobKeys.length){
        storage.setItem("job_layout_windows_v1", JSON.stringify(window.cloudJobLayout));
      } else {
        storage.removeItem("job_layout_windows_v1");
      }
    }
  } catch (err) {
    console.warn("Unable to sync layout storage from cloud", err);
  }

  const dashState = (typeof window !== "undefined") ? window.dashboardLayoutState : null;
  if (dashState && typeof dashState === "object"){
    dashState.layoutById = cloneStructured(window.cloudDashboardLayout) || {};
    const hasLayout = dashState.layoutById && Object.keys(dashState.layoutById).length > 0;
    dashState.layoutStored = hasLayout;
    if (dashState.root && dashState.root.classList){
      dashState.root.classList.toggle("has-custom-layout", hasLayout);
      if (typeof applyDashboardLayout === "function"){
        try { applyDashboardLayout(dashState); } catch (err) { console.warn("Failed to apply dashboard layout", err); }
      }
      if (typeof updateDashboardEditUi === "function"){
        try { updateDashboardEditUi(dashState); } catch (err) { console.warn("Failed to update dashboard layout UI", err); }
      }
    }
  }

  const costState = (typeof window !== "undefined") ? window.costLayoutState : null;
  if (costState && typeof costState === "object"){
    costState.layoutById = cloneStructured(window.cloudCostLayout) || {};
    const hasLayout = costState.layoutById && Object.keys(costState.layoutById).length > 0;
    costState.layoutStored = hasLayout;
    if (costState.root && costState.root.classList){
      costState.root.classList.toggle("has-custom-layout", hasLayout);
      if (typeof applyCostLayout === "function"){
        try { applyCostLayout(costState); } catch (err) { console.warn("Failed to apply cost layout", err); }
      }
      if (typeof updateCostEditUi === "function"){
        try { updateCostEditUi(costState); } catch (err) { console.warn("Failed to update cost layout UI", err); }
      }
    }
  }

  const jobState = (typeof window !== "undefined") ? window.jobLayoutState : null;
  if (jobState && typeof jobState === "object"){
    jobState.layoutById = cloneStructured(window.cloudJobLayout) || {};
    const hasLayout = jobState.layoutById && Object.keys(jobState.layoutById).length > 0;
    jobState.layoutStored = hasLayout;
    if (jobState.root && jobState.root.classList){
      jobState.root.classList.toggle("has-custom-layout", hasLayout);
      if (typeof applyJobLayout === "function"){
        try { applyJobLayout(jobState); } catch (err) { console.warn("Failed to apply jobs layout", err); }
      }
      if (typeof updateJobEditUi === "function"){
        try { updateJobEditUi(jobState); } catch (err) { console.warn("Failed to update jobs layout UI", err); }
      }
    }
  }

  if (typeof window._maintOrderCounter !== "number" || !Number.isFinite(window._maintOrderCounter)){
    window._maintOrderCounter = 0;
  }
  let maxOrder = window._maintOrderCounter;
  for (const list of [tasksInterval, tasksAsReq]){
    if (!Array.isArray(list)) continue;
    for (const task of list){
      ensureTaskVariant(task, task && task.mode);
      const val = Number(task && task.order);
      if (Number.isFinite(val) && val > maxOrder) maxOrder = val;
    }
  }
  for (const folder of window.settingsFolders){
    const val = Number(folder && folder.order);
    if (Number.isFinite(val) && val > maxOrder) maxOrder = val;
  }
  window._maintOrderCounter = maxOrder;

  // Pump efficiency (guard against reading an undefined identifier)
  const pe = (typeof window.pumpEff === "object" && window.pumpEff)
    ? window.pumpEff
    : (window.pumpEff = { baselineRPM:null, baselineDateISO:null, entries:[], notes:[] });
  if (!Array.isArray(pe.entries)) pe.entries = [];
  if (!Array.isArray(pe.notes)) pe.notes = [];

  if (data.pumpEff && typeof data.pumpEff === "object"){
    // Adopt the complete authoritative pump object, including null scalars,
    // baseline audit evidence and unknown future-compatible fields.
    window.pumpEff = cloneStructured(data.pumpEff);
  }

  ensureTaskCategories();
  ensureJobCategories();
  syncRenderTotalsFromHistory();

  if (typeof window !== "undefined"){
    window.__opportunityStateReady = true;
    try {
      if (typeof window.CustomEvent === "function"){
        window.dispatchEvent(new CustomEvent("opportunity:data-ready", {
          detail: { timestamp: Date.now() }
        }));
      } else if (window.document && typeof window.document.createEvent === "function"){
        const evt = window.document.createEvent("CustomEvent");
        evt.initCustomEvent("opportunity:data-ready", false, false, { timestamp: Date.now() });
        window.dispatchEvent(evt);
      }
    } catch (err) {
      console.warn("Failed to dispatch opportunity readiness event", err);
    }
  }

  if (typeof window.scheduleOpportunityRecompute === "function"){
    try {
      window.scheduleOpportunityRecompute();
    } catch (err) {
      console.warn("Failed to schedule opportunity recompute", err);
    }
  }
}


const maintenanceV2RepairAuthorizations = new Map();

function maintenanceV2RepairValueKey(value){
  return stableStringify(value == null ? null : value);
}

function maintenanceV2RepairDateKey(value){
  const match = String(value || "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

function maintenanceV2RepairTextKey(value){
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function buildExactMaintenanceV2DuplicateRepairPlan(state){
  const tasks = Array.isArray(state?.maintenanceTasksV2) ? state.maintenanceTasksV2 : [];
  const instances = Array.isArray(state?.maintenanceCalendarInstancesV2) ? state.maintenanceCalendarInstancesV2 : [];
  const occurrences = Array.isArray(state?.maintenanceOccurrencesV2) ? state.maintenanceOccurrencesV2 : [];
  const taskById = new Map();
  tasks.forEach(task => {
    const id = String(task?.id || "");
    if (id && !taskById.has(id)) taskById.set(id, task);
  });
  const instanceCandidatesById = new Map();
  instances.forEach(instance => {
    const id = String(instance?.id || "");
    if (!id) return;
    const list = instanceCandidatesById.get(id) || [];
    list.push(instance);
    instanceCandidatesById.set(id, list);
  });
  const resolveInstance = event => {
    const candidates = instanceCandidatesById.get(String(event?.instanceId || "")) || [];
    const eventLegacy = String(event?.legacyTaskId || "");
    const eventTask = String(event?.taskId || "");
    const eventDate = maintenanceV2RepairDateKey(event?.effectiveDateISO || event?.dateISO);
    return candidates.find(instance => {
      if (String(instance?.instanceMode || "") !== "one_time") return false;
      if (eventLegacy && String(instance?.legacyTaskId || "") !== eventLegacy) return false;
      if (eventTask && String(instance?.taskId || "") !== eventTask) return false;
      if (eventDate && maintenanceV2RepairDateKey(instance?.startDateISO) !== eventDate) return false;
      return true;
    }) || candidates[0] || null;
  };
  const groups = new Map();
  occurrences.forEach((event, index) => {
    const instance = resolveInstance(event);
    if (!instance || String(instance.instanceMode || "") !== "one_time") return;
    if (String(event?.eventType || "") !== "scheduled") return;
    if (!(String(event?.system || "") === "v2" || Number(event?.schemaVersion || 0) >= 2)) return;
    const task = taskById.get(String(instance.taskId || event?.taskId || ""));
    const dateISO = maintenanceV2RepairDateKey(event?.effectiveDateISO || event?.dateISO || instance.startDateISO);
    if (!dateISO) return;
    const key = [
      "one_time",
      maintenanceV2RepairTextKey(instance.legacyTaskId || event?.legacyTaskId || task?.legacyTaskId || event?.taskId || instance.taskId),
      maintenanceV2RepairTextKey(event?.taskName || task?.name || "Maintenance reminder"),
      dateISO,
      "scheduled"
    ].join("|");
    const list = groups.get(key) || [];
    list.push({ index, event });
    groups.set(key, list);
  });
  const removableOccurrenceIndexes = [];
  const canonicalOccurrenceIndexesByGroup = {};
  groups.forEach((entries, groupKey) => {
    if (entries.length < 2) return;
    const sorted = entries.slice().sort((a, b) => {
      const at = Date.parse(String(a.event?.recordedAtISO || ""));
      const bt = Date.parse(String(b.event?.recordedAtISO || ""));
      const av = Number.isFinite(at);
      const bv = Number.isFinite(bt);
      if (av && bv && at !== bt) return at - bt;
      if (av && !bv) return -1;
      if (!av && bv) return 1;
      return a.index - b.index;
    });
    canonicalOccurrenceIndexesByGroup[groupKey] = sorted[0].index;
    sorted.slice(1).forEach(entry => removableOccurrenceIndexes.push({ index:entry.index, groupKey }));
  });
  removableOccurrenceIndexes.sort((a, b) => a.index - b.index);
  return { removableOccurrenceIndexes, canonicalOccurrenceIndexesByGroup };
}

function authorizeMaintenanceV2DuplicateRepair(request = {}){
  const baseline = compactStateForStorage(snapshotState());
  const latestLoaded = compactStateForStorage(window.__lastLoadedCloudState || {});
  const requestedIndexes = Array.from(new Set((request.removableOccurrenceIndexes || [])
    .map(value => Number(value?.index ?? value))
    .filter(index => Number.isInteger(index) && index >= 0))).sort((a, b) => a - b);
  const exactPlan = buildExactMaintenanceV2DuplicateRepairPlan(baseline);
  const exactIndexes = exactPlan.removableOccurrenceIndexes.map(entry => entry.index);
  if (!requestedIndexes.length || maintenanceV2RepairValueKey(requestedIndexes) !== maintenanceV2RepairValueKey(exactIndexes)){
    return { authorized:false, error:"Repair indexes do not match the current exact duplicate-scheduled audit." };
  }
  if (maintenanceV2RepairValueKey(baseline.maintenanceTasksV2) !== maintenanceV2RepairValueKey(latestLoaded.maintenanceTasksV2)
    || maintenanceV2RepairValueKey(baseline.maintenanceCalendarInstancesV2) !== maintenanceV2RepairValueKey(latestLoaded.maintenanceCalendarInstancesV2)
    || maintenanceV2RepairValueKey(baseline.maintenanceOccurrencesV2) !== maintenanceV2RepairValueKey(latestLoaded.maintenanceOccurrencesV2)){
    return { authorized:false, error:"Current V2 state does not match the last authoritative cloud baseline." };
  }
  const removalSet = new Set(exactIndexes);
  const expectedOccurrences = baseline.maintenanceOccurrencesV2.filter((_entry, index) => !removalSet.has(index));
  const canonicalIndexes = Object.values(exactPlan.canonicalOccurrenceIndexesByGroup);
  if (!canonicalIndexes.every(index => !removalSet.has(index))){
    return { authorized:false, error:"A canonical scheduled occurrence would not survive the repair." };
  }
  const token = `maintenance_v2_repair_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  maintenanceV2RepairAuthorizations.clear();
  maintenanceV2RepairAuthorizations.set(token, {
    baselineTasksKey:maintenanceV2RepairValueKey(baseline.maintenanceTasksV2),
    baselineInstancesKey:maintenanceV2RepairValueKey(baseline.maintenanceCalendarInstancesV2),
    baselineOccurrencesKey:maintenanceV2RepairValueKey(baseline.maintenanceOccurrencesV2),
    expectedOccurrencesKey:maintenanceV2RepairValueKey(expectedOccurrences),
    expiresAt:Date.now() + 60000
  });
  return { authorized:true, token };
}

function consumeMaintenanceV2RepairAuthorization(token, pendingState){
  const proof = maintenanceV2RepairAuthorizations.get(String(token || ""));
  maintenanceV2RepairAuthorizations.delete(String(token || ""));
  if (!proof) return { authorized:false, error:"Missing, invalid, or already-used V2 repair authorization." };
  if (Date.now() > proof.expiresAt) return { authorized:false, error:"V2 repair authorization expired." };
  if (maintenanceV2RepairValueKey(pendingState.maintenanceTasksV2) !== proof.baselineTasksKey) return { authorized:false, error:"maintenanceTasksV2 changed during repair." };
  if (maintenanceV2RepairValueKey(pendingState.maintenanceCalendarInstancesV2) !== proof.baselineInstancesKey) return { authorized:false, error:"maintenanceCalendarInstancesV2 changed during repair." };
  if (maintenanceV2RepairValueKey(pendingState.maintenanceOccurrencesV2) !== proof.expectedOccurrencesKey) return { authorized:false, error:"V2 occurrences do not match the exact audited repair result." };
  return { authorized:true, proof };
}

function validateMaintenanceV2RepairRemoteBaseline(proof, remoteState){
  if (!proof || !remoteState) return false;
  return maintenanceV2RepairValueKey(remoteState.maintenanceTasksV2) === proof.baselineTasksKey
    && maintenanceV2RepairValueKey(remoteState.maintenanceCalendarInstancesV2) === proof.baselineInstancesKey
    && maintenanceV2RepairValueKey(remoteState.maintenanceOccurrencesV2) === proof.baselineOccurrencesKey;
}

let cloudSaveQueue = Promise.resolve();
const saveCloudInternal = debounce((saveOptions = {})=>{
  const enqueue = ()=>cloudSaveQueue.then(()=>performCloudSave(saveOptions));
  const queued = window.OMAXFirebaseOperations
    ? window.OMAXFirebaseOperations.run("saving", enqueue, saveOptions.firebaseOperationToken)
    : enqueue();
  cloudSaveQueue = queued.catch(()=>{});
  return queued;
}, 1800);

function cloudSaveNoWriteFailure(errorCode, error){
  return { saved:false, blocked:true, definiteFailure:true, indeterminate:false,
    stateWriteAttempted:false, stateWriteCompleted:false, errorCode, error };
}

async function performCloudSave(saveOptions = {}){
  if (window.__waterQualityMutationPending) return cloudSaveNoWriteFailure("water_quality_verification_pending", "A water-quality check is being verified; other edits remain pending.");
  if (window.__pumpBaselineMutationPending || window.__pumpLogMutationPending) return cloudSaveNoWriteFailure("pump_baseline_verification_pending", "A pump change is being verified; other edits remain pending.");
  if (window.__inventoryMaterialMutationPending) return cloudSaveNoWriteFailure("material_verification_pending", "A material change is being verified; other edits remain pending.");
  let authoritativeStateWriteAttempted = false;
  let authoritativeStateWriteCompleted = false;
  let authoritativeStateVerified = false;
  const explicitTrace = (typeof window !== "undefined" && window.__activeExplicitMaintenanceAddSaveTrace && typeof window.__activeExplicitMaintenanceAddSaveTrace === "object")
    ? window.__activeExplicitMaintenanceAddSaveTrace
    : null;
  if (explicitTrace){
    explicitTrace.saveCloudInternalEntered = true;
    explicitTrace.hasPendingLocalChangesBeforeInternal = Boolean(hasPendingLocalChanges);
    explicitTrace.firebasePath = FB.docRef?.path || "";
    explicitTrace.workspaceDocPath = FB.workspaceDoc?.path || "";
    explicitTrace.projectId = FB.app?.options?.projectId || window.FIREBASE_CONFIG?.projectId || "";
    explicitTrace.clientId = typeof getCloudSyncClientId === "function" ? getCloudSyncClientId() : "";
    explicitTrace.loadedRevBeforeSave = Number(window.__loadedCloudRevisionForSaveGuard || 0);
  }
  if (!FB.ready || !FB.docRef){
    if (explicitTrace){
      explicitTrace.saveCloudInternalReturnValue = "firebase_not_ready";
      explicitTrace.saveCloudInternalReturnType = "early_return";
    }
    return cloudSaveNoWriteFailure(!FB.ready ? "firebase_not_ready" : "authoritative_doc_ref_unavailable",
      !FB.ready ? "Firebase is not ready; no authoritative write was attempted." : "The authoritative document reference is unavailable; no write was attempted.");
  }
  const canWrite = canWriteCloud("saveCloudInternal");
  if (explicitTrace) explicitTrace.canWriteCloudPassed = Boolean(canWrite);
  if (!canWrite){
    if (explicitTrace){
      explicitTrace.saveCloudInternalReturnValue = "can_write_cloud_blocked";
      explicitTrace.saveCloudInternalReturnType = "early_return";
      explicitTrace.hasPendingLocalChangesAfterInternal = Boolean(hasPendingLocalChanges);
    }
    return cloudSaveNoWriteFailure("cloud_write_gate_closed", "Cloud writes are currently blocked; no authoritative write was attempted.");
  }
  if (isVercelPreviewRuntime()) return cloudSaveNoWriteFailure("preview_readonly", "Cloud save is disabled in preview read-only mode.");
  if (saveOptions.authoritativeTarget && !cuttingJobSaveTargetIsCurrent(saveOptions.authoritativeTarget)) return cloudSaveNoWriteFailure("maintenance_target_changed", "Maintenance workspace/backend or actor changed before saving. Reload before retrying.");
  try{
    const saveTarget = saveOptions.authoritativeTarget || captureCuttingJobSaveTarget();
    const expectedRevision = Number(saveOptions.expectedRevision ?? window.__loadedCloudRevisionForSaveGuard ?? 0);
    const mutationVersionAtSave = lastLocalMutationAt;
    const rawSnap = snapshotState();
    const rawFirewall = scanAuthoritativeCutFileContent(rawSnap);
    if (rawFirewall.contaminated){
      hasPendingLocalChanges = true;
      const blocked = {
        ...cloudSaveNoWriteFailure("embedded_cutting_file_content_blocked", "Embedded cutting-file content was blocked from authoritative state."),
        findings:rawFirewall.findings
      };
      if (explicitTrace){
        explicitTrace.saveCloudInternalReturnValue = blocked.errorCode;
        explicitTrace.saveCloudInternalReturnType = "early_return";
        explicitTrace.firestoreSetAttempted = false;
      }
      console.error("Cloud save blocked by cutting-file content firewall.", blocked);
      return blocked;
    }
    if (explicitTrace){
      const rawInstances = Array.isArray(rawSnap?.maintenanceCalendarInstancesV2) ? rawSnap.maintenanceCalendarInstancesV2 : [];
      const rawOccurrences = Array.isArray(rawSnap?.maintenanceOccurrencesV2) ? rawSnap.maintenanceOccurrencesV2 : [];
      explicitTrace.snapshotInstancesCountInsideSave = rawInstances.length;
      explicitTrace.snapshotOccurrencesCountInsideSave = rawOccurrences.length;
      explicitTrace.snapshotInstanceFoundInsideSave = rawInstances.some(entry => entry && String(entry.id || "") === String(explicitTrace.instanceId || ""));
      explicitTrace.snapshotOccurrenceFoundInsideSave = rawOccurrences.some(entry => entry && String(entry.id || "") === String(explicitTrace.occurrenceId || ""));
    }
    const snap = compactStateForStorage(rawSnap);
    const deletionAuthorization = saveOptions.cuttingJobDeletionToken
      ? consumeCuttingJobDeletionAuthorization(saveOptions.cuttingJobDeletionToken, snap, expectedRevision)
      : { authorized:false };
    if (saveOptions.cuttingJobDeletionToken && !deletionAuthorization.authorized) return cuttingJobDeletionFailure(deletionAuthorization.error);
    const deletionProof = deletionAuthorization.proof || null;
    const historyRestoreProof = saveOptions.cuttingJobHistoryRestoreToken ? cuttingJobHistoryRestoreAuthorizations.get(saveOptions.cuttingJobHistoryRestoreToken) : null;
    if (saveOptions.cuttingJobHistoryRestoreToken){
      cuttingJobHistoryRestoreAuthorizations.delete(saveOptions.cuttingJobHistoryRestoreToken);
      if (!historyRestoreProof || historyRestoreProof.expectedRevision !== expectedRevision || Date.now() > historyRestoreProof.expiresAt
        || cuttingJobDeletionProtectedKey(snap) !== historyRestoreProof.pendingKey) return cuttingJobDeletionFailure("History restoration proof is missing, stale, altered, or already used.");
    }
    if (explicitTrace){
      const compactedInstances = Array.isArray(snap?.maintenanceCalendarInstancesV2) ? snap.maintenanceCalendarInstancesV2 : [];
      const compactedOccurrences = Array.isArray(snap?.maintenanceOccurrencesV2) ? snap.maintenanceOccurrencesV2 : [];
      explicitTrace.compactedInstancesCountInsideSave = compactedInstances.length;
      explicitTrace.compactedOccurrencesCountInsideSave = compactedOccurrences.length;
      explicitTrace.compactedInstanceFoundInsideSave = compactedInstances.some(entry => entry && String(entry.id || "") === String(explicitTrace.instanceId || ""));
      explicitTrace.compactedOccurrenceFoundInsideSave = compactedOccurrences.some(entry => entry && String(entry.id || "") === String(explicitTrace.occurrenceId || ""));
    }
    const pendingMetrics = logMaintenanceHistoryDiagnostics("before-save", snap);
    const baselineMetrics = collectMaintenanceHistoryMetrics(window.__lastLoadedCloudState || {});
    const pendingCore = logCoreBusinessDiagnostics("before-save", snap);
    const baselineCore = collectCoreBusinessMetrics(window.__lastLoadedCloudState || {});
    const repairAuthorization = consumeMaintenanceV2RepairAuthorization(saveOptions?.maintenanceV2RepairToken, snap);
    const allowScheduledV2Dedupe = repairAuthorization.authorized === true;
    if (saveOptions?.maintenanceV2RepairToken && !allowScheduledV2Dedupe){
      return cloudSaveNoWriteFailure("maintenance_repair_authorization_rejected", repairAuthorization.error || "V2 repair authorization was rejected.");
    }
    if (!allowScheduledV2Dedupe && (pendingMetrics.completedDatesCount + pendingMetrics.manualHistoryCount + pendingMetrics.maintenanceOccurrencesV2Count + 10) < (baselineMetrics.completedDatesCount + baselineMetrics.manualHistoryCount + baselineMetrics.maintenanceOccurrencesV2Count)){
      if (explicitTrace){
        explicitTrace.maintenanceHistoryReductionBlocked = true;
        explicitTrace.saveCloudInternalReturnValue = "maintenance_history_reduction_blocked";
        explicitTrace.saveCloudInternalReturnType = "early_return";
        explicitTrace.hasPendingLocalChangesAfterInternal = Boolean(hasPendingLocalChanges);
      }
      console.error("Cloud save blocked: maintenance completion history would be reduced unexpectedly.", { pendingMetrics, baselineMetrics });
      return cloudSaveNoWriteFailure("maintenance_history_reduction_blocked", "Maintenance completion history reduction was blocked.");
    }
    if (pendingCore.inventoryCount + 5 < baselineCore.inventoryCount || pendingCore.orderRequestsCount + 2 < baselineCore.orderRequestsCount || pendingCore.orderLineItemCount + 5 < baselineCore.orderLineItemCount || pendingCore.settingsFoldersCount + 1 < baselineCore.settingsFoldersCount || pendingCore.toleranceFieldCount + 1 < baselineCore.toleranceFieldCount || (!pendingCore.layoutPresent && baselineCore.layoutPresent)){
      if (explicitTrace){
        explicitTrace.coreBusinessReductionBlocked = true;
        explicitTrace.saveCloudInternalReturnValue = "core_business_reduction_blocked";
        explicitTrace.saveCloudInternalReturnType = "early_return";
        explicitTrace.hasPendingLocalChangesAfterInternal = Boolean(hasPendingLocalChanges);
      }
      console.error("Cloud save blocked: core business data would be reduced unexpectedly.", { pendingCore, baselineCore });
      return cloudSaveNoWriteFailure("core_business_reduction_blocked", "Core business data reduction was blocked.");
    }
    const sizeBytes = estimatePayloadBytes(snap);
    if (authoritativeBackendMode !== "sharded" && sizeBytes >= FIRESTORE_WARN_BYTES){
      console.warn("Cloud state size warning", { sizeBytes, warnAt: FIRESTORE_WARN_BYTES, strongWarnAt: FIRESTORE_STRONG_WARN_BYTES, blockAt: FIRESTORE_BLOCK_BYTES });
      logStateSizeDiagnostics(snap, "before-save");
      if (sizeBytes >= FIRESTORE_STRONG_WARN_BYTES) console.error("Cloud state size strong warning", { sizeBytes, strongWarnAt: FIRESTORE_STRONG_WARN_BYTES });
    }
    if (authoritativeBackendMode !== "sharded" && sizeBytes >= FIRESTORE_BLOCK_BYTES){
      if (explicitTrace){
        explicitTrace.payloadSizeBlocked = true;
        explicitTrace.saveCloudInternalReturnValue = "payload_size_blocked";
        explicitTrace.saveCloudInternalReturnType = "early_return";
        explicitTrace.hasPendingLocalChangesAfterInternal = true;
      }
      console.error("Cloud save blocked: state payload too large", { sizeBytes, blockAt: FIRESTORE_BLOCK_BYTES });
      logStateSizeDiagnostics(snap, "blocked-save");
      hasPendingLocalChanges = true;
      persistLocalStateBackup(snap);
      return cloudSaveNoWriteFailure("payload_too_large", "State payload is too large.");
    }
    try {
      recordDataFlowEvent("cloud_save", snap);
    } catch (err) {
      console.warn("Failed to record save flow event", err);
    }
    window.__lastSnapshot = snap;
    const remoteData = await readMaintenanceTaskAuthoritativeState(saveTarget);
    const remoteSnap = {exists:remoteData !== null};
    const deletionCheck = validateCuttingJobDeletionSave(remoteData, snap, deletionProof);
    if (!deletionCheck.valid) return cuttingJobDeletionFailure(deletionCheck.error);
    const historyRestoreCheck = validateCuttingJobHistoryRestoreSave(remoteData, snap, historyRestoreProof);
    if (!historyRestoreCheck.valid) return cuttingJobDeletionFailure(historyRestoreCheck.error);
    if (allowScheduledV2Dedupe && !validateMaintenanceV2RepairRemoteBaseline(repairAuthorization.proof, remoteData)){
      return cloudSaveNoWriteFailure("maintenance_repair_conflict", "Latest Firestore V2 state no longer matches the authorized repair baseline.");
    }
    const localBackupForPreflight = readLocalStateBackup();
    const revisionConflict = remoteData && typeof remoteData === "object"
      ? detectRemoteRevisionConflict(remoteData)
      : { blocked:false };
    if (explicitTrace){
      explicitTrace.revisionConflictBlocked = Boolean(revisionConflict?.blocked);
      explicitTrace.remoteRevBeforeSave = Number(revisionConflict?.remoteRev || 0);
      explicitTrace.remoteUpdatedBy = revisionConflict?.remoteUpdatedBy || "";
      explicitTrace.sameClientRemoteRevision = Boolean(revisionConflict?.sameClientRemoteRevision);
    }
    const allowFirstRunPreflight = Boolean(remoteSnap && !remoteSnap.exists)
      && !stateHasMeaningfulData(window.__lastLoadedCloudState || {})
      && !stateHasMeaningfulData(localBackupForPreflight || {});
    const safetyBaseline = cuttingJobDeletionSafetyBaseline(allowScheduledV2Dedupe
      ? { ...(window.__lastLoadedCloudState || {}), maintenanceOccurrencesV2: snap.maintenanceOccurrencesV2 }
      : (window.__lastLoadedCloudState || null), snap, deletionProof);
    const safetyRemote = cuttingJobDeletionSafetyBaseline(allowScheduledV2Dedupe && remoteData
      ? { ...remoteData, maintenanceOccurrencesV2: snap.maintenanceOccurrencesV2 }
      : remoteData, snap, deletionProof);
    const safetyLocalBackup = cuttingJobDeletionSafetyBaseline(allowScheduledV2Dedupe && localBackupForPreflight
      ? { ...localBackupForPreflight, maintenanceOccurrencesV2: snap.maintenanceOccurrencesV2 }
      : localBackupForPreflight, snap, deletionProof);
    const saveSchemaCoverage = getSaveSchemaCoverageReport({ pendingSnapshot: snap });
    const registryPreflight = validateProtectedSavePreflight({
      baselineState: safetyBaseline,
      pendingState: snap,
      latestRemoteState: safetyRemote,
      localBackupState: safetyLocalBackup,
      windowState: buildWindowProtectedStateForCoverage(),
      coverageReport: saveSchemaCoverage,
      reason: allowScheduledV2Dedupe ? "maintenance V2 scheduled duplicate repair" : "saveCloudInternal",
      revisionConflict,
      allowFirstRun: allowFirstRunPreflight
    });
    if (registryPreflight.blocked){
      if (explicitTrace){
        explicitTrace.protectedPreflightBlocked = true;
        explicitTrace.saveCloudInternalReturnValue = "protected_preflight_blocked";
        explicitTrace.saveCloudInternalReturnType = "early_return";
        explicitTrace.hasPendingLocalChangesAfterInternal = true;
      }
      rememberDangerousSaveBlock(registryPreflight, {
        reason: "saveCloudInternal",
        firestorePath: FB.docRef?.path || "",
        remoteExists: Boolean(remoteSnap && remoteSnap.exists)
      });
      hasPendingLocalChanges = true;
      await writeBlockedSaveLog(registryPreflight, { reason: "saveCloudInternal" });
      return cloudSaveNoWriteFailure("protected_preflight_blocked", "Protected-state save preflight blocked the write.");
    }
    if (remoteData && typeof remoteData === "object"){
      if (revisionConflict.blocked){
        if (explicitTrace){
          explicitTrace.saveCloudInternalReturnValue = "revision_conflict_blocked";
          explicitTrace.saveCloudInternalReturnType = "early_return";
          explicitTrace.hasPendingLocalChangesAfterInternal = true;
        }
        blockCloudSave("remote state is newer than this client. Export/reload/merge review before saving.", revisionConflict);
        hasPendingLocalChanges = true;
        return cloudSaveNoWriteFailure("revision_conflict", "Remote state is newer than this client.");
      }
      const dangerous = detectDangerousProtectedFieldReduction(safetyRemote, snap);
      if (dangerous.blocked){
        if (explicitTrace){
          explicitTrace.dangerousReductionBlocked = true;
          explicitTrace.saveCloudInternalReturnValue = "dangerous_reduction_blocked";
          explicitTrace.saveCloudInternalReturnType = "early_return";
          explicitTrace.hasPendingLocalChangesAfterInternal = true;
        }
        blockCloudSave("protected field reduction detected.", dangerous.issues);
        hasPendingLocalChanges = true;
        return cloudSaveNoWriteFailure("protected_reduction_blocked", "Protected field reduction was blocked.");
      }
      if (!deletionProof && !historyRestoreProof){
        const totalHistoryBaseline = window.__lastLoadedCloudState?.syncMeta?.rev === expectedRevision
          ? window.__lastLoadedCloudState.totalHistory : null;
        snap.totalHistory = mergeTotalHistoryForSave(snap.totalHistory, remoteData.totalHistory, totalHistoryBaseline);
        snap.dailyCutHours = mergeDailyCutHoursForSave(snap.dailyCutHours, remoteData.dailyCutHours);
        snap.pumpEff = mergePumpEffForSave(snap.pumpEff, remoteData.pumpEff);
      }
    }
    persistLocalStateBackup(snap);
    let writeRev = Number(snap?.syncMeta?.rev || 0);
    snap.saveMeta = { lastSavedAt: new Date().toISOString(), lastSaveStatus: "saved", lastSaveError: "", lastSaveSizeBytes: sizeBytes };
    if (explicitTrace){
      explicitTrace.firestoreWritePayloadInstancesCount = Array.isArray(snap.maintenanceCalendarInstancesV2) ? snap.maintenanceCalendarInstancesV2.length : 0;
      explicitTrace.firestoreWritePayloadOccurrencesCount = Array.isArray(snap.maintenanceOccurrencesV2) ? snap.maintenanceOccurrencesV2.length : 0;
      explicitTrace.firestoreWritePayloadInstanceFound = Array.isArray(snap.maintenanceCalendarInstancesV2) && snap.maintenanceCalendarInstancesV2.some(entry => entry && String(entry.id || "") === String(explicitTrace.instanceId || ""));
      explicitTrace.firestoreWritePayloadOccurrenceFound = Array.isArray(snap.maintenanceOccurrencesV2) && snap.maintenanceOccurrencesV2.some(entry => entry && String(entry.id || "") === String(explicitTrace.occurrenceId || ""));
    }
    const writeResult = await writeAuthoritativeStateSnapshot(snap, { merge:true }, { expectedRevision, authoritativeTarget:saveTarget, repairProof:allowScheduledV2Dedupe ? repairAuthorization.proof : null, cuttingJobDeletionProof:deletionProof, cuttingJobHistoryRestoreProof:historyRestoreProof });
    writeRev = Number(snap?.syncMeta?.rev || 0);
    authoritativeStateWriteAttempted = writeResult.stateWriteAttempted;
    authoritativeStateWriteCompleted = writeResult.stateWriteCompleted;
    if (explicitTrace) explicitTrace.firestoreSetAttempted = writeResult.stateWriteAttempted;
    if (!writeResult.saved){
      hasPendingLocalChanges = true;
      window.__lastOrdinarySaveError = {atISO:new Date().toISOString(),errorCode:writeResult.errorCode,error:writeResult.error,stateWriteAttempted:writeResult.stateWriteAttempted,stateWriteCompleted:writeResult.stateWriteCompleted,indeterminate:writeResult.indeterminate};
      return writeResult;
    }
    if (explicitTrace) explicitTrace.firestoreSetCompleted = true;
    // Acknowledgement alone cannot establish what the authoritative document
    // contains. Read independently of Firebase v8's listener/cache view before
    // advancing the loaded revision or reporting success. Retained server log
    // evidence is the sole top-level omission made by ordinary compaction.
    const verified = await readMaintenanceTaskAuthoritativeState(saveTarget);
    if (authoritativeBackendMode === "sharded"){
      // The immutable coordinator advances syncMeta.rev after preparing the
      // transaction. Comparing verified data to the OLD local snap would
      // falsely reject a successful CAS and suspend every Storage-backed save.
      // Compare instead to the exact committed state, with independent
      // Storage reconstruction and active-index revision proof.
      const confirm = window.OMAXShardedAcknowledgement?.confirm;
      if (typeof confirm !== "function") throw Error("Storage acknowledgement verifier unavailable; preserve commit evidence.");
      confirm({
        committedState:writeResult.committedState,
        verifiedState:verified,
        expectedRevision,
        canonical:window.OMAXShardedState?.canonical
      });
      writeRev = verified.syncMeta.rev;
    }else{
      // Legacy Firestore verification must remain unchanged.
      const expectedState = {...snap};
      if (!Object.prototype.hasOwnProperty.call(expectedState,"syncProcessLog") && Object.prototype.hasOwnProperty.call(remoteData||{},"syncProcessLog")) expectedState.syncProcessLog = remoteData.syncProcessLog;
      if (!writeResult.committedState || !Number.isSafeInteger(verified?.syncMeta?.rev) || verified.syncMeta.rev <= expectedRevision
        || stableStringifyForIntegrity(verified) !== stableStringifyForIntegrity(expectedState)
        || stableStringifyForIntegrity(snap) !== stableStringifyForIntegrity(writeResult.committedState)) throw Error("Acknowledged save did not match independent backend readback. Preserve local evidence and verify before retrying.");
    }
    if (!canWriteCloud("saveCloudInternal")) throw Error("Save committed, but a separate write blocker prevents verified acknowledgement.");
    authoritativeStateVerified = true;
    // An independent read proves this commit, but a listener may already have
    // adopted a newer authoritative revision while the read was in flight.
    if (typeof window !== "undefined" && Math.max(Number(window.__loadedCloudRevisionForSaveGuard||0),Number(window.__lastLoadedCloudState?.syncMeta?.rev||0)) <= verified.syncMeta.rev){
      window.__loadedCloudRevisionForSaveGuard = authoritativeBackendMode === "sharded"
        ? verified.syncMeta.rev : Number(snap?.syncMeta?.rev || 0);
      if (explicitTrace){
        explicitTrace.loadedRevUpdatedAfterSuccessfulSave = true;
        explicitTrace.loadedRevAfterSave = Number(window.__loadedCloudRevisionForSaveGuard || 0);
      }
      window.__lastLoadedCloudState = cloneStructured(verified);
    }
    console.info("Cloud save succeeded", {
      workspaceId: WORKSPACE_ID,
      path: FB.docRef?.path || "",
      sizeBytes,
      strippedHeavyFields: Number(window.__lastStrippedHeavyFields || 0),
      layoutsIncluded: Boolean(snap && snap.dashboardLayout && snap.costLayout && snap.jobLayout)
    });
    if (writeRev > 0) lastAppliedCloudRevision = Math.max(lastAppliedCloudRevision,writeRev);
    if (FB.workspaceDoc){
      const nowMs = Date.now();
      if (nowMs - lastSaveLogWriteAt >= SAVE_LOG_THROTTLE_MS){
        lastSaveLogWriteAt = nowMs;
        try {
          await FB.workspaceDoc.collection("app").doc("saveLogs").collection("entries").add({ atISO: new Date().toISOString(), status: "saved", sizeBytes, workspaceId: WORKSPACE_ID });
        } catch (logErr){ console.warn("Failed to write save log entry", logErr); }
      }
    }
    if (window.DEBUG_MODE){
      const el = document.getElementById("dbgSnap");
      if (el) el.value = JSON.stringify(snap, null, 2);
    }
    hasPendingLocalChanges = lastLocalMutationAt !== mutationVersionAtSave;
    if (explicitTrace){
      explicitTrace.hasPendingLocalChangesAfterInternal = hasPendingLocalChanges;
      explicitTrace.saveCloudInternalReturnValue = "completed";
      explicitTrace.saveCloudInternalReturnType = "resolved";
    }
    const warnings = [];
    if (FB.workspaceDoc){
      try {
        await updateWorkspaceMetadata({
          workspaceId: WORKSPACE_ID,
          lastTouchedAt: new Date().toISOString()
        });
      } catch (metadataError){
        const warning = `Authoritative state was saved, but workspace metadata was not updated: ${String(metadataError?.message || metadataError)}`;
        warnings.push(warning);
        console.warn(warning, metadataError);
      }
    }
    return {
      saved:true,
      stateWriteAttempted:true,
      stateWriteCompleted:true,
      verified:true,
      path:authoritativeBackendMode === "sharded"
        ? (writeResult.path || "workspaces/github-prod/app/stateIndexV1")
        : (FB.docRef?.path || `workspaces/${WORKSPACE_ID}/app/state`),
      warnings
    };
  }catch(e){
    if (explicitTrace){
      explicitTrace.firestoreSetError = e?.message || String(e);
      explicitTrace.saveCloudInternalReturnValue = "threw";
      explicitTrace.saveCloudInternalReturnType = "rejected_or_caught";
      explicitTrace.hasPendingLocalChangesAfterInternal = Boolean(hasPendingLocalChanges);
    }
    console.error("Cloud save failed:", e);
    if (authoritativeStateWriteCompleted && !authoritativeStateVerified){
      hasPendingLocalChanges = true;
      const uncertain = {saved:false,verified:false,indeterminate:true,stateWriteAttempted:true,stateWriteCompleted:true,errorCode:"committed_readback_unverified",error:String(e?.message||e)};
      window.__lastOrdinarySaveError = {atISO:new Date().toISOString(),...uncertain};
      window.__autosaveDisabled = true; window.__recoveryInspectMode = true;
      window.__lastIndeterminateSave = window.__lastIndeterminateSave || uncertain;
      try { renderRecoveryDiagnosticsPanel(); } catch (_err){}
      return uncertain;
    }
    if (authoritativeStateWriteCompleted){
      return {
        saved:true,
        stateWriteAttempted:true,
        stateWriteCompleted:true,
        verified:true,
        path:FB.docRef?.path || `workspaces/${WORKSPACE_ID}/app/state`,
        warnings:[`Authoritative state was saved, but post-write bookkeeping failed: ${String(e?.message || e)}`]
      };
    }
    return {
      saved:false,
      stateWriteAttempted:authoritativeStateWriteAttempted,
      stateWriteCompleted:authoritativeStateWriteCompleted,
      indeterminate:authoritativeStateWriteAttempted && !authoritativeStateWriteCompleted,
      error:String(e?.message || e)
    };
  }
}
function recordDataFlowEvent(trigger = "save", nextSnapshot = null){
  try {
    if (!Array.isArray(window.syncProcessLog)) window.syncProcessLog = [];
    const prev = window.__lastSnapshotForFlow && typeof window.__lastSnapshotForFlow === "object" ? window.__lastSnapshotForFlow : null;
    const next = nextSnapshot && typeof nextSnapshot === "object" ? nextSnapshot : null;
    const trackedKeys = ["totalHistory", "tasksInterval", "tasksAsReq", "inventory", "inventoryFolders", "receiptTrackerWeeks", "orderRequests", "cuttingJobs", "completedCuttingJobs", "dailyCutHours", "garnetCleanings", "maintenanceTasksV2", "maintenanceCalendarInstancesV2", "maintenanceOccurrencesV2", "settingsFolders"];
    const skipTrigger = /history|syncprocesslog|data_flow_save/i.test(String(trigger || ""));
    if (skipTrigger){
      if (next) window.__lastSnapshotForFlow = next;
      return;
    }
    const changedAreas = [];
    const details = [];
    if (prev && next){
      trackedKeys.forEach(key => {
        const beforeVal = prev[key] ?? null;
        const afterVal = next[key] ?? null;
        const a = getAreaSignature(key, beforeVal);
        const b = getAreaSignature(key, afterVal);
        if (a !== b){
          changedAreas.push(key);
          const beforeCount = Array.isArray(beforeVal) ? beforeVal.length : (beforeVal && typeof beforeVal === "object" ? Object.keys(beforeVal).length : (beforeVal == null ? 0 : 1));
          const afterCount = Array.isArray(afterVal) ? afterVal.length : (afterVal && typeof afterVal === "object" ? Object.keys(afterVal).length : (afterVal == null ? 0 : 1));
          details.push(`${key}: ${beforeCount} -> ${afterCount}`);
        }
      });
    } else if (!prev && next){
      trackedKeys.forEach(key => {
        const afterVal = next[key] ?? null;
        const afterCount = Array.isArray(afterVal) ? afterVal.length : (afterVal && typeof afterVal === "object" ? Object.keys(afterVal).length : (afterVal == null ? 0 : 1));
        if (afterCount > 0){
          changedAreas.push(key);
          details.push(`${key}: initialized -> ${afterCount}`);
        }
      });
    }
    if (!changedAreas.length){
      if (next) window.__lastSnapshotForFlow = next;
      return;
    }
    const fingerprint = `${changedAreas.join(",")}::${details.join("|")}::${String(trigger || "")}`;
    if (window.__lastDataFlowFingerprint === fingerprint){
      if (next) window.__lastSnapshotForFlow = next;
      return;
    }
    window.syncProcessLog.unshift({
      atISO: new Date().toISOString(),
      eventType: "data_flow_save",
      status: "saved",
      sourceArea: trigger,
      targetArea: changedAreas.join(","),
      message: `WHAT changed: ${details.join(" | ")}; FROM: ${trigger}; TO: ${changedAreas.join(", ")}; HOW: state diff on save.`
    });
    window.__lastDataFlowFingerprint = fingerprint;
    if (window.syncProcessLog.length > 1000) window.syncProcessLog.length = 1000;
    if (next) window.__lastSnapshotForFlow = next;
  } catch (_err){}
}
function stableStringify(value){
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}
function getAreaSignature(areaKey, areaValue){
  if (!Array.isArray(areaValue) && (!areaValue || typeof areaValue !== "object")) return stableStringify(areaValue);
  if (areaKey === "inventory"){
    const rows = Array.isArray(areaValue) ? areaValue.slice() : [];
    rows.sort((a,b)=> String(a?.id || a?.pn || a?.name || "").localeCompare(String(b?.id || b?.pn || b?.name || "")));
    return stableStringify(rows.map(item => ({
      id: item?.id ?? null, name: item?.name ?? null, pn: item?.pn ?? null, qtyNew: item?.qtyNew ?? null, qtyOld: item?.qtyOld ?? null, unit: item?.unit ?? null, price: item?.price ?? null, folderId: item?.folderId ?? null, link: item?.link ?? null
    })));
  }
  if (areaKey === "receiptTrackerWeeks"){
    const weeks = Array.isArray(areaValue) ? areaValue.slice() : [];
    weeks.sort((a,b)=> String(a?.key || "").localeCompare(String(b?.key || "")));
    return stableStringify(weeks.map(week => ({
      key: week?.key ?? null,
      startISO: week?.startISO ?? null,
      endISO: week?.endISO ?? null,
      rows: (Array.isArray(week?.rows) ? week.rows.slice() : []).map(row => ({
        date: row?.date ?? null, purchased: row?.purchased ?? null, cost: row?.cost ?? null, qty: row?.qty ?? null, partNumber: row?.partNumber ?? null, inventoryItemId: row?.inventoryItemId ?? null, shipping: row?.shipping ?? null, tax: row?.tax ?? null
      })).sort((a,b)=> `${a.date||""}|${a.purchased||""}|${a.partNumber||""}`.localeCompare(`${b.date||""}|${b.purchased||""}|${b.partNumber||""}`))
    })));
  }
  return stableStringify(areaValue);
}

function mergeTotalHistoryForSave(localList, remoteList, baselineList = null){
  const map = new Map();
  const uniqueReadings = (list)=>{
    const readings = new Map();
    (Array.isArray(list) ? list : []).forEach(entry => {
      const key = normalizeDateISO(entry?.dateISO);
      const hours = Number(entry?.hours);
      if (!key || !Number.isFinite(hours) || hours < 0) return;
      readings.set(key, readings.has(key) ? null : entry);
    });
    return readings;
  };
  const baseline = uniqueReadings(baselineList);
  const local = uniqueReadings(localList);
  const remote = uniqueReadings(remoteList);
  const ingest = (list)=>{
    (Array.isArray(list) ? list : []).forEach((entry)=>{
      const key = normalizeDateISO(entry?.dateISO);
      const hours = Number(entry?.hours);
      if (!key || !Number.isFinite(hours) || hours < 0) return;
      const prev = map.get(key);
      // Only a unique local edit of the revision-matched loaded reading may
      // lower a saved value. Unknown baselines keep the prior max safeguard.
      const prior = baseline.get(key);
      const current = remote.get(key);
      const corrected = list === localList && local.get(key) === entry && prior && current
        && Number(prior.hours) === Number(current.hours) && hours !== Number(prior.hours);
      if (!prev || hours >= prev.hours || corrected){
        map.set(key, { ...prev, ...entry, dateISO: key, hours });
      }
    });
  };
  ingest(remoteList);
  ingest(localList);
  return Array.from(map.values()).sort((a,b)=> String(a.dateISO).localeCompare(String(b.dateISO)));
}

function mergeDailyCutHoursForSave(localList, remoteList){
  const merged = normalizeDailyCutHours([...(Array.isArray(remoteList) ? remoteList : []), ...(Array.isArray(localList) ? localList : [])]);
  return Array.isArray(merged) ? merged : [];
}

/* PRB nested retention: no removed records, rewritten evidence or unaudited corrections. */
function validatePumpBaselineRetention(beforePump, afterPump){
  const fail = error=>({valid:false,error});
  if ((beforePump?.baselineHistory !== undefined && !Array.isArray(beforePump.baselineHistory))
    || (afterPump?.baselineHistory !== undefined && !Array.isArray(afterPump.baselineHistory))) return fail("Pump baseline history must remain an array.");
  const before = beforePump?.baselineHistory ?? [], after = afterPump?.baselineHistory ?? [];
  if (!Array.isArray(before) || !Array.isArray(after)) return fail("Pump baseline history must remain an array.");
  const dateValid = value=>typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value+"T00:00:00.000Z")) && new Date(value+"T00:00:00.000Z").toISOString().slice(0,10) === value;
  const pairValid = value=>value && typeof value.rpm === "number" && Number.isFinite(value.rpm) && value.rpm > 0 && dateValid(value.effectiveDateISO)
    && (!Object.hasOwn(value,"note") || typeof value.note === "string");
  const values = row=>({rpm:row.rpm,effectiveDateISO:row.effectiveDateISO,...(Object.hasOwn(row,"note") ? {note:row.note} : {})});
  const equal = (a,b)=>stableStringifyForIntegrity(a) === stableStringifyForIntegrity(b);
  const ids = new Set(), dates = new Set(), correctionIds = new Set();
  if (new Set(before.map(record=>record?.id)).size !== before.length) return fail("Existing pump baseline identity is ambiguous; recovery review is required.");
  for (const record of after){
    if (!pairValid(record) || typeof record.id !== "string" || !record.id.trim() || ids.has(record.id) || dates.has(record.effectiveDateISO)
      || !Array.isArray(record.corrections)) return fail("Pump baseline identity, effective date or correction history is invalid/ambiguous.");
    ids.add(record.id); dates.add(record.effectiveDateISO);
    for (const correction of record.corrections){
      if (!correction || typeof correction.id !== "string" || !correction.id.trim() || correctionIds.has(correction.id)
        || !pairValid(correction.before) || !pairValid(correction.after) || !String(correction.reason || "").trim()
        || !Number.isFinite(Date.parse(correction.recordedAtISO))) return fail("Pump baseline correction evidence is invalid.");
      correctionIds.add(correction.id);
    }
    for (let index=1;index<record.corrections.length;index++){
      if (!equal(record.corrections[index-1].after,record.corrections[index].before)) return fail("Pump baseline correction chain is discontinuous.");
    }
    if (record.corrections.length && !equal(record.corrections[record.corrections.length-1].after,values(record)))
      return fail("Pump baseline value differs from its latest correction evidence.");
  }
  for (const previous of before){
    const current = after.find(record=>record.id === previous.id);
    if (!current) return fail("An existing pump baseline record would be removed.");
    const oldCorrections = previous.corrections;
    if (!Array.isArray(oldCorrections) || current.corrections.length < oldCorrections.length
      || !oldCorrections.every((correction,index)=>equal(correction,current.corrections[index]))) return fail("Existing pump baseline correction evidence would be removed or rewritten.");
    for (const field of Object.keys(previous).filter(field=>!["rpm","effectiveDateISO","note","corrections"].includes(field))){
      if (!Object.hasOwn(current,field) || !equal(previous[field],current[field])) return fail("Pump baseline identity/context/creation evidence would change.");
    }
    let pair = values(previous);
    for (const correction of current.corrections.slice(oldCorrections.length)){
      if (!equal(pair,correction.before)) return fail("Pump baseline correction chain does not match the previous value.");
      pair = correction.after;
    }
    if (!equal(pair,values(current))) return fail("Pump baseline values changed without accountable correction evidence.");
  }
  return {valid:true};
}
/* End PRB nested retention. */
function mergePumpEffForSave(localPump, remotePump){
  const local = localPump && typeof localPump === "object" ? localPump : {};
  const remote = remotePump && typeof remotePump === "object" ? remotePump : {};
  const historyPresent = local.baselineHistory !== undefined || remote.baselineHistory !== undefined;
  let baselineHistory;
  if (historyPresent){
    if ((local.baselineHistory !== undefined && !Array.isArray(local.baselineHistory)) || (remote.baselineHistory !== undefined && !Array.isArray(remote.baselineHistory))) throw Error("Invalid pump baseline history shape.");
    const byId = new Map((remote.baselineHistory || []).map(record=>[record.id,record]));
    (local.baselineHistory || []).forEach(record=>byId.set(record.id,record));
    baselineHistory = Array.from(byId.values()).sort((a,b)=>String(a.effectiveDateISO).localeCompare(String(b.effectiveDateISO)));
    const retention = validatePumpBaselineRetention(remote,{...local,baselineHistory});
    if (!retention.valid) throw Error(retention.error);
  }
  // An unrelated whole-app save is not a pump edit. Preserve identical
  // authoritative history verbatim, including record order, RPM precision,
  // note whitespace and extension fields; retain the merge for actual drift.
  if (localPump && remotePump && typeof localPump === "object" && typeof remotePump === "object"
    && !Array.isArray(localPump) && !Array.isArray(remotePump)
    && stableStringifyForIntegrity(local) === stableStringifyForIntegrity(remote))
    return JSON.parse(JSON.stringify(remote));
  // A reviewed history append must also keep every existing measurement and
  // all non-measurement evidence exact. Recognize only a valid, unique-date
  // superset retaining the complete remote sequence; missing or changed remote
  // evidence still goes through the existing guarded merge below.
  const localEntries=Array.isArray(local.entries)?local.entries:null;
  const remoteEntries=Array.isArray(remote.entries)?remote.entries:null;
  const withoutEntries=pump=>Object.fromEntries(Object.entries(pump).filter(([field])=>field!=="entries"));
  const validEntries=entries=>new Set(entries.map(entry=>entry?.dateISO)).size===entries.length
    &&entries.every(entry=>entry&&typeof entry==="object"&&!Array.isArray(entry)
      &&typeof entry.dateISO==="string"&&normalizeDateISO(entry.dateISO)===entry.dateISO
      &&Number.isFinite(Number(entry.rpm))&&Number(entry.rpm)>0);
  if(localEntries&&remoteEntries&&localEntries.length>remoteEntries.length
    &&validEntries(localEntries)&&validEntries(remoteEntries)
    &&stableStringifyForIntegrity(withoutEntries(local))===stableStringifyForIntegrity(withoutEntries(remote))){
    const remoteDates=new Set(remoteEntries.map(entry=>entry.dateISO));
    if(stableStringifyForIntegrity(localEntries.filter(entry=>remoteDates.has(entry.dateISO)))===stableStringifyForIntegrity(remoteEntries))
      return JSON.parse(JSON.stringify(local));
  }
  const evidence = pump=>Object.fromEntries(Object.entries(pump).filter(([field])=>field !== "baselineHistory"));
  // Baseline-only changes must not round, re-date, reorder or trim measurements
  // and notes. Preserve the complete unchanged evidence verbatim.
  if (historyPresent && stableStringifyForIntegrity(evidence(local)) === stableStringifyForIntegrity(evidence(remote)))
    return {...remote,...local,baselineHistory};
  const merged = {
    ...remote, ...local,
    baselineRPM: Number.isFinite(Number(local.baselineRPM)) && Number(local.baselineRPM) > 0 ? Number(local.baselineRPM) : (Number.isFinite(Number(remote.baselineRPM)) && Number(remote.baselineRPM) > 0 ? Number(remote.baselineRPM) : null),
    baselineDateISO: normalizeDateISO(local.baselineDateISO || remote.baselineDateISO || null),
    entries: [],
    notes: []
  };
  if (historyPresent) merged.baselineHistory = baselineHistory;

  const entryMap = new Map();
  const ingestEntries = (list, preferLocal=false)=>{
    (Array.isArray(list) ? list : []).forEach((entry)=>{
      const key = normalizeDateISO(entry?.dateISO);
      const rpm = Number(entry?.rpm);
      if (!key || !Number.isFinite(rpm) || rpm <= 0) return;
      const normalized = { ...entry, dateISO: key, rpm: Math.round(rpm), timeISO: String(entry?.timeISO || "12:00") };
      if (!entryMap.has(key) || preferLocal) entryMap.set(key, normalized);
    });
  };
  ingestEntries(remote.entries, false);
  ingestEntries(local.entries, true);
  merged.entries = Array.from(entryMap.values()).sort((a,b)=> String(a.dateISO).localeCompare(String(b.dateISO)));

  const noteMap = new Map();
  const ingestNotes = (list, preferLocal=false)=>{
    (Array.isArray(list) ? list : []).forEach((note)=>{
      const dateISO = normalizeDateISO(note?.dateISO);
      const range = String(note?.range || "all");
      const text = String(note?.text || "").trim();
      if (!dateISO || !text) return;
      const key = `${dateISO}__${range}`;
      const current = noteMap.get(key);
      const updated = String(note?.updatedISO || "");
      const next = { ...note, dateISO, range, text, updatedISO: updated || new Date().toISOString() };
      if (!current || preferLocal || updated >= String(current.updatedISO || "")) noteMap.set(key, next);
    });
  };
  ingestNotes(remote.notes, false);
  ingestNotes(local.notes, true);
  merged.notes = Array.from(noteMap.values()).sort((a,b)=> String(b.dateISO).localeCompare(String(a.dateISO)));

  return merged;
}
function getTrackedStateSignature(snapshot){
  const snap = snapshot && typeof snapshot === "object" ? snapshot : {};
  const tracked = {
    totalHistory: snap.totalHistory ?? null,
    tasksInterval: snap.tasksInterval ?? null,
    tasksAsReq: snap.tasksAsReq ?? null,
    inventory: snap.inventory ?? null,
    inventoryFolders: snap.inventoryFolders ?? null,
    receiptTrackerWeeks: snap.receiptTrackerWeeks ?? null,
    orderRequests: snap.orderRequests ?? null,
    cuttingJobs: snap.cuttingJobs ?? null,
    completedCuttingJobs: snap.completedCuttingJobs ?? null,
    dailyCutHours: snap.dailyCutHours ?? null,
    garnetCleanings: snap.garnetCleanings ?? null,
    maintenanceTasksV2: snap.maintenanceTasksV2 ?? null,
    maintenanceCalendarInstancesV2: snap.maintenanceCalendarInstancesV2 ?? null,
    maintenanceOccurrencesV2: snap.maintenanceOccurrencesV2 ?? null,
    settingsFolders: snap.settingsFolders ?? null
  };
  const normalized = Object.fromEntries(Object.entries(tracked).map(([k,v]) => [k, getAreaSignature(k, v)]));
  return stableStringify(normalized);
}
function saveCloudDebounced(){
  if (window.__waterQualityMutationPending){
    hasPendingLocalChanges=true;lastLocalMutationAt=Math.max(Date.now(),lastLocalMutationAt+1);
    return cloudSaveNoWriteFailure("water_quality_verification_pending", "A water-quality check is being verified; other edits remain pending.");
  }
  if (window.__pumpBaselineMutationPending || window.__pumpLogMutationPending){
    hasPendingLocalChanges=true;lastLocalMutationAt=Math.max(Date.now(),lastLocalMutationAt+1);
    return cloudSaveNoWriteFailure("pump_baseline_verification_pending", "A pump change is being verified; other edits remain pending.");
  }
  if (window.__inventoryMaterialMutationPending){
    hasPendingLocalChanges=true;lastLocalMutationAt=Math.max(Date.now(),lastLocalMutationAt+1);
    return cloudSaveNoWriteFailure("material_verification_pending", "A material change is being verified; other edits remain pending.");
  }
  if (!canWriteCloud("saveCloudDebounced")) return cloudSaveNoWriteFailure("cloud_write_gate_closed", "Cloud writes are currently blocked.");
  if (isVercelPreviewRuntime()){
    const host = (typeof window !== "undefined" && window.location) ? String(window.location.hostname || "") : "";
    console.warn(`Cloud save skipped: previewReadonly=1 on preview host (${host}) for workspace ${WORKSPACE_ID}.`);
    return cloudSaveNoWriteFailure("preview_readonly", "Cloud save is disabled in preview read-only mode.");
  }
  hasPendingLocalChanges = true;
  lastLocalMutationAt = Math.max(Date.now(), lastLocalMutationAt + 1);
  try {
    if (typeof setSettingsFolders === "function") setSettingsFolders(window.settingsFolders);
  } catch (err) {
    console.warn("Failed to normalize folders before save:", err);
  }
  try {
    if (typeof captureHistorySnapshot === "function") captureHistorySnapshot();
  } catch (err) {
    console.warn("History capture before save failed:", err);
  }
  saveCloudInternal();
}
function saveCloudNow(saveOptions = {}){
  if (window.__waterQualityMutationPending){
    hasPendingLocalChanges=true;lastLocalMutationAt=Math.max(Date.now(),lastLocalMutationAt+1);
    return Promise.resolve(cloudSaveNoWriteFailure("water_quality_verification_pending", "A water-quality check is being verified; other edits remain pending."));
  }
  if (window.__pumpBaselineMutationPending || window.__pumpLogMutationPending){
    hasPendingLocalChanges=true;lastLocalMutationAt=Math.max(Date.now(),lastLocalMutationAt+1);
    return Promise.resolve(cloudSaveNoWriteFailure("pump_baseline_verification_pending", "A pump change is being verified; other edits remain pending."));
  }
  if (window.__inventoryMaterialMutationPending){
    hasPendingLocalChanges=true;lastLocalMutationAt=Math.max(Date.now(),lastLocalMutationAt+1);
    return Promise.resolve(cloudSaveNoWriteFailure("material_verification_pending", "A material change is being verified; other edits remain pending."));
  }
  if (!canWriteCloud("saveCloudNow")) return Promise.resolve(cloudSaveNoWriteFailure("cloud_write_gate_closed", "Cloud writes are currently blocked."));
  if (isVercelPreviewRuntime()){
    const host = (typeof window !== "undefined" && window.location) ? String(window.location.hostname || "") : "";
    console.warn(`Cloud save skipped: previewReadonly=1 on preview host (${host}) for workspace ${WORKSPACE_ID}.`);
    return Promise.resolve(cloudSaveNoWriteFailure("preview_readonly", "Cloud save is disabled in preview read-only mode."));
  }
  hasPendingLocalChanges = true;
  lastLocalMutationAt = Math.max(Date.now(), lastLocalMutationAt + 1);
  try {
    if (typeof setSettingsFolders === "function") setSettingsFolders(window.settingsFolders);
  } catch (err) {
    console.warn("Failed to normalize folders before save:", err);
  }
  try {
    // CJD captures history only after the authoritative deletion is confirmed.
    if (!saveOptions.cuttingJobDeletionToken && typeof captureHistorySnapshot === "function") captureHistorySnapshot();
  } catch (err) {
    console.warn("History capture before save failed:", err);
  }
  if (typeof saveCloudInternal.now === "function"){
    return saveCloudInternal.now(saveOptions);
  }
  if (typeof saveCloudInternal.flushResult === "function"){
    const result = saveCloudInternal.flushResult();
    if (result !== false) return result;
    return saveCloudInternal(saveOptions);
  }
  if (typeof saveCloudInternal.flush === "function"){
    const flushed = saveCloudInternal.flush();
    if (!flushed){
      return saveCloudInternal(saveOptions);
    }
    return flushed;
  }else{
    return saveCloudInternal(saveOptions);
  }
}

/* Water quality: isolated history mutation through the shared guarded writer. */
async function saveWaterQualityCheck(request){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("saving");
  try {
  const failure=error=>({saved:false,verified:false,error:String(error?.message||error)});
  const available=()=>FB.ready&&FB.user&&!isVercelPreviewRuntime()&&!window.__categoryMutationPending
    &&!window.__inventoryMaterialMutationPending&&canWriteCloud("water quality commit");
  if(window.__waterQualityMutationPending||!available())return failure("Water-quality saving is unavailable during another save or recovery review.");
  const captured=cloneStructured(request),target=captureCuttingJobSaveTarget(),actor=FB.user.uid;
  const key=stableStringifyForIntegrity;
  const business=value=>Object.fromEntries(Object.entries(value||{}).filter(([name])=>!["syncMeta","saveMeta","syncProcessLog"].includes(name)));
  const loaded=value=>Object.fromEntries(Object.entries(value||{}).filter(([name])=>name!=="syncProcessLog"));
  let ownsLock=false,invoked=false,acknowledged=false;
  const suspend=error=>{
    const result={...failure(error),indeterminate:true,requiresReload:true};
    window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastIndeterminateSave=result;
    window.__lastWaterQualitySaveEvidence={request:captured,result};
    try{renderRecoveryDiagnosticsPanel();}catch(_){}
    return result;
  };
  const read=async()=>{
    const envelope=await readInventoryMaterialAuthoritativeState();
    const expectedReadSource=authoritativeBackendMode==="sharded"?"storage_manifest_verified":"backend_transaction";
    const expectedPath=authoritativeBackendMode==="sharded"?window.OMAXShardedCommit.INDEX_PATH:target.path;
    if(!cuttingJobSaveTargetIsCurrent(target)||envelope?.readSource!==expectedReadSource||envelope.path!==expectedPath
      ||!envelope.state||!Number.isSafeInteger(envelope.revision)||envelope.revision!==envelope.state.syncMeta?.rev)
      throw Error("Water-quality verification requires an independent read of the current backend document.");
    return cloneStructured(envelope.state);
  };
  try{
    await cloudSaveQueue;
    if(window.__waterQualityMutationPending||!available()||hasPendingLocalChanges)throw Error("Other changes must finish saving before submitting a water-quality check.");
    window.__waterQualityMutationPending=true;ownsLock=true;
    const source=await read(),revision=source.syncMeta.rev,version=lastLocalMutationAt,sourceKey=key(source);
    const localMatches=()=>available()&&cuttingJobSaveTargetIsCurrent(target)&&FB.user.uid===actor
      &&!hasPendingLocalChanges&&lastLocalMutationAt===version&&window.__loadedCloudRevisionForSaveGuard===revision
      &&key(loaded(window.__lastLoadedCloudState))===key(loaded(source))
      &&key(business(getInventoryIdentityRepairLocalState()))===key(business(source));
    if(!localMatches()||!checkAuthoritativeIdentityIntegrity(source).valid)throw Error("Water-quality baseline changed. Reload and review before saving.");
    const intended=window.OMAXWaterQuality.plan(source,captured,actor,new Date().toISOString());
    const expected=key(business(intended));
    // A retry of the same already-committed ID is an independently read no-op.
    if(expected===key(business(source)))return {saved:true,verified:true,noOp:true};
    const queued=cloudSaveQueue.then(()=>{
      if(!localMatches())return cloudSaveNoWriteFailure("water_quality_source_changed","Water-quality baseline changed before saving.");
      invoked=true;
      return writeAuthoritativeStateSnapshot(intended,{mergeFields:["waterQualityChecks","syncMeta"]},{
        expectedRevision:revision,authoritativeTarget:target,waterQualityMutation:true,
        validateSourceState:remote=>key(remote)===sourceKey&&localMatches(),
        validatePreparedState:pending=>key(business(pending))===expected&&localMatches()
      });
    });
    cloudSaveQueue=queued.catch(()=>{});
    const written=await queued;
    acknowledged=written?.saved===true&&written.stateWriteCompleted===true;
    if(!acknowledged){
      if(written?.indeterminate||written?.stateWriteAttempted&&!written.definiteFailure)return suspend(written?.error||"Water-quality write outcome is unknown. Reload before retrying.");
      invoked=false;return failure(written?.error||"Firebase rejected the water-quality write.");
    }
    const committed=written.committedState;
    if(!Number.isSafeInteger(committed?.syncMeta?.rev)||committed.syncMeta.rev<=revision
      ||typeof committed.syncMeta.updatedBy!=="string"||!committed.syncMeta.updatedBy
      ||key(business(committed))!==expected) return suspend("Water-quality transaction acknowledgement does not match the submitted check. Reload before retrying.");
    const verified=await read();
    if(key(verified)!==key(committed)||!localMatches()||!checkAuthoritativeIdentityIntegrity(verified).valid)
      return suspend("Water-quality backend readback did not match the committed check. The write may have completed; reload before retrying.");
    if(adoptIdentityCheckedAuthoritativeState(verified)?.recovery!==false)return suspend("Verified water-quality history could not be adopted. Reload before retrying.");
    // Backups are best effort after authoritative verification, never the commit.
    try{persistLocalStateBackup(verified);}catch(error){console.warn("Water-quality backend saved; local backup unavailable",error);}
    return {saved:true,verified:true,revision:verified.syncMeta.rev};
  }catch(error){return invoked||acknowledged?suspend(error):failure(error);}
  finally{if(ownsLock)window.__waterQualityMutationPending=false;}
  } finally { firebaseOperation?.release(); }
}
window.saveWaterQualityCheck=saveWaterQualityCheck;
window.addEventListener?.("beforeunload",event=>{if(window.__waterQualityMutationPending){event.preventDefault();event.returnValue="";}});
/* End water quality verified mutation. */

/* CJCAT: one verified backend transaction updates folder metadata and linked job Project Numbers. */
async function saveCuttingJobCategoryChange(request){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("updating");
  try {
  const failure=error=>({saved:false,error:String(error?.message||error)});
  if(window.__categoryMutationPending||window.__pumpLogMutationPending||window.__pumpBaselineMutationPending
    ||window.__inventoryMaterialMutationPending||!FB.ready||!FB.user||isVercelPreviewRuntime()
    ||!canWriteCloud("cutting-job category edit"))return failure("Category editing is unavailable while another save or recovery review is active.");
  if(typeof window.CuttingJobCategoryEdit?.plan!=="function")return failure("Category editor is unavailable.");
  window.__categoryMutationPending=true;
  let target;
  try{target=captureCuttingJobSaveTarget();}
  catch(error){window.__categoryMutationPending=false;return failure(error);}
  const key=stableStringifyForIntegrity, actor=FB.user.uid,client=getCloudSyncClientId();
  let writeStarted=false,acknowledged=false;
  const evidence={request:cloneStructured(request)};
  const business=state=>Object.fromEntries(Object.entries(state||{}).filter(([field])=>!["syncMeta","saveMeta","syncProcessLog"].includes(field)));
  const loaded=state=>Object.fromEntries(Object.entries(state||{}).filter(([field])=>field!=="syncProcessLog"));
  const suspend=error=>{
    const result={...failure(error),indeterminate:true,stateWriteAttempted:writeStarted,stateWriteCompleted:acknowledged};
    window.__autosaveDisabled=true;window.__recoveryInspectMode=true;window.__lastIndeterminateSave=result;
    window.__lastCategoryMutationEvidence={...evidence,result};
    window.__cuttingJobDisplayUnconfirmed=true;refreshCuttingJobVerificationNotice();
    try{renderRecoveryDiagnosticsPanel();}catch(_){}
    return result;
  };
  const read=async()=>{
    const envelope=await readInventoryMaterialAuthoritativeState();
    const expectedPath=authoritativeBackendMode==="sharded"?window.OMAXShardedCommit.INDEX_PATH:target.path;
    if(!cuttingJobSaveTargetIsCurrent(target)||envelope?.path!==expectedPath
      ||!envelope.state||!Number.isSafeInteger(envelope.revision)
      ||envelope.revision!==envelope.state.syncMeta?.rev)throw Error("Independent category backend read is incomplete or changed.");
    return cloneStructured(envelope.state);
  };
  try{
    await cloudSaveQueue;
    if(hasPendingLocalChanges)throw Error("Other unsaved changes must finish before editing a category.");
    const source=await read(),revision=source.syncMeta.rev,version=lastLocalMutationAt;
    evidence.source=source;
    const sourceKey=key(source),localMatches=()=>cuttingJobSaveTargetIsCurrent(target)
      &&FB.user?.uid===actor&&!hasPendingLocalChanges&&lastLocalMutationAt===version
      &&window.__loadedCloudRevisionForSaveGuard===revision
      &&key(loaded(window.__lastLoadedCloudState))===key(loaded(source))
      &&key(business(getInventoryIdentityRepairLocalState()))===key(business(source));
    if(!localMatches()||!checkAuthoritativeIdentityIntegrity(source).valid)throw Error("Category source or identities differ from the loaded workspace. Reload before editing.");
    const planned=window.CuttingJobCategoryEdit.plan(source,request);
    if(!planned.ok)throw Error(planned.reason);
    if(!planned.summary.changed)return {saved:false,unchanged:true,error:"No category changes to save."};
    if(request.expectedActiveCount!==undefined && Number(request.expectedActiveCount)!==planned.summary.activeCount
      ||request.expectedCompletedCount!==undefined && Number(request.expectedCompletedCount)!==planned.summary.completedCount)
      throw Error("The number of associated cutting jobs changed since confirmation. Review again.");
    // A second source comparison inside CAS rejects changes after the reviewed preview.
    if(request.expectedOldName!==undefined&&String(request.expectedOldName)!==String(source.jobFolders.find(f=>String(f.id)===String(request.categoryId))?.name??""))
      throw Error("Category name changed since the editor opened.");
    if(request.expectedOldProjectNumber!==undefined){
      const folder=source.jobFolders.find(f=>String(f.id)===String(request.categoryId));
      const current=String(folder?.projectNumber??window.CuttingJobHistory.leadingProject(folder?.name)??"");
      if(String(request.expectedOldProjectNumber)!==current)throw Error("Category Project Number changed since the editor opened.");
    }
    const intended=cloneStructured(planned.next),expectedFields=["jobFolders","cuttingJobs","completedCuttingJobs"];
    evidence.intended={summary:planned.summary,fields:expectedFields.map(field=>({field,records:intended[field]?.length}))};
    const expected=key(Object.fromEntries(expectedFields.map(field=>[field,intended[field]])));
    const queued=cloudSaveQueue.then(()=>{
      if(!localMatches())return cloudSaveNoWriteFailure("category_source_changed","Category data changed before the save.");
      writeStarted=true;
      return writeAuthoritativeStateSnapshot(intended,{mergeFields:[...expectedFields,"syncMeta"]},{
        expectedRevision:revision,authoritativeTarget:target,
        validateSourceState:remote=>key(remote)===sourceKey&&localMatches(),
        validatePreparedState:pending=>key(Object.fromEntries(expectedFields.map(field=>[field,pending[field]])))===expected&&localMatches()
      });
    });
    cloudSaveQueue=queued.catch(()=>{});
    const written=await queued;
    evidence.writeResult={saved:written?.saved,error:written?.error,errorCode:written?.errorCode};
    acknowledged=written?.saved===true&&written.stateWriteCompleted===true;
    if(!acknowledged){
      if(written?.indeterminate||(written?.stateWriteAttempted&&!written?.definiteFailure))return suspend(written?.error||"Category write outcome is uncertain.");
      writeStarted=false;
      return failure(written?.error||"Category write was rejected.");
    }
    const committed=written.committedState,revisionAfter=committed?.syncMeta?.rev;
    if(!Number.isSafeInteger(revisionAfter)||revisionAfter<=revision||committed.syncMeta.updatedBy!==client
      ||expectedFields.some(field=>key(committed[field])!==key(intended[field])))return suspend("Category transaction acknowledgement differs from reviewed changes.");
    const verified=await read();
    evidence.verifiedRevision=verified.syncMeta?.rev;
    if(verified.syncMeta.rev!==revisionAfter||key(verified)!==key(committed)
      ||!checkAuthoritativeIdentityIntegrity(verified).valid)return suspend("Category readback differed from the committed transaction.");
    if(!localMatches()||!canWriteCloud("category verified adoption"))return suspend("Workspace changed before category adoption.");
    const adopted=adoptIdentityCheckedAuthoritativeState(verified);
    if(!adopted?.loaded||adopted.recovery)return suspend("Verified category state failed authoritative adoption.");
    persistLocalStateBackup(verified);
    window.__cuttingJobDisplayUnconfirmed=false;refreshCuttingJobVerificationNotice();
    return {saved:true,verified:true,summary:planned.summary,revision:revisionAfter};
  }catch(error){return writeStarted||acknowledged?suspend(error):failure(error);}
  finally{window.__categoryMutationPending=false;}
  } finally { firebaseOperation?.release(); }
}
window.saveCuttingJobCategoryChange=saveCuttingJobCategoryChange;
window.addEventListener?.("beforeunload",event=>{if(window.__categoryMutationPending){event.preventDefault();event.returnValue="";}});
/* End CJCAT verified category mutation. */

/* PRB verified baseline action; uses the existing queue, writer and backend reader. */
async function savePumpBaseline(action){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("saving");
  try {
  const failure = error=>({saved:false,error:String(error?.message || error)});
  if (window.__pumpBaselineMutationPending || window.__inventoryMaterialMutationPending
    || !canWriteCloud("pump baseline commit") || !FB.ready || !FB.user || isVercelPreviewRuntime()) return failure("Baseline editing is unavailable while writes are blocked or another verified action is pending.");
  window.__pumpBaselineMutationPending = true;
  const targetDoc=FB.docRef,targetDb=FB.db,targetActor=FB.user.uid;
  const targetMatches=()=>FB.ready && FB.docRef===targetDoc && FB.db===targetDb && FB.user?.uid===targetActor;
  let writeStarted = false, acknowledged = false;
  const evidence = {action:cloneStructured(action)};
  const key = stableStringifyForIntegrity;
  const business = state=>Object.fromEntries(Object.entries(state || {}).filter(([field])=>!["syncMeta","saveMeta","syncProcessLog"].includes(field)));
  const read = async()=>{
    // Reuse main's independent transaction.get backend lookup. It never queues
    // a write and cannot reuse Firebase v8's active/cached snapshot view.
    const envelope = await readInventoryMaterialAuthoritativeState();
    const state = envelope?.state;
    const expectedPath=authoritativeBackendMode==="sharded"?window.OMAXShardedCommit.INDEX_PATH:targetDoc?.path;
    if (!targetMatches() || envelope?.path !== expectedPath || !state || typeof state !== "object" || Array.isArray(state) || !state.pumpEff || typeof state.pumpEff !== "object"
      || !Number.isSafeInteger(envelope.revision) || envelope.revision !== state.syncMeta?.rev) throw Error("Independent authoritative pump read is incomplete or has an invalid revision.");
    return cloneStructured(state);
  };
  const suspend = error=>{
    const result = {...failure(error),indeterminate:true,verificationCompleted:false,stateWriteAttempted:writeStarted,stateWriteCompleted:acknowledged};
    window.__autosaveDisabled = true; window.__recoveryInspectMode = true;
    window.__lastPumpBaselineMutationEvidence = {...evidence,result};
    window.__lastIndeterminateSave = result;
    try { renderRecoveryDiagnosticsPanel(); } catch (diagnosticError){ console.warn("Pump verification diagnostics unavailable",diagnosticError); }
    return result;
  };
  try {
    await cloudSaveQueue;
    if (hasPendingLocalChanges) throw Error("Other changes are still pending. Wait for their save or reload before editing a baseline.");
    const source = await read(); evidence.source = source;
    const sourceKey = key(source), version = lastLocalMutationAt, revision = source.syncMeta.rev;
    // Ordinary saves intentionally compact syncProcessLog out of their cached
    // snapshot while Firestore merge writes may retain an older server log.
    // Exclude only that non-business log from loaded-cache agreement. The CAS
    // source validator and committed/readback verification still compare it.
    const loadedEvidence = state=>Object.fromEntries(Object.entries(state || {}).filter(([field])=>field !== "syncProcessLog"));
    const localMatches = ()=>targetMatches() && !hasPendingLocalChanges && lastLocalMutationAt === version
      && window.__loadedCloudRevisionForSaveGuard === revision && key(loadedEvidence(window.__lastLoadedCloudState)) === key(loadedEvidence(source))
      && key(business(getInventoryIdentityRepairLocalState())) === key(business(source));
    if (!localMatches() || !checkAuthoritativeIdentityIntegrity(source).valid) throw Error("The authoritative pump source or local revision changed. Reload and review before saving.");
    const intendedPump = window.preparePumpBaselineChange(source.pumpEff,action,{id:genId("pump_baseline"),correctionId:genId("pump_baseline_correction"),
      atISO:new Date().toISOString(),actor:FB.user.uid || getCloudSyncClientId()});
    if (!intendedPump) return failure("No baseline values changed.");
    const intended = {...cloneStructured(source),pumpEff:intendedPump};
    const frozenIntended = cloneStructured(intended); evidence.intended = frozenIntended;
    const retention = validatePumpBaselineRetention(source.pumpEff,intendedPump);
    if (!retention.valid) throw Error(retention.error);
    if (!checkAuthoritativeIdentityIntegrity(intended).valid) throw Error("Baseline identities require recovery review; no write was attempted.");
    const expected = key(intended), client = getCloudSyncClientId();
    const queued = cloudSaveQueue.then(()=>{
      if (!localMatches()) return cloudSaveNoWriteFailure("pump_source_changed","Local state changed before the pump transaction.");
      writeStarted = true;
      return writeAuthoritativeStateSnapshot(intended,{mergeFields:["pumpEff","syncMeta"]},{expectedRevision:revision,pumpBaselineMutation:true,
        validateSourceState:remote=>key(remote) === sourceKey && localMatches(),
        validatePreparedState:pending=>key(pending) === expected && localMatches()});
    });
    cloudSaveQueue = queued.catch(()=>{});
    const written = await queued; evidence.writeResult = written;
    acknowledged = written?.saved === true && written.stateWriteCompleted === true;
    if (!acknowledged){
      if (written?.indeterminate || (written?.stateWriteAttempted && !written.definiteFailure)) return suspend(written?.error || "Pump write outcome is uncertain. Reload and verify before retrying.");
      writeStarted = false;
      return failure(written?.error || "The guarded baseline save was rejected.");
    }
    const committed = written.committedState, sync = committed?.syncMeta;
    const retainedSync = meta=>Object.fromEntries(Object.entries(meta || {}).filter(([field])=>!["rev","updatedAtISO","updatedBy"].includes(field)));
    if (!committed || !Number.isSafeInteger(sync?.rev) || sync.rev <= revision || sync.updatedBy !== client
      || typeof sync.updatedAtISO !== "string" || !Number.isFinite(Date.parse(sync.updatedAtISO))
      || key(retainedSync(sync)) !== key(retainedSync(source.syncMeta))
      || key(committed) !== key({...frozenIntended,syncMeta:sync})) return suspend("Pump writer acknowledgement differs from the intended protected state.");
    const verified = await read(); evidence.readback = verified;
    if (verified.syncMeta.rev !== sync.rev || key(verified) !== key(committed) || !checkAuthoritativeIdentityIntegrity(verified).valid)
      return suspend("Authoritative pump verification failed: baseline, revision or unrelated data differs. Do not retry before recovery review.");
    if (!localMatches() || !canWriteCloud("pump baseline commit")) return suspend("Local evidence changed during pump verification; confirmed server evidence was preserved for recovery review.");
    const adopted = adoptIdentityCheckedAuthoritativeState(verified);
    if (!adopted?.loaded || adopted.recovery) return suspend("Verified pump state could not pass authoritative adoption checks.");
    persistLocalStateBackup(verified);
    return {saved:true,verificationCompleted:true,stateWriteAttempted:true,stateWriteCompleted:true,revision:verified.syncMeta.rev};
  } catch (error){
    return writeStarted || acknowledged ? suspend(error) : failure(error);
  } finally {
    window.__pumpBaselineMutationPending = false;
  }
  } finally { firebaseOperation?.release(); }
}
window.savePumpBaseline = savePumpBaseline;
window.addEventListener?.("beforeunload",event=>{
  if (!window.__pumpBaselineMutationPending) return;
  event.preventDefault(); event.returnValue = "";
});
/* End PRB verified baseline action. */

/* POLISHv2 verified measurement action; baseline editing remains separate. */
async function savePumpLogChange(action){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("saving");
  try {
  const failure = error=>({saved:false,error:String(error?.message || error)});
  if (window.__pumpLogMutationPending || window.__pumpBaselineMutationPending || window.__inventoryMaterialMutationPending
    || !canWriteCloud("pump log commit") || !FB.ready || !FB.user || isVercelPreviewRuntime()) return failure("Pump log editing is unavailable while writes are blocked or another verified action is pending.");
  action = cloneStructured(action);
  window.__pumpLogMutationPending = true;
  const targetDoc=FB.docRef,targetDb=FB.db,targetActor=FB.user.uid;
  const targetMatches=()=>FB.ready && FB.docRef===targetDoc && FB.db===targetDb && FB.user?.uid===targetActor;
  let writeStarted = false, acknowledged = false;
  const evidence = {action:cloneStructured(action)};
  const key = stableStringifyForIntegrity;
  const business = state=>Object.fromEntries(Object.entries(state || {}).filter(([field])=>!["syncMeta","saveMeta","syncProcessLog"].includes(field)));
  const read = async()=>{
    // Reuse main's independent transaction.get backend lookup. It never queues
    // a write and cannot reuse Firebase v8's active/cached snapshot view.
    const envelope = await readInventoryMaterialAuthoritativeState();
    const state = envelope?.state;
    const expectedPath=authoritativeBackendMode==="sharded"?window.OMAXShardedCommit.INDEX_PATH:targetDoc?.path;
    if (!targetMatches() || envelope?.path !== expectedPath || !state || typeof state !== "object" || Array.isArray(state) || !state.pumpEff || typeof state.pumpEff !== "object"
      || !Number.isSafeInteger(envelope.revision) || envelope.revision !== state.syncMeta?.rev) throw Error("Independent authoritative pump read is incomplete or has an invalid revision.");
    return cloneStructured(state);
  };
  const suspend = error=>{
    const result = {...failure(error),indeterminate:true,verificationCompleted:false,stateWriteAttempted:writeStarted,stateWriteCompleted:acknowledged};
    window.__autosaveDisabled = true; window.__recoveryInspectMode = true;
    window.__lastPumpLogMutationEvidence = {...evidence,result};
    window.__lastIndeterminateSave = result;
    try { renderRecoveryDiagnosticsPanel(); } catch (diagnosticError){ console.warn("Pump verification diagnostics unavailable",diagnosticError); }
    return result;
  };
  try {
    await cloudSaveQueue;
    if (hasPendingLocalChanges) throw Error("Other changes are still pending. Wait for their save or reload before editing a pump log.");
    const source = await read(); evidence.source = source;
    const sourceKey = key(source), version = lastLocalMutationAt, revision = source.syncMeta.rev;
    // Ordinary saves intentionally compact syncProcessLog out of their cached
    // snapshot while Firestore merge writes may retain an older server log.
    // Exclude only that non-business log from loaded-cache agreement. The CAS
    // source validator and committed/readback verification still compare it.
    const loadedEvidence = state=>Object.fromEntries(Object.entries(state || {}).filter(([field])=>field !== "syncProcessLog"));
    const localMatches = ()=>targetMatches() && !hasPendingLocalChanges && lastLocalMutationAt === version
      && window.__loadedCloudRevisionForSaveGuard === revision && key(loadedEvidence(window.__lastLoadedCloudState)) === key(loadedEvidence(source))
      && key(business(getInventoryIdentityRepairLocalState())) === key(business(source));
    if (!localMatches() || !checkAuthoritativeIdentityIntegrity(source).valid) throw Error("The authoritative pump source or local revision changed. Reload and review before saving.");
    const intendedPump = window.preparePumpLogChange(source.pumpEff,action);
    const intended = {...cloneStructured(source),pumpEff:intendedPump};
    const frozenIntended = cloneStructured(intended); evidence.intended = frozenIntended;
    const retention = validatePumpBaselineRetention(source.pumpEff,intendedPump);
    if (!retention.valid) throw Error(retention.error);
    if (!checkAuthoritativeIdentityIntegrity(intended).valid) throw Error("Pump log identities require recovery review; no write was attempted.");
    const expected = key(intended), client = getCloudSyncClientId();
    const queued = cloudSaveQueue.then(()=>{
      if (!localMatches()) return cloudSaveNoWriteFailure("pump_source_changed","Local state changed before the pump transaction.");
      writeStarted = true;
      return writeAuthoritativeStateSnapshot(intended,{mergeFields:["pumpEff","syncMeta"]},{expectedRevision:revision,pumpLogMutation:cloneStructured(action),
        validateSourceState:remote=>key(remote) === sourceKey && localMatches(),
        validatePreparedState:pending=>key(pending) === expected && localMatches()});
    });
    cloudSaveQueue = queued.catch(()=>{});
    const written = await queued; evidence.writeResult = written;
    acknowledged = written?.saved === true && written.stateWriteCompleted === true;
    if (!acknowledged){
      if (written?.indeterminate || (written?.stateWriteAttempted && !written.definiteFailure)) return suspend(written?.error || "Pump write outcome is uncertain. Reload and verify before retrying.");
      writeStarted = false;
      return failure(written?.error || "The guarded pump log save was rejected.");
    }
    const committed = written.committedState, sync = committed?.syncMeta;
    const retainedSync = meta=>Object.fromEntries(Object.entries(meta || {}).filter(([field])=>!["rev","updatedAtISO","updatedBy"].includes(field)));
    if (!committed || !Number.isSafeInteger(sync?.rev) || sync.rev <= revision || sync.updatedBy !== client
      || typeof sync.updatedAtISO !== "string" || !Number.isFinite(Date.parse(sync.updatedAtISO))
      || key(retainedSync(sync)) !== key(retainedSync(source.syncMeta))
      || key(committed) !== key({...frozenIntended,syncMeta:sync})) return suspend("Pump writer acknowledgement differs from the intended protected state.");
    const verified = await read(); evidence.readback = verified;
    if (verified.syncMeta.rev !== sync.rev || key(verified) !== key(committed) || !checkAuthoritativeIdentityIntegrity(verified).valid)
      return suspend("Authoritative pump verification failed: pump log, revision or unrelated data differs. Do not retry before recovery review.");
    if (!localMatches() || !canWriteCloud("pump log commit")) return suspend("Local evidence changed during pump verification; confirmed server evidence was preserved for recovery review.");
    const adopted = adoptIdentityCheckedAuthoritativeState(verified);
    if (!adopted?.loaded || adopted.recovery) return suspend("Verified pump state could not pass authoritative adoption checks.");
    persistLocalStateBackup(verified);
    return {saved:true,verificationCompleted:true,stateWriteAttempted:true,stateWriteCompleted:true,revision:verified.syncMeta.rev};
  } catch (error){
    return writeStarted || acknowledged ? suspend(error) : failure(error);
  } finally {
    window.__pumpLogMutationPending = false;
  }
  } finally { firebaseOperation?.release(); }
}
window.savePumpLogChange = savePumpLogChange;
window.addEventListener?.("beforeunload",event=>{if(window.__pumpLogMutationPending){event.preventDefault();event.returnValue="";}});
/* End POLISHv2 verified measurement action. */

async function persistMaintenanceV2CollectionsNow(){
  if (typeof saveCloudNow !== "function") return { saved:false, error:"Authoritative cloud save helper is unavailable." };
  return await saveCloudNow();
}

async function persistAuthorizedMaintenanceV2RepairNow(token){
  if (typeof saveCloudNow !== "function") return { saved:false, error:"Authoritative cloud save helper is unavailable." };
  return await saveCloudNow({ maintenanceV2RepairToken:token });
}

if (typeof window !== "undefined") window.persistMaintenanceV2CollectionsNow = persistMaintenanceV2CollectionsNow;

if (typeof window !== "undefined"){
  window.addEventListener("visibilitychange", ()=>{
    if (isRecoveryMode()) return;
    if (document.visibilityState === "hidden" && hasPendingLocalChanges){
      saveCloudNow();
    }
  });
  window.addEventListener("pagehide", ()=>{ if (!isRecoveryMode() && hasPendingLocalChanges) saveCloudNow(); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderRecoveryDiagnosticsPanel);
  else setTimeout(renderRecoveryDiagnosticsPanel, 0);
}

async function runRecoveryInspect(){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("loading");
  try {
  window.__recoveryInspectMode = true;
  window.__autosaveDisabled = true;
  console.warn("Recovery inspect mode enabled: autosave disabled.");
  renderRecoveryDiagnosticsPanel();
  let cloudState = null;
  try {
    if (FB.ready && FB.docRef){
      cloudState = await readCurrentCloudStateReadOnly();
    }
  } catch (err){ console.warn("Recovery inspect cloud read failed", err); }
  const localBackup = readLocalStateBackup();
  const localRaw = (typeof window !== "undefined" && window.localStorage) ? window.localStorage.getItem(LOCAL_STATE_BACKUP_KEY) : null;
  console.info("Recovery inspect report", {
    cloudMetrics: collectCoreBusinessMetrics(cloudState || {}),
    localBackupMetrics: collectCoreBusinessMetrics(localBackup || {}),
    localBackupBytes: localRaw ? localRaw.length : 0
  });
  return { cloudState, localBackup };
  } finally { firebaseOperation?.release(); }
}
if (typeof window !== "undefined") window.recoveryInspect = runRecoveryInspect;
function checkAuthoritativeIdentityIntegrity(data){
  const check=window.OMAXGlobalIdentityRepair?.integrity(data)||{valid:false,blockers:["Global identity validator is unavailable."]};
  const blockers=check.blockers.slice();
  const cancellationCheck=window.OMAXMaintenanceCalendarCancellation?.integrity(data);
  if(cancellationCheck&&!cancellationCheck.valid)blockers.push(...cancellationCheck.blockers);
  if(!cancellationCheck&&[...(Array.isArray(data?.tasksInterval)?data.tasksInterval:[]),...(Array.isArray(data?.tasksAsReq)?data.tasksAsReq:[]),...(Array.isArray(data?.deletedItems)?data.deletedItems:[]).filter(entry=>entry?.type==="task").map(entry=>entry.payload)].some(task=>task?.calendarCancellations!==undefined))blockers.push("Calendar cancellation evidence requires its validator before adoption.");
  if(!stateHasMeaningfulData(data))blockers.push("Authoritative state is missing or empty.");
  if(window.__lastIndeterminateSave)blockers.push("An indeterminate save requires separate server verification; writes remain suspended.");
  if(window.__globalIdentityVerificationPending)blockers.push("A repair verification failure requires manual evidence review.");
  if(window.__lastImportVerificationError||window.__lastInventoryIdentityRepairError)blockers.push("A previous import/repair verification failure requires manual evidence review.");
  const params=new URLSearchParams(window.location?.search||"");
  if(["recovery","readonly","diagnostics"].some(name=>params.get(name)==="1")||isVercelPreviewRuntime())blockers.push("This URL explicitly requests read-only inspection.");
  if(window.__localBackupOnlyMode)blockers.push("Local-backup-only state has not been reconciled.");
  for(const entry of PROTECTED_FIELD_REGISTRY){
    if(entry.expectedShape==="nestedCount"||!Object.prototype.hasOwnProperty.call(data||{},entry.path))continue;
    const value=data[entry.path],array=Array.isArray(value),object=value!==null&&typeof value==="object"&&!array;
    if((entry.expectedShape==="array"&&!array)||(entry.expectedShape==="object"&&!object)||(entry.expectedShape==="arrayOrObject"&&!array&&!object))blockers.push(`Protected field ${entry.path} has invalid shape.`);
  }
  if(scanAuthoritativeCutFileContent(data).contaminated)blockers.push("Protected cutting-file content firewall rejected authoritative state.");
  // Storage-backed data is still validated for schema, identities, retained
  // records, and dangerous reductions. Its size is not a Firestore document
  // size issue because this is a verified read-only Storage reconstruction.
  if(authoritativeBackendMode !== "sharded" && estimatePayloadBytes(data)>=FIRESTORE_BLOCK_BYTES)
    blockers.push("Protected authoritative payload exceeds the save limit.");
  if(check.valid&&!blockers.length){
    // Assess the authoritative document itself, without treating local caches
    // as restore sources. This runs the existing registry/coverage/compaction
    // checks while the ordinary runtime write gates remain closed.
    const safety=validateProtectedSavePreflight({baselineState:data,pendingState:data,latestRemoteState:data,localBackupState:null,windowState:data,coverageReport:getSaveSchemaCoverageReport({pendingSnapshot:data}),reason:"authoritative identity adoption",allowFirstRun:false,skipRuntimeGates:true});
    if(safety.blocked)blockers.push(...safety.reasons.map(reason=>reason.message));
  }
  return {valid:check.valid&&blockers.length===0,blockers,plan:check.plan};
}

function adoptIdentityCheckedAuthoritativeState(data){
  const integrity=checkAuthoritativeIdentityIntegrity(data);
  if(integrity.valid&&typeof readLocalStateBackup==="function"){
    const localBackup=readLocalStateBackup(),cloudRev=Number(data.syncMeta?.rev||0),backupRev=Number(localBackup?.syncMeta?.rev||0);
    if(stateHasMeaningfulData(localBackup)&&backupRev>cloudRev)showLocalBackupConflictWarning({cloudRev,backupRev,backupOnly:false});
  }
  window.__globalIdentityIssues=integrity.blockers;
  window.__inventoryIdentityIssues=inspectInventoryIdentities(data.inventory??[],data.inventoryFolders??[]);
  // Disable all writes before either evidence adoption or a clean adoption.
  window.__recoveryInspectMode=true;window.__autosaveDisabled=true;
  window.__lastLoadedCloudState=cloneStructured(data);
  window.__loadedCloudRevisionForSaveGuard=Number(data.syncMeta?.rev||0);
  lastAppliedCloudRevision=window.__loadedCloudRevisionForSaveGuard;
  adoptState(cloneStructured(data),{preserveAuthoritative:true});
  setCloudLoadGate({loadComplete:true,adoptComplete:true});
  if(!integrity.valid){
    window.__recoveryReason=integrity.blockers.join(" ");
    blockCloudSave("Global identity/protected evidence requires review; authoritative data remains read-only.",integrity.blockers);
    renderRecoveryDiagnosticsPanel();return {loaded:true,recovery:true,reason:"global_identity_review"};
  }
  // Existing protected-data reduction checks validate the actual adopted
  // bindings against the server, including nested history, before unlocking.
  const adopted=getInventoryIdentityRepairLocalState();
  if(stableStringify(adopted)!==stableStringify(data)||detectDangerousProtectedFieldReduction(data,adopted).blocked){
    window.__recoveryReason="Authoritative adoption did not preserve the exact protected state.";
    window.__globalIdentityIssues.push(window.__recoveryReason);
    renderRecoveryDiagnosticsPanel();return {loaded:true,recovery:true,reason:"protected_adoption_review"};
  }
  window.__inventoryIdentityRecoveryDisplay=false;
  window.__missingAuthoritativeState=null;
  window.__recoveryInspectMode=false;window.__autosaveDisabled=false;window.__recoveryReason="";
  window.__lastCloudSaveBlock=null;
  document.getElementById("recoveryModeBanner")?.remove();
  document.getElementById("recoveryDiagnosticsPanel")?.remove();
  try{if(typeof resetHistoryToCurrent==="function")resetHistoryToCurrent({authoritativeState:data});}
  catch(error){window.__recoveryInspectMode=true;window.__autosaveDisabled=true;window.__inventoryIdentityRecoveryDisplay=true;window.__recoveryReason="Adoption history initialization failed: "+String(error?.message||error);renderRecoveryDiagnosticsPanel();return {loaded:true,recovery:true,reason:"adoption_initialization_failed"};}
  window.__opportunityStateReady=true;
  if(typeof refreshDerivedDailyHours==="function")refreshDerivedDailyHours();
  if(typeof window.CustomEvent==="function")window.dispatchEvent(new window.CustomEvent("opportunity:data-ready",{detail:{timestamp:Date.now(),preserveAuthoritative:true}}));
  return {loaded:true,recovery:false};
}

async function loadFromCloud(){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("loading");
  try {
  if (!FB.ready || !FB.docRef) return;
  setCloudLoadGate({ loadComplete:false, adoptComplete:false });
  try {
    // Active authority index wins; a missing/unverifiable index read must
    // never be treated as permission to use a stale legacy document.
    // In an authenticated production workspace, an inaccessible/missing
    // authority selector must never silently fall back to a stale legacy
    // document. The disposable OMAXDevSafe backend remains unchanged.
    let routed = null;
    if (!window.OMAXDevSafe?.active){
      if (FB.app?.options?.projectId !== "wj-tracker-v2"
        || typeof window.OMAXAuthorityRouter?.fromBrowser !== "function")
        throw Error("OMAX authoritative source router unavailable. Cloud writes remain disabled.");
      routed = await window.OMAXAuthorityRouter.fromBrowser();
      if (!routed?.verified || !["legacy","sharded"].includes(routed.mode))
        throw Error("OMAX authoritative source verification failed.");
    }
    const snap = routed ? null : await FB.docRef.get({ source:"server" });
    const data = routed ? routed.state : (snap?.exists ? snap.data() : null);
    authoritativeBackendMode = routed?.mode || "legacy";
    window.__omaxActiveStateBackend = authoritativeBackendMode;
    if (!data || !stateHasMeaningfulData(data)){
      enterMissingStateRecovery(data);
      return { loaded:false, recovery:true, reason:"authoritative_state_missing_or_empty" };
    }
    const adopted = adoptIdentityCheckedAuthoritativeState(data);
    if (routed?.mode === "sharded" && !MCAP_SHARDED_WRITES_ACTIVE){
      // Storage reads work; writes, specialized mutation handlers and realtime
      // adoption must stay read-only until all old client save paths are routed.
      window.__autosaveDisabled = true;
      window.__recoveryInspectMode = true;
      window.__recoveryReason = "Storage-backed authority loaded read-only. Full save/cutover implementation is not active.";
      renderRecoveryDiagnosticsPanel();
      return {loaded:true,recovery:true,reason:"storage_authority_readonly",
        revision:routed.revision,backend:"sharded"};
    }
    return adopted;
  } catch (error){
    console.error("Cloud load failed:", error);
    authoritativeBackendMode = "unknown";
    window.__omaxActiveStateBackend = null;
    setCloudLoadGate({ loadComplete:true, adoptComplete:false });
    window.__recoveryInspectMode = true;
    window.__autosaveDisabled = true;
    renderRecoveryDiagnosticsPanel();
    return { loaded:false, error:String(error?.message || error) };
  }
  } finally { firebaseOperation?.release(); }
}
async function migrateLegacyWorkspaceDoc(){
  // Read-only legacy evidence. Normal loading does not restore or provision.
  if (!FB.workspaceDoc) return null;
  const snap = await FB.workspaceDoc.get({ source:"server" });
  return snap.exists ? snap.data() : null;
}

async function updateWorkspaceMetadata(meta){
  if (isRecoveryMode()){
    console.warn("Recovery Mode: workspace metadata write skipped.");
    return;
  }
  if (!FB.workspaceDoc || workspaceMetadataWritesBlocked) return;
  try {
    await FB.workspaceDoc.set(meta, { merge:true });
  } catch (err) {
    const code = err?.code || err?.error?.code;
    const permissionDenied = code === "permission-denied"
      || (typeof err?.message === "string" && err.message.toLowerCase().includes("permission"));
    if (permissionDenied){
      workspaceMetadataWritesBlocked = true;
      if (window.DEBUG_MODE){
        console.info("Workspace metadata update skipped after permission denial.");
      }
      return;
    }
    console.warn("Failed to update workspace metadata", err);
  }
}

/* ===================== DEBUG PANEL HELPERS ===================== */
function setupDebugPanel(){
  if (!window.DEBUG_MODE) return;
  const panel = document.getElementById("debugPanel");
  if (!panel) return;
  panel.style.display = "block";
  const dbgWs = document.getElementById("dbgWs");
  if (dbgWs) dbgWs.textContent = `${window.WORKSPACE_ID || ""}/app/state`;
  const btnCloud = document.getElementById("dbgRefreshCloud");
  const btnSnap  = document.getElementById("dbgRefreshSnapshot");
  if (btnCloud) btnCloud.onclick = ()=>refreshDebugCloud();
  if (btnSnap)  btnSnap.onclick  = ()=>{
    try{
      const s = snapshotState();
      const el = document.getElementById("dbgSnap");
      if (el) el.value = JSON.stringify(s, null, 2);
    }catch(err){
      const el = document.getElementById("dbgSnap");
      if (el) el.value = "snapshotState() failed: " + (err && err.message || err);
    }
  };
  // Prefill both columns on load so the panel is immediately useful.
  if (btnSnap) {
    try {
      btnSnap.click();
    } catch (e) {
      if (typeof btnSnap.onclick === "function") btnSnap.onclick();
    }
  }
  if (btnCloud) {
    refreshDebugCloud();
  }
}
async function refreshDebugCloud(){
  const firebaseOperation = window.OMAXFirebaseOperations?.begin("loading");
  try {
  const out = document.getElementById("dbgCloud");
  if (!out) return;
  try{
    const r = await window.workspaceRef?.get?.();
    if (!r?.exists){
      out.value = "(no document at workspaces/" + (window.WORKSPACE_ID || "?") + "/app/state)";
      return;
    }
    const d = typeof r.data === "function" ? r.data() : r.data;
    out.value = JSON.stringify(d, null, 2);
  }catch(err){
    out.value = "Failed to read cloud doc: " + (err && err.message || err);
  }
  } finally { firebaseOperation?.release(); }
}

function seedInventoryFromTasks(){
  return [
    ...defaultIntervalTasks.map(t => normalizeInventoryItem({ id:`inv_${t.id}`, name:t.name, qtyNew:0, qtyOld:0, unit:"pcs", note:"", pn:t.pn||"", link:t.storeLink||"", price:t.price!=null?Number(t.price):null })),
    ...defaultAsReqTasks.map(t => normalizeInventoryItem({ id:`inv_${t.id}`, name:t.name, qtyNew:0, qtyOld:0, unit:"pcs", note:"", pn:t.pn||"", link:t.storeLink||"", price:t.price!=null?Number(t.price):null })),
  ].filter(Boolean);
}

function buildOrderRequestCode(dateISO){
  const base = parseDateLocal(dateISO) || new Date();
  const y = base.getFullYear();
  const m = String(base.getMonth()+1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  const hh = String(base.getHours()).padStart(2, "0");
  const mm = String(base.getMinutes()).padStart(2, "0");
  return `ORD-${y}${m}${d}-${hh}${mm}`;
}

function normalizeOrderItem(raw){
  if (!raw) return null;
  const qtyNum = Number(raw.qty);
  const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1;
  const priceNum = raw.price == null ? null : Number(raw.price);
  return {
    id: raw.id || genId("order_item"),
    inventoryId: raw.inventoryId || null,
    name: raw.name || "",
    pn: raw.pn || "",
    link: raw.link || "",
    price: Number.isFinite(priceNum) ? priceNum : null,
    qty,
    status: raw.status === "approved" || raw.status === "denied" ? raw.status : "pending"
  };
}

function cloneOrderRequestItem(raw){
  const base = normalizeOrderItem(raw);
  if (!base) return null;
  base.id = genId("order_item");
  base.status = "pending";
  return base;
}

function normalizeOrderRequest(raw){
  if (!raw) return null;
  const createdISO = raw.createdAt || new Date().toISOString();
  const status = (raw.status === "approved" || raw.status === "denied" || raw.status === "partial" || raw.status === "draft")
    ? raw.status
    : "draft";
  const items = Array.isArray(raw.items) ? raw.items.map(normalizeOrderItem).filter(Boolean) : [];
  return {
    id: raw.id || genId("order"),
    code: raw.code || buildOrderRequestCode(createdISO),
    createdAt: createdISO,
    status,
    resolvedAt: raw.resolvedAt || null,
    note: raw.note || "",
    items
  };
}

function normalizeOrderRequests(list){
  const normalized = Array.isArray(list) ? list.map(normalizeOrderRequest).filter(Boolean) : [];
  normalized.sort((a,b)=>{
    const aTime = new Date(a.createdAt || 0).getTime();
    const bTime = new Date(b.createdAt || 0).getTime();
    return aTime - bTime;
  });
  return normalized;
}

function createOrderRequest(items){
  const createdAt = new Date().toISOString();
  const template = {
    id: genId("order"),
    code: buildOrderRequestCode(createdAt),
    createdAt,
    status: "draft",
    resolvedAt: null,
    note: "",
    items: []
  };
  if (Array.isArray(items) && items.length){
    template.items = items.map(cloneOrderRequestItem).filter(Boolean);
  }
  return template;
}

function buildCleanState(){
const pumpDefaults = { baselineRPM:null, baselineDateISO:null, entries:[], notes:[] };
  return {
    schema: APP_SCHEMA,
    totalHistory: [],
    tasksInterval: defaultIntervalTasks.slice(),
    tasksAsReq: defaultAsReqTasks.slice(),
    inventory: seedInventoryFromTasks(),
    cuttingJobs: [],
    completedCuttingJobs: [],
    orderRequests: [createOrderRequest()],
    receiptTrackerWeeks: [],
    orderRequestTab: "active",
    dailyCutHours: [],
    opportunityRollups: [],
    garnetCleanings: [],
    pumpEff: { ...pumpDefaults },
    deletedItems: [],
    jobFolders: defaultJobFolders(),
    dashboardLayout: {},
    costLayout: {},
    jobLayout: {}
  };
}

async function clearAllAppData(){
  if (!window.OMAXDevSafe?.active) return blockCloudSave("Whole-workspace reset is disabled. Export evidence and use a reviewed recovery workflow.");
  if (isRecoveryMode()) return blockCloudSave("clear/reset is disabled in Recovery Mode.");
  try {
    const label = (()=>{
      try {
        return `Workspace snapshot (${new Date().toLocaleString()})`;
      } catch (_){
        return "Workspace snapshot";
      }
    })();
    recordDeletedItem("workspace", snapshotWorkspaceForTrash(), { reason: "clear-all", label });
  } catch (err) {
    console.warn("Failed to snapshot workspace before clearing", err);
  }
  const defaults = buildCleanState();
  defaults.deletedItems = deletedItems.map(entry => ({
    id: entry.id,
    type: entry.type,
    payload: cloneStructured(entry.payload),
    meta: entry.meta && typeof entry.meta === "object" ? { ...entry.meta } : {},
    label: entry.label,
    deletedAt: entry.deletedAt
  }));

  if (Array.isArray(window.settingsFolders)) window.settingsFolders.length = 0;
  else window.settingsFolders = [];
  if (window.settingsOpenFolders instanceof Set) window.settingsOpenFolders.clear();
  else window.settingsOpenFolders = new Set();
  window.maintenanceSearchTerm = "";
  window.pendingMaintenanceAddFromInventory = null;
  window.jobFolders = defaultJobFolders();

  adoptState(defaults);
  resetHistoryToCurrent();

  try {
    if (typeof window.localStorage !== "undefined" && window.localStorage){
      const storage = window.localStorage;
      [
        "dashboard_layout_windows_v1",
        "cost_layout_windows_v1",
        "job_layout_windows_v1",
        "omax_tasks_interval_v6",
        "omax_tasks_asreq_v6"
      ].forEach(key => {
        try { storage.removeItem(key); } catch(_){ }
      });
    }
  } catch (err) {
    console.warn("Unable to clear layout storage", err);
  }

  try { if (window.dashboardLayoutState) delete window.dashboardLayoutState; } catch(_){ }
  try { if (window.costLayoutState) delete window.costLayoutState; } catch(_){ }
  try { if (window.jobLayoutState) delete window.jobLayoutState; } catch(_){ }
  try {
    window.cloudDashboardLayout = {};
    window.cloudDashboardLayoutLoaded = true;
  } catch(_){ }
  try {
    window.cloudCostLayout = {};
    window.cloudCostLayoutLoaded = true;
  } catch(_){ }
  try {
    window.cloudJobLayout = {};
    window.cloudJobLayoutLoaded = true;
  } catch(_){ }
  try { if (Array.isArray(window.pendingNewJobFiles)) window.pendingNewJobFiles.length = 0; } catch(_){ }
  if (typeof window.inventorySearchTerm === "string") window.inventorySearchTerm = "";
  inventorySearchTerm = "";
  if (typeof window.jobHistorySearchTerm === "string") window.jobHistorySearchTerm = "";
  jobHistorySearchTerm = "";
  if (window.orderPartialSelection instanceof Set) window.orderPartialSelection.clear();

  try { captureHistorySnapshot(); } catch(_){ }

  try {
    if (FB.ready && FB.docRef) {
      if (!canWriteCloud("clearAllAppData")) return defaults;
      const clearWrite = await writeAuthoritativeStateSnapshot(snapshotState(), null);
      if (!clearWrite.saved) console.error("Cleared authoritative state write blocked by cutting-file content firewall.", clearWrite);
    } else {
      saveCloudDebounced();
    }
  } catch (err) {
    console.error("Failed to sync cleared state", err);
  }

  if (typeof route === "function") route();
  return defaults;
}

if (typeof window !== "undefined") window.clearAllAppData = clearAllAppData;

function ensureActiveOrderRequest(){
  if (!Array.isArray(orderRequests)) orderRequests = [];
  let draft = orderRequests.find(req => req && req.status === "draft");
  if (!draft){
    draft = createOrderRequest();
    orderRequests.push(draft);
  }
  window.orderRequests = orderRequests;
  return draft;
}

function isEditableTarget(el){
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (!tag) return false;
  const upper = tag.toUpperCase();
  return upper === "INPUT" || upper === "TEXTAREA" || upper === "SELECT";
}

window.addEventListener("keydown", (e)=>{
  if (e.defaultPrevented) return;
  if (!(e.ctrlKey || e.metaKey)) return;
  const key = (e.key || "").toLowerCase();
  if (key !== "z" && key !== "y") return;
  if (isEditableTarget(e.target)) return;

  if (["#/inventory","#inventory"].includes(String(location.hash || "").split("?")[0]) && window.inventorySection==="material"){
    e.preventDefault();
    if (key==="z" && !e.shiftKey && !e.altKey) void window.__runInventoryMaterialAction?.({kind:"undo"});
    return;
  }

  if (key === "z" && !e.shiftKey){
    e.preventDefault();
    undoLastChange();
    return;
  }
  if (key === "y" || (key === "z" && e.shiftKey)){
    e.preventDefault();
    redoLastUndo();
  }
});

window.undoLastChange = undoLastChange;
window.redoLastUndo = redoLastUndo;
