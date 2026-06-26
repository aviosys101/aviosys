// ─────────────────────────────────────────────────────────────────────────
// atspower.js
//
// Drives the devicelist "🔄 Refresh / ⏸ Pause" toggle for ALL devices, each
// updated through whichever channel actually applies to it:
//
//   • mac "00-76-A..." / "00-76-5..." (OPWRT ATS+PDU / single PDU) —
//       GET http://<ip>:<port>/cgi-bin/luci/admin/powercontrol/call/5
//     This endpoint streams "data: ...." lines (SSE-style) roughly every 5
//     seconds for up to ~1 minute before the device closes the connection.
//     We keep that connection open while Refresh is active and reopen it
//     whenever the device closes it.
//   • any other device, LAN mode  — regular httprequest(mac,"getpower"),
//     re-issued every ~5s while Refresh is active (same call used elsewhere
//     in the app).
//   • any other device, internet mode — publishmqtt(mac,"getinfo"),
//     re-published every ~5s while Refresh is active.
//
// "Pause" tears down the open OPWRT connections immediately and stops the
// periodic getpower/getinfo calls for everything else.
//
// Depends on globals already declared in searcher.js/devicelist.js (loaded
// earlier): fetch, fetchCookie, jar, cookieFetch, devicelist, consolelog,
// swingCheck, httprequest, publishmqtt.
// ─────────────────────────────────────────────────────────────────────────

// ---- device-family helpers ------------------------------------------------
function isAtsPduDevice(mac){
  return typeof mac === "string" && mac.substring(0,7).toUpperCase() === "00-76-A";
}
function isSinglePduDevice(mac){
  return typeof mac === "string" && mac.substring(0,7).toUpperCase() === "00-76-5";
}
function isOpwrtPowerDevice(mac){
  return isAtsPduDevice(mac) || isSinglePduDevice(mac);
}

// ---- parsing ----------------------------------------------------------------
// Splits the "data: ..." payload and routes it to the right shape parser.
// Returns null if the mac isn't one of the two known families or the
// payload doesn't look like a status line.
function parsePowerControlResponse(mac, rawText){
  if (typeof rawText !== "string") { return null; }
  const body = rawText.replace(/^\s*data:\s*/i, "").trim();
  if (!body) { return null; }
  try {
    if (isAtsPduDevice(mac))    { return parseAtsPduPayload(mac, body.split(",")); }
    if (isSinglePduDevice(mac)) { return parseSinglePduPayload(mac, body.split(",")); }
  } catch (err) {
    consolelog("parsePowerControlResponse error", mac, err.message);
  }
  return null;
}

// 2-inlet ATS + N-outlet PDU (mac prefix "00-76-A...", N is 4 or 8 outlets).
// groups[0]: leading flag + ch1..chN on/off
// groups[1]: current1..N, temperature, inletV1, inletV2, powerDegree1..N,
//            phaseDiffDegree, DI status  (the N=8 hardware interleaves two
//            banks of 4 — see comment below)
// groups[2]: leading flag + cycle1..8 delay time
// groups[3]: leading flag + cycle1..8 left time (ignored)
// groups[4]: mqtt connect status
// groups[5]: earthquake connect status
// groups[6]: ignore
function parseAtsPduPayload(mac, groups){
  if (groups.length < 6) { return null; }

  const g0 = groups[0].split(";").map(Number);
  const chStatus = g0.slice(1);            // ch1..chN on/off
  const n = chStatus.length;               // 4 or 8 on real hardware

  const g1 = groups[1].split(";").map(Number);
  const g2 = groups[2].split(";").map(Number);   // [flag, cycleDelay1..8]
  const g3 = groups[3].split(";").map(Number);   // [flag, cycleLeft1..8]

  let currents, powerDegree, temperature, voltage1, voltage2, phaseDiffDegree, diStatus;

  if (n === 8){
    // hardware reports outlets in two banks of 4:
    // cur1-4, temp, v1, v2, deg1-4, cur5-8, deg5-8, phaseDiff, DI
    currents        = g1.slice(0,4).concat(g1.slice(11,15));
    temperature     = g1[4];
    voltage1        = g1[5];
    voltage2        = g1[6];
    powerDegree     = g1.slice(7,11).concat(g1.slice(15,19));
    phaseDiffDegree = g1[19];
    diStatus        = g1[20];
  } else {
    // single bank, sized to the actual outlet count (verified against the
    // 4-outlet "00-76-A5" hardware; untested for other outlet counts)
    currents        = g1.slice(0, n);
    temperature     = g1[n];
    voltage1        = g1[n+1];
    voltage2        = g1[n+2];
    powerDegree     = g1.slice(n+3, n+3+n);
    phaseDiffDegree = g1[n+3+n];
    diStatus        = g1[n+3+n+1];
  }

  return {
    type: "ats_pdu",
    mac,
    channelCount: n,
    channels: chStatus,
    currents,
    temperature,
    inletVoltage1: voltage1,
    inletVoltage2: voltage2,
    powerDegree,
    phaseDiffDegree,
    diStatus,
    cycleDelay: g2.slice(1),
    cycleLeft:  g3.slice(1),
    mqttConnected:       Number(groups[4]) === 1,
    earthquakeConnected: Number(groups[5]) === 1,
    raw: groups.join(","),
    timestamp: Date.now()
  };
}

// Single power outlet PDU (mac prefix "00-76-5...", e.g. "00-76-56").
// groups: [temperature, on/off, voltage, current, cycleDelay(0+8), cycleLeft(0+8), mqtt, earthquake, ignore]
function parseSinglePduPayload(mac, groups){
  if (groups.length < 9) { return null; }

  const g4 = groups[4].split(";").map(Number);  // [flag, cycleDelay1..8]
  const g5 = groups[5].split(";").map(Number);  // [flag, cycleLeft1..8]
  const isOn = Number(groups[1]) === 1;

  return {
    type: "single_pdu",
    mac,
    channelCount: 1,
    channels: [isOn ? 1 : 0],
    temperature: Number(groups[0]),
    voltage:     Number(groups[2]),
    current:     Number(groups[3]),
    cycleDelay: g4.slice(1),
    cycleLeft:  g5.slice(1),
    mqttConnected:       Number(groups[6]) === 1,
    earthquakeConnected: Number(groups[7]) === 1,
    raw: groups.join(","),
    timestamp: Date.now()
  };
}

// ---- UI update ----------------------------------------------------------
// Reuses the existing per-channel ON/OFF buttons drawn by drawState() —
// they already exist for every device as #operate<mac>S<n> — plus a small
// telemetry line (#atsinfo<mac>) added next to the dashboard in devicelist.js.
function updateAtsCardUI(mac, parsed){
  if (!parsed) { return; }
  const dev = devicelist.find(d => d.mac === mac);
  if (!dev) { return; }

  parsed.channels.forEach((stOn, idx) => {
    dev.btnv[idx] = String(stOn);
    const btnEl = document.getElementById(`operate${mac}S${idx+1}`);
    if (btnEl) { btnEl.className = (String(stOn) === "1") ? "isON" : "isOFF"; }
  });

  const infoEl = document.getElementById(`atsinfo${mac}`);
  if (infoEl){
    if (parsed.type === "ats_pdu"){
      infoEl.innerHTML = `🌡${parsed.temperature}°C &nbsp; ⚡${parsed.inletVoltage1}V/${parsed.inletVoltage2}V`;
    } else {
      infoEl.innerHTML = `🌡${parsed.temperature}°C &nbsp; ⚡${parsed.voltage}V &nbsp; ${parsed.current}A`;
    }
  }

  const stateEl = document.getElementById(`operate${mac}state`);
  if (stateEl) { swingCheck(`operate${mac}state`); }
}

// ---- OPWRT session login (cookie-based, same flow as FetchLuciPage) -------
async function ensureOpwrtLogin(mac){
  const dev = devicelist.find(d => d.mac === mac);
  if (!dev) { return false; }
  try {
    if (typeof cookieFetch !== "function") { cookieFetch = fetchCookie(fetch, jar); }
    const res = await cookieFetch(`http://${dev.ipv4}/cgi-bin/luci/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `luci_username=${encodeURIComponent(dev.username)}&luci_password=${encodeURIComponent(dev.password)}`
    });
    return !!res.ok;
  } catch (err) {
    consolelog("ensureOpwrtLogin failed", mac, err.message);
    return false;
  }
}

// ---- Refresh / Pause streaming controller --------------------------------
let atsRefreshActive = false;
const atsStreamControllers = {};   // mac -> AbortController for the open connection
const atsFailCount = {};           // mac -> consecutive failure count
const ATS_MAX_CONSEC_FAILS = 5;    // stop refreshing a device after this many failures in a row

function atsSleep(ms){ return new Promise(resolve => setTimeout(resolve, ms)); }

function atsRefreshFailed(mac, reason){
  atsFailCount[mac] = (atsFailCount[mac] || 0) + 1;
  consolelog(`ATS stream: ${mac} failure ${atsFailCount[mac]}/${ATS_MAX_CONSEC_FAILS} (${reason})`);
}

// Keeps one streaming connection open per device for as long as Refresh is
// active. The device naturally closes the connection after ~1 minute —
// when that happens (and we're still in Refresh mode) we open it again.
// If a device fails ATS_MAX_CONSEC_FAILS times in a row (unreachable, bad
// credentials, malformed ip/port, etc.) refreshing for that device stops
// — other devices keep going. Refresh again to give it another chance.
async function streamAtsPduDevice(mac){
  atsFailCount[mac] = atsFailCount[mac] || 0;

  while (atsRefreshActive){
    const dev = devicelist.find(d => d.mac === mac);
    if (!dev) { break; }

    const controller = new AbortController();
    atsStreamControllers[mac] = controller;
    const startedAt = Date.now();
    let gotData = false;

    try {
      if (!dev.ipv4 || !dev.lanPort){
        // would otherwise blow up inside fetch() with a cryptic
        // "Failed to construct 'URL': Invalid URL" — fail clearly instead
        throw new Error("device has no ip/port yet");
      }
      const url = `http://${dev.ipv4}:${dev.lanPort}/cgi-bin/luci/admin/powercontrol/call/5`;

      if (typeof cookieFetch !== "function") { cookieFetch = fetchCookie(fetch, jar); }
      const res = await cookieFetch(url, { signal: controller.signal });

      if (res.ok && res.body){
        const decoder = new TextDecoder();
        let buffer = "";
        for await (const chunk of res.body){
          if (!atsRefreshActive) { break; }
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop();
          for (const line of lines){
            const trimmed = line.trim();
            if (trimmed.toLowerCase().startsWith("data:")){
              const parsed = parsePowerControlResponse(mac, trimmed);
              if (parsed){ updateAtsCardUI(mac, parsed); gotData = true; }
            }
          }
        }
        if (buffer.trim().toLowerCase().startsWith("data:")){
          const parsed = parsePowerControlResponse(mac, buffer.trim());
          if (parsed){ updateAtsCardUI(mac, parsed); gotData = true; }
        }
      }

      if (gotData){
        atsFailCount[mac] = 0;   // device answered — clear the failure streak
      } else {
        // likely an expired/missing OPWRT session, or device unreachable —
        // try logging in again before the next attempt, and count it as a failure
        await ensureOpwrtLogin(mac);
        atsRefreshFailed(mac, "no data received");
      }
    } catch (err) {
      if (err.name === "AbortError") { break; }   // Pause was clicked — stop entirely
      consolelog("ATS stream error", mac, err.message);
      atsRefreshFailed(mac, err.message);
    }

    if (atsFailCount[mac] >= ATS_MAX_CONSEC_FAILS){
      consolelog(`ATS stream: ${mac} unreachable ${ATS_MAX_CONSEC_FAILS}x in a row — stopping refresh for this device`);
      const infoEl = document.getElementById(`atsinfo${mac}`);
      if (infoEl) { infoEl.innerHTML = "⚠️ unreachable — refresh stopped"; }
      break;
    }

    if (!atsRefreshActive) { break; }
    // Don't hammer the device if it closed the connection almost immediately
    // (e.g. it isn't actually holding it open for a full minute).
    const elapsed = Date.now() - startedAt;
    if (elapsed < 5000) { await atsSleep(5000 - elapsed); }
  }
  delete atsStreamControllers[mac];
}

// ---- regular getpower (LAN) / getinfo (internet/mqtt) refresh for every
// other device — i.e. anything that isn't the OPWRT ATS/PDU family above.
let atsOtherInterval = null;

function refreshOtherDevices(){
  if (!atsRefreshActive) { return; }
  devicelist
    .filter(d => !isOpwrtPowerDevice(d.mac) && d.inuse == 1)
    .forEach(async (dev) => {
      if (isErrLimitReached(dev.mac)) { return; }  // device hit failure limit — skip polling
      try {
        if (dev.cmode == "LAN"){ await ipFallbackRequest(dev.mac, "getpower"); }
        else { publishmqtt(dev.mac, "getinfo"); }
      } catch(e) {
        console.error('refreshOtherDevices error', dev.mac, e.message);
      }
    });
}

function toggleAtsRefresh(){
  const btn = document.getElementById("atsRefreshToggle");
  if (!atsRefreshActive){
    atsRefreshActive = true;
    if (btn){ btn.textContent = "⏸ Pause"; btn.classList.add("active"); }

    devicelist.filter(d => isOpwrtPowerDevice(d.mac)).forEach(d => {
      atsFailCount[d.mac] = 0;   // give every device a fresh start when (re)starting Refresh
      if (!atsStreamControllers[d.mac]) { streamAtsPduDevice(d.mac); }
    });

    devicelist.filter(d => !isOpwrtPowerDevice(d.mac)).forEach(d => resetErrCount(d.mac));
    refreshOtherDevices();                      // immediate first pass
    atsOtherInterval = setInterval(refreshOtherDevices, 5000);
  } else {
    atsRefreshActive = false;
    if (btn){ btn.textContent = "🔄 Refresh"; btn.classList.remove("active"); }
    Object.values(atsStreamControllers).forEach(c => c.abort());

    if (atsOtherInterval){ clearInterval(atsOtherInterval); atsOtherInterval = null; }
  }
}
