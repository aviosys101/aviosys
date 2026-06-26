 
    

// const fetch = require('node-fetch');
const { randomInt } = require('crypto')
const crypto = require('crypto');
const { json } = require('stream/consumers')
const { connect } = require('http2')
const clientID = "ipp"+ Math.floor(Math.random() * (100000 - 9999)) + 10000;
const mqtt = require('mqtt');
const fs = require('fs');
var mqttclient
var isconnect = false;
var findid = "";

// ── Listen for iOS device push from main process ────────────────
// ipcRenderer is already declared by searcher.js (loaded first) — do not redeclare
// ── Share overlay: show this PC's sync URL ──────────────────────
async function showShareOverlay() {
  const info = await ipcRenderer.invoke('get-sync-info');
  const url    = info.url;
  const qrData = info.qrData || url;   // ippowersync://IP:PORT?key=HEX

  const prev = document.getElementById('syncOverlay');
  if (prev) { prev.remove(); return; }

  const ov = document.createElement('div');
  ov.id = 'syncOverlay';
  ov.style.cssText = [
    'position:fixed','top:50%','left:50%','transform:translate(-50%,-50%)',
    'background:#1a1a2e','border:1px solid rgba(100,180,200,.4)',
    'border-radius:10px','padding:20px 24px','z-index:9998',
    'min-width:280px','box-shadow:0 8px 32px rgba(0,0,0,.7)',
    'font-size:13px','color:#ddd','text-align:center'
  ].join(';');

  ov.innerHTML = `
    <div style="font-size:15px;font-weight:600;margin-bottom:6px">📲 Sync with iPhone</div>
    <div style="font-size:10px;opacity:.55;margin-bottom:10px">
      Scan once — URL + encryption key transferred together
    </div>
    <div id="syncQR" style="
      width:200px;height:200px;margin:0 auto 10px;
      background:#fff;border-radius:6px;
      display:flex;align-items:center;justify-content:center">
      <span style="font-size:11px;color:#aaa">Generating QR…</span>
    </div>
    <div style="font-family:monospace;font-size:10px;color:#7de;
      background:#111;border-radius:4px;padding:6px 10px;margin-bottom:12px;
      word-break:break-all">${url}</div>
    <button id="syncCopyBtn" style="
      padding:5px 16px;border-radius:4px;
      border:1px solid rgba(100,200,130,.5);
      background:rgba(100,200,130,.15);color:#ccc;
      cursor:pointer;font-size:12px;margin-right:8px">Copy URL</button>
    <button onclick="document.getElementById('syncOverlay').remove()" style="
      padding:5px 12px;border-radius:4px;
      border:1px solid rgba(150,150,150,.3);
      background:rgba(255,255,255,.05);color:#aaa;
      cursor:pointer;font-size:12px">Close</button>
    <div style="margin-top:10px;font-size:10px;opacity:.5;line-height:1.7">
      IPPower+ → Sync with PC → tap 📷 Scan QR<br>
      Transfers encrypted — 🔒 AES-256
    </div>`;

  document.body.appendChild(ov);

  document.getElementById('syncCopyBtn').addEventListener('click', () => {
    navigator.clipboard.writeText(url).then(() => {
      const btn = document.getElementById('syncCopyBtn');
      if (btn) {
        btn.textContent = '✅ Copied!';
        setTimeout(() => { const b = document.getElementById('syncCopyBtn'); if(b) b.textContent = 'Copy URL'; }, 2000);
      }
    });
  });

  // QR encodes the custom scheme: ippowersync://IP:PORT?key=HEX
  // iOS app parses it to get both the server address and the encryption key.
  try {
    const QRCode = require('qrcode');
    const canvas = document.createElement('canvas');
    await QRCode.toCanvas(canvas, qrData, {
      width: 200, margin: 2,
      color: { dark: '#000000', light: '#ffffff' }
    });
    const qrDiv = document.getElementById('syncQR');
    if (qrDiv) { qrDiv.innerHTML = ''; qrDiv.appendChild(canvas); }
  } catch(e) {
    consolelog('[QR] error:', e.message);
    const qrDiv = document.getElementById('syncQR');
    if (qrDiv) qrDiv.innerHTML =
      '<div style="font-size:10px;color:#c88;padding:14px;line-height:1.6">' +
      'QR error.<br>Run: <code style="background:#222;padding:2px 5px;border-radius:3px">' +
      'npm install qrcode</code></div>';
  }
}
let compactMode = false;
const _reqCtrl = {};   // tracks one AbortController per MAC to cancel stale requests
const _httpErrCount = {};  // mac -> consecutive http failure count (non-OPWRT LAN devices)
const HTTP_MAX_FAILS = 5;  // stop polling after this many consecutive failures

// Tries httprequest with the device's current ipv4, then ipv4w, then mDNS hostname.
// IPv6 link-local (fe80::) is skipped — Electron/Chromium cannot resolve zone IDs.
// On first success with a non-primary address it persists the winner to dev.ipv4
// so all subsequent calls go directly to the working address.
// Returns true on success, false if all candidates failed.
async function ipFallbackRequest(emac, cmd) {
  const dev = devicelist.find(d => d.mac === emac);
  if (!dev) return false;

  // Build ordered candidate list:
  //   ATS (00-76-A): ipv4 (LAN1) → ipv4s (LAN2) → ipv4w (WiFi) → mDNS
  //   Other:         ipv4 → ipv4w (WiFi) → mDNS
  const isATS = dev.mac.toUpperCase().substring(0,7) === '00-76-A';

  // Sanitise stored fields: if a previous bug wrote a .local mDNS hostname into
  // ipv4 or ipv4w, clear it now so it doesn't get used as a numeric address.
  const wi0 = devicelist.findIndex(d => d.mac === emac);
  if (wi0 !== -1) {
    let dirty = false;
    if (devicelist[wi0].ipv4  && devicelist[wi0].ipv4.endsWith('.local'))  { devicelist[wi0].ipv4  = ''; dirty = true; }
    if (devicelist[wi0].ipv4w && devicelist[wi0].ipv4w.endsWith('.local')) { devicelist[wi0].ipv4w = ''; dirty = true; }
    if (dirty) {
      consolelog('[ipFallback] cleared stale mDNS hostname from stored ipv4/ipv4w for', emac);
      db.data.devices = devicelist; db.write();
    }
  }

  const candidates = [];
  if (dev.ipv4 && !dev.ipv4.endsWith('.local')) candidates.push(dev.ipv4);
  // ATS second LAN (IPREPLYS) — only for 00-76-A devices
  if (isATS && dev.ipv4s && dev.ipv4s !== dev.ipv4) candidates.push(dev.ipv4s);
  if (dev.ipv4w && !dev.ipv4w.endsWith('.local') && !candidates.includes(dev.ipv4w)) candidates.push(dev.ipv4w);
  // mDNS: smdns() returns "ippowerXX.local:port" — take only the hostname part
  // Always added last — used for reachability only, never persisted as ipv4
  const mdnsEntry = smdns(dev.mac, dev.lanPort);  // e.g. "ippower2a.local:80"
  if (mdnsEntry) {
    const mdnsHost = mdnsEntry.split(':')[0];      // e.g. "ippower2a.local"
    if (!candidates.includes(mdnsHost)) candidates.push(mdnsHost);
  }

  for (let i = 0; i < candidates.length; i++) {
    const ip = candidates[i];
    const isFirst = (i === 0);
    if (!isFirst) {
      console.log(`ipFallback [${emac}] trying ${ip} (after ${candidates[i-1]} failed)`);
      const opEl = document.getElementById(`operate${emac}state`);
      if (opEl) opEl.innerHTML = '🔄';
    }
    const ok = await httprequest(emac, cmd, ip);
    if (ok) {
      if (!isFirst) {
        const wi = devicelist.findIndex(d => d.mac === emac);
        if (wi !== -1) {
          const isMdns = ip.endsWith('.local');
          if (isMdns) {
            // mDNS is a last-resort reachability path only — never persist into ipv4/ipv4w.
            // Log it so the URL link in the card shows the reachable address temporarily,
            // but do NOT overwrite the stored numeric IP.
            console.log(`ipFallback [${emac}] reached via mDNS (${ip}) — NOT persisted`);
            const urlEl = document.querySelector(`#operate${emac} .dev_url`);
            if (urlEl) {
              urlEl.textContent = `${ip}:${devicelist[wi].lanPort}`;
              urlEl.href = `http://${ip}:${devicelist[wi].lanPort}`;
            }
          } else {
            // Numeric IP fallback (ipv4s / ipv4w) — persist as new primary
            const prev    = devicelist[wi].ipv4;
            const wasLAN2 = isATS && (ip === devicelist[wi].ipv4s);
            devicelist[wi].ipv4 = ip;
            if (wasLAN2) {
              devicelist[wi].ipv4s = prev;
            } else {
              devicelist[wi].ipv4w = prev;
            }
            db.data.devices = devicelist;
            db.write();
            console.log(`ipFallback [${emac}] winner persisted: ${ip}${wasLAN2 ? ' (was LAN2)' : ''}`);
            const urlEl = document.querySelector(`#operate${emac} .dev_url`);
            if (urlEl) {
              urlEl.textContent = `${ip}:${devicelist[wi].lanPort}`;
              urlEl.href = `http://${ip}:${devicelist[wi].lanPort}`;
            }
          }
        }
      }
      return true;
    }
  }
  return false;  // all candidates exhausted
}
function ipc(){
  // xbody.style.visibility="visible";
   xbody.style.opacity="1";
    // Clear all per-device HTTP error counts — full redraw means fresh start
    Object.keys(_httpErrCount).forEach(mac => delete _httpErrCount[mac]);
    xbody.innerHTML="";
    devicelist = db.data.devices;
    devicelist = devicelist.filter(value => Object.keys(value).length !== 0);
    if (devicelist.length > 0) {
      mqttinit();  // must initialise MQTT client before drawIPC calls publishmqtt
    }
    drawIPC();
  }
function drawIPC()
{
  try {
    xbody.classList.toggle('compact-mode', compactMode);
    const toolbar = document.createElement('div');
    toolbar.className = 'view-toolbar';
    toolbar.innerHTML =
      `<button class="compact-toggle" onclick="toggleCompact()">${compactMode ? '⊞ Regular' : '⊟ Compact'}</button>` +
      `<button class="tb-btn tb-export" onclick="exportDeviceList()">&#x2B06; Export</button>` +
      `<button class="tb-btn tb-import" onclick="importDeviceList()">&#x2B07; Import</button>` +
      `<button class="tb-btn tb-delall" onclick="deleteAllDevices()">&#x1F5D1; Del All</button>` +
      `<button class="tb-btn tb-share" onclick="showShareOverlay()">&#x1F4F2; Phone</button>` +
      `<button class="tb-btn tb-atsrefresh${atsRefreshActive ? ' active' : ''}" id="atsRefreshToggle" onclick="toggleAtsRefresh()">${atsRefreshActive ? '⏸ Pause' : '🔄 Refresh'}</button>`;
    xbody.appendChild(toolbar);

    if (devicelist.length < 1) {
      const msg = document.createElement('h2');
      msg.textContent = 'No devices — use Import to load a list.';
      msg.style.cssText = 'padding:20px;opacity:.6;font-weight:normal';
      xbody.appendChild(msg);
      return;
    }

    devicelist.forEach((dev, i) => {
      const card = document.createElement("div");
      card.className = "device-list";
      if (compactMode) card.classList.add('compact');
      card.id = `operate${dev.mac}`;
      xbody.appendChild(card);
      drawEach(dev);
    });

    devicelist.forEach(async (dev, i) => {
      if(dev.inuse==1){
        if(isErrLimitReached(dev.mac)) { return; }  // don't poll unreachable devices
        try {
          if(dev.cmode.toUpperCase() == "LAN" && !window._mqttForceMode){ await ipFallbackRequest(dev.mac,"getpower"); } else { publishmqtt(dev.mac,"getinfo"); }
        } catch(e) {
          console.error('drawIPC poll error', dev.mac, e.message);
        }
      }
    });
  } catch(err) {
    console.error("drawIPC error:", err);
    xbody.innerHTML += `<div style="color:red;padding:10px">drawIPC error: ${err.message}</div>`;
  }
}
function toggleCompact() {
  compactMode = !compactMode;
  ipc();
}

function exportDeviceList() {
  const data = JSON.stringify(db.data.devices, null, 2);
  const filename = `devicelist_${new Date().toISOString().slice(0,10)}.json`;
  try {
    let dialog;
    try      { dialog = require('@electron/remote').dialog; }
    catch(e) { dialog = require('electron').remote.dialog; }
    const p = dialog.showSaveDialogSync({ defaultPath: filename, filters:[{name:'JSON',extensions:['json']}] });
    if (p) { require('fs').writeFileSync(p, data, 'utf8'); }
    return;
  } catch(e) {}
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], {type:'application/json'}));
  a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

function importDeviceList() {
  try {
    let dialog;
    try      { dialog = require('@electron/remote').dialog; }
    catch(e) { dialog = require('electron').remote.dialog; }
    const paths = dialog.showOpenDialogSync({ filters:[{name:'JSON',extensions:['json']}], properties:['openFile'] });
    if (paths && paths[0]) { _applyImport(require('fs').readFileSync(paths[0], 'utf8')); }
    return;
  } catch(e) {}
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json'; inp.style.display = 'none';
  inp.onchange = () => {
    if (!inp.files[0]) return;
    const r = new FileReader();
    r.onload = ev => _applyImport(ev.target.result);
    r.readAsText(inp.files[0]);
    document.body.removeChild(inp);
  };
  document.body.appendChild(inp); inp.click();
}

function _applyImport(raw) {
  let parsed;
  try { parsed = JSON.parse(raw); } catch(e) { alert('Invalid JSON: ' + e.message); return; }
  const list = Array.isArray(parsed) ? parsed : (parsed.devices || []);
  if (!list.length) { alert('No devices found.'); return; }
  let added = 0, updated = 0;
  list.forEach(dev => {
    if (!dev.mac) return;
    const i = devicelist.findIndex(d => d.mac === dev.mac);
    if (i < 0) { devicelist.push(dev); added++; }
    else        { Object.assign(devicelist[i], dev); updated++; }
  });
  db.data.devices = devicelist;
  db.write();
  alert(`Import done: ${added} added, ${updated} updated.`);
  ipc();
}

function deleteAllDevices() {
  if (!confirm('Delete ALL devices? This cannot be undone.')) return;
  db.data.devices = [];
  devicelist = [];
  db.write();
  ipc();
}

// Animate ✅ tick on the status badge (replaces plain innerHTML = "✅")
function swingCheck(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = '✅';
  el.classList.remove('swing-anim');
  void el.offsetWidth;          // force reflow so animation restarts
  el.classList.add('swing-anim');
}

// Cap error counter at 5 so value never drives unexpected click-handler paths
function bumpErrCount(mac) {
  // Use a Map instead of DOM .value (operate${mac}state is a <div>, not <input>)
  _httpErrCount[mac] = Math.min((_httpErrCount[mac] || 0) + 1, HTTP_MAX_FAILS);
  consolelog('bumpErrCount', mac, _httpErrCount[mac]);
  return _httpErrCount[mac];
}
function resetErrCount(mac) {
  _httpErrCount[mac] = 0;
}
function isErrLimitReached(mac) {
  return (_httpErrCount[mac] || 0) >= HTTP_MAX_FAILS;
}

function drawEach(dev){
    let pnum =  devicepic(dev.mac)[1];        
    let isdhcp = dev.dhcp.includes("ON") ? "DHCP" : "Static";
   // const img = `<img id="option${dev.mac}" src="${devicepic(dev.mac)[0]}"  style="background-color:${devicepic(dev.mac)[2]}" alt="device"> `;
     const img = `<div class="editing" id="option${dev.mac}" ><img   src="${devicepic(dev.mac)[0]}" alt="device" style="background-color:${devicepic(dev.mac)[2]}"></div></div>`; 
    const add = `<a class='dev_url' href="http://${dev.ipv4}:${dev.lanPort}"> ${dev.ipv4}:${dev.lanPort} </a>`;
    emdns=`<h3><a class="dev_mdns" >ippower${dev.mac.substring(15,17)}.local:${dev.lanPort}</a></h3>`    
    callme= iscall(dev.mac, dev.fw);

       
    var dsbtn = `
      <div class="eTitle">${dev.devicename}</div> 
      <div class="efw"> ${dev.fw.substring(0,5)}</div>
    ${img}  
    <div class="blk" >
       <div class= "info"> 
            <div class= "lname">  ${dev.mac} </div>
            <div class= "lname">  ${add} </div>
            <div>
             <div  class="dil" id="operate${dev.mac}state"></div>
             <div id="cmode${dev.mac}" class="dil">${dev.cmode}</div>
             ${callme}
            </div>
      </div>
    </div> 
            <br><br>
            <div id= "dash${dev.mac}" class="dashboard">
             `;
 
   if (compactMode) {
    document.getElementById(`operate${dev.mac}`).innerHTML =
      `<div class="compact-row">` +
      `<span class="compact-name">${dev.devicename}</span>` +
      `<span class="compact-mac">${dev.mac}</span>` +
      `<div class="dil" id="operate${dev.mac}state"></div>` +
      `</div>` +
      `<div id="dash${dev.mac}" class="dashboard"></div>` +
      `<div id="atsinfo${dev.mac}" class="atsinfo"></div>` +
      `<div id="state${dev.mac}" class="overlayDash"></div>` +
      `<div id="option${dev.mac}" style="display:none"></div>`;
  } else {
    document.getElementById(`operate${dev.mac}`).innerHTML = dsbtn +`</div></div> <div id="atsinfo${dev.mac}" class="atsinfo"></div><div id="state${dev.mac}" class="overlayDash"></div>`;
  }

  // Replace the card element with a fresh clone to clear any stacked event listeners
  // that accumulate from repeated drawEach calls (e.g. each ipc() re-draw).
  const _oldCard = document.getElementById(`operate${dev.mac}`);
  const _newCard = _oldCard.cloneNode(true);
  _oldCard.parentNode.replaceChild(_newCard, _oldCard);

   document.getElementById(`option${dev.mac}`).value=0;
   drawState(dev);
   document.getElementById(`operate${dev.mac}state`).value=0;
   document.getElementById(`operate${dev.mac}`).addEventListener("change",async (e) =>{
          console.log("operat change", e.target.id);
          let val =document.getElementById(e.target.id).value;  
          console.log("change  select",e.target.id, "value", val);
          let  eid = e.target.id;
          let  ecid= e.currentTarget.id;
          let  emac= ecid.substring(7,24);
          const index = devicelist.findIndex(fdev => fdev.mac ===  emac);
          // Ignore the option-menu select — its actions are driven by the Apply button
          if (eid.startsWith("ignore")) { return; }
              if (val ==0 ) { return;}        
              if(val == 1 ){   devicelist[index].inuse=0;}
              if(val == 2 ){   devicelist[index].inuse=1;}
              if(val == 3 ){   showEditMenu(emac,"set.cmd?cmd=getpower","Configuration");devicelist[index].inuse=1; } 
              else {  
                db.data.devices= devicelist;
                db.write()
                drawState(devicelist[index]); 
                 if(dev.cmode.toUpperCase() == "LAN" && !window._mqttForceMode){ await ipFallbackRequest(dev.mac,"getpower"); } else { publishmqtt(dev.mac,"getinfo"); }
                }})
        
    

   document.getElementById(`operate${dev.mac}`).addEventListener("click", async (e) => {
         let  eid = e.target.id;
         let  ecid= e.currentTarget.id;
         let  emac= ecid.substring(7,24)
         let fdev = devicelist.find(adev => adev.mac ===  emac); 
         console.log("emac",emac, "eid",eid, "ecid",ecid)
         if(document.getElementById(`${ecid}state`).value >2)
         {
           consolelog(`${ecid}state value=`,document.getElementById(`${ecid}state`).value);
           devicemac= ecid.substring(7,24);
           consolelog("find devicemac ip..",devicemac);
           document.getElementById(`${ecid}state`).value=0;
           repeattime=0;

          //  await setWhenFree();
           consolelog("scan state${devicemac}:",`state${devicemac}`);
           lastid = "";
           
           send_brocast('IPQUERY,0');
           setTimeout(() => {
           if(lastid==""){ 
              document.getElementById(`state${devicemac}`).innerHTML= "device not found!"}
           else {  document.getElementById(`state${devicemac}`).innerHTML= "";  }
           consolelog(`ipquery lastid ${lastid}, devicemac${devicemac}`)
           devicemac="";
           findid ="";
           deviceip ="";           
           }, 4000);
           return;
         }
          // return;
          if(eid.includes("operate") && eid.includes("S") )  {   // setpower
                  eport = eid.substring(25,26);
               //   famc=eid.substring(7,24);
                  let fdev = devicelist.find(adev => adev.mac ===  emac); 
                  document.getElementById(eid).className = "buttonboard"; 
                   if(fdev.inuse == 0) { return }
                  fdev.btnv[eport-1] = (fdev.btnv[eport-1] == '1')? '0' : '1'
                  if (fdev.cmode.toUpperCase() == "LAN" && !window._mqttForceMode)
                              {  
                                if(fdev.mac.substring(0,7)=="00-92-5" || fdev.mac.substring(0,17)=="00-32-58-FD-00-0F"){
                                let sonoff=  (fdev.btnv[eport-1]==1)? "Off":"On"; 
                                var rcmd="";
                                for(idx=0;idx<4;idx++){ rcmd= rcmd+`pw${idx+1}Name=&p6${idx}=${((eport-1)== idx)?sonoff:""}&P6${idx}_TS=0&P6${idx}_TC=&`;  }
                                cmd=rcmd.substring(0,rcmd.length-1)                  
                               res1= await httpPost(`http://${fdev.ipv4}/tgi/iocontrol.tgi`,fdev.username,fdev.password, cmd)
                                  console.log("9258 response:",res1.msg);
                               if(res1.msg.includes("iocontrol_tgi_ok") || res1.status==200 )
                               {document.getElementById(eid).className = (fdev.btnv[eport-1] == "1")? "isON":"isOFF"; }
                                } else                          
                                 {
                                consolelog('[setpower] HTTP' + (window._mqttForceMode?' (debug skip)':''))
                                 await ipFallbackRequest(fdev.mac, `setpower&p6${eport}=${fdev.btnv[eport-1]}`);
                                 }}
                              else { 
                                consolelog('[setpower] MQTT' + (window._mqttForceMode && fdev.cmode==='LAN' ? ' (debug forced)':''))
                                publishmqtt(fdev.mac,`setpower&p6${eport}=${fdev.btnv[eport-1]}`) }
                  consolelog("@", emac, " eport:",eport, " state:",fdev.btnv[eport-1] )
                  return
          } // setpower end
    if(eid.includes("option"))  { //  &#x1F5D1; 
     sign= document.getElementById(eid).value==0
     shtm= document.getElementById('dash'+ emac).innerHTML.includes('ignore');
     document.getElementById(eid).value= (sign && shtm)?1:0;
    
      console.log("eid",eid)
        if(shtm==1  )
        {
        drawState(fdev);
        document.getElementById(eid).value==1; 
         return;
        }

        if(shtm==0 ){
            const lanOK    = (fdev.cmode.toUpperCase() === 'LAN') && !isErrLimitReached(emac);
            const inetMode = (fdev.cmode.toUpperCase() !== 'LAN');
            const lanReach = !isErrLimitReached(emac);
            const isEnabled = fdev.inuse != 0;

            // Restore dash immediately — popup floats above everything via position:fixed
            drawState(fdev);

            // Remove any existing popup
            const _oldPop = document.getElementById('doptPopup');
            if (_oldPop) _oldPop.remove();

            // Build the popup
            // Schedule/Ping: available via LAN HTTP or Internet MQTT
            const schPingOK  = lanOK || inetMode;
            const schPingTip = inetMode && !lanOK ? 'via MQTT' : lanOK ? 'via LAN' : 'unavailable';
            const modeBtn = inetMode
              ? `<button class="dopt-btn${lanReach ? '' : ' dopt-dim'}" data-act="8"
                   ${lanReach?'':'disabled'}
                   title="${lanReach?'Switch to LAN':'LAN unreachable'}">🖧 LAN</button>`
              : `<button class="dopt-btn" data-act="7">🌐 Internet</button>`;
            // MQTT debug toggle — forces MQTT path even when LAN is reachable
            const mqttDbgOn  = !!window._mqttForceMode;
            const mqttDbgBtn = `<button class="dopt-btn${mqttDbgOn?' dopt-dis':''}" data-act="9"
               title="${mqttDbgOn?'MQTT debug ON — click to turn off':'Force MQTT (debug)'}">
               🧪 MQTT${mqttDbgOn?' ✓':''}</button>`;

            const popup = document.createElement('div');
            popup.id = 'doptPopup';
            popup.innerHTML = `
              <div class="dopt-label">${fdev.devicename || emac}</div>
              <button class="dopt-btn dopt-remove" data-act="0">🚮 Remove</button>
              ${isEnabled
                ? `<button class="dopt-btn dopt-dis" data-act="1">🚫 Disable</button>`
                : `<button class="dopt-btn dopt-ena" data-act="2">🕹️ Enable</button>`
              }
              <button class="dopt-btn" data-act="3"
                title="Network settings (UDP)">🖧 Network</button>
              <button class="dopt-btn" data-act="5"
                ${schPingOK?'':'disabled'}
                title="🗓️ Schedule (${schPingTip})">🗓️ Schedule</button>
              <button class="dopt-btn" data-act="6"
                ${schPingOK?'':'disabled'}
                title="📡 Ping (${schPingTip})">📡 Ping</button>
              ${modeBtn}
              ${mqttDbgBtn}`;

            document.body.appendChild(popup);

            // Position popup near the click, keeping fully inside the viewport
            const VW = window.innerWidth, VH = window.innerHeight;
            const PW = 230, PH = 200;   // approximate popup size
            let px = e.clientX + 6;
            let py = e.clientY + 6;
            if (px + PW > VW - 8) px = VW - PW - 8;
            if (py + PH > VH - 8) py = VH - PH - 8;
            if (px < 8) px = 8;
            if (py < 8) py = 8;
            popup.style.left = px + 'px';
            popup.style.top  = py + 'px';

            // Wire buttons
            popup.querySelectorAll('button[data-act]').forEach(btn => {
              btn.addEventListener('click', ev => {
                ev.stopPropagation();
                popup.remove();
                handleDevOpt(emac, parseInt(btn.dataset.act));
              });
            });

            // Click outside → dismiss
            const _dismiss = (ev) => {
              if (!popup.contains(ev.target)) {
                popup.remove();
                document.removeEventListener('click', _dismiss, true);
              }
            };
            setTimeout(() => document.addEventListener('click', _dismiss, true), 0);
          }
        return;
        }
    // btnOpt no longer used — kept as safety no-op
    if(eid.includes("btnOpt")){ return; }
    // handleDevOpt is called directly by the button grid built above
    if(eid.includes("call")){   httprequest(emac,"beep"); }
//} // delete end
   if(eid ==""){
     if(e.target.classList.contains('dev_url')){
       e.preventDefault(); window.open(e.target.href,'_blank'); return;
     }
     console.log('no eid!',e.currentTarget.id); return;
   }
    }) // addlistener end. 
  }
function setWhenFree() {
  return new Promise((resolve) => {
    const interval = setInterval(() => {
      if(document.getElementById(`state${devicemac}`).innerHTML!="http busy!") {
        console.log("free to null")
        clearInterval(interval);
        resolve(true);
      }
      repeattime= (repeattime+1)%20
     if( repeattime == 0)
     {
        document.getElementById(`state${devicemac}`).innerHTML ="time out!"
        clearInterval(interval);
        resolve(true);
     }
    }, 500); // 10sec timeout
  });
}
 function mqttinit(){
  isconnect = false;
  if (mqttclient && mqttclient.connected) {  mqttclient.end();  consolelog("MQTT client disconnected");}
  else {  consolelog("MQTT client does not exist or is already disconnected");  }  
  let topics = [];
  devicelist.forEach((dev, i) => {  
  mmac= dev.mac.replaceAll("-","").toUpperCase()
  topics.push(`mac/${mmac}/status`)
  topics.push(`mac/${mmac}/cmd_ack/${clientID}`)
  })
  // consolelog("topics", topics)
  const useSSL = false;
  const caPath = './ca.pem'; // path to your CA certificate if needed
  const options = {
  clientId: clientID,
  username: "phone_user",
  password: "NHY2007#zy_edc88",
  keepalive: 60,
  reconnectPeriod: 60000, // auto reconnect after 60 seconds
  clean: true
  };

if (useSSL) {
  options.protocol = 'mqtts';   // secure
  options.port = 8883;
  options.ca = fs.readFileSync(caPath); // CA cert
} else {
  options.protocol = 'mqtt';    // insecure
  options.port = 1883;
}
const host = 'myipedit.com'; // IP or DNS of broker
mqttclient = mqtt.connect(`mqtt${useSSL ? 's' : ''}://${host}:${options.port}`, options);
  mqttclient.subscribe(topics, { qos: 0 }, (err, granted) => {
    if (err) {
      mqttclient.end();
      consolelog('Subscription error:', err);
    } else {
    //  consolelog('Subscribed to topics:', granted.map(g => g.topic));
    }
  });

// 📡 On connect
// mqttclient.on('connect', () => {
//   consolelog('✅ Connected to MQTT broker');

//   // Subscribe to required topics
//  if(!isconnect) {
// db.data.devices.forEach((dev, i) => {    publishmqtt(dev.mac,"getinfo")  })
// isconnect = false;
// }
// });

// 📥 On message receive
  mqttclient.on('message', (topic, message) => {
  if( selmode!== 'ipc') { return; }
  //  consolelog("topic:",topic)
  // consolelog("message:",message)
  payload = message.toString();
  if( payload.includes("online") ) {   return; }
  //consolelog(`📨 ${topic}: ${payload}`);
  //consolelog("get ",topic," payload",payload);
  if( payload.includes("cmd=getinfo")  )
  {
   var qmac=  topic.substring(4,6)+"-"+topic.substring(6,8)+"-"+topic.substring(8,10)+"-"+topic.substring(10,12)+"-"+topic.substring(12,14)+"-"+topic.substring(14,16)
   qmac = qmac.toUpperCase(); 
   let devm = devicelist.find(dev => dev.mac ===  qmac);
  consolelog("[MQTT getinfo]", qmac, "cmode:", devm ? devm.cmode : 'not found');
if(devm.cmode.toLowerCase()!="internet" && !window._mqttForceMode) { return consolelog("lan mode,mqtt stop [cmode="+devm.cmode+"]");}
   swingCheck(`operate${qmac}state`);
   // Show ✅ internet badge on successful MQTT response
   const cmodeEl = document.getElementById(`cmode${qmac}`);
   if(cmodeEl) cmodeEl.textContent = '✅ internet';
  // consolelog("topic",topic, "qmac",qmac,dev1.btnv)     


   pnum = devicepic(qmac)[1];
   for(idx=1;idx<=pnum;idx++)
   {  p6x =  payload.split(`p6${idx}=`)
      if (p6x.length == 2) { 
  //  consolelog("dev1",dev1,"mqtt", "dev1.btnv =",dev1.btnv[0],"idx",dev1.btnv[idx-1] )
      devm.btnv[idx-1] = p6x[1].substring(0,1) 
     if( document.getElementById('dash'+ qmac).innerHTML.includes("operate"))
        {  document.getElementById(`operate${devm.mac}S${idx}`).className = (devm.btnv[idx-1] == "1")? "isON":"isOFF"}
     }
    //  consolelog(`document.getElementById(${dev.mac}S${idx}).className = ${(dev.btnv[idx-1] == "1" )? "isON":"isOFF"}`)  
    
    }
 
}
  if( payload.includes("cmd=setpower") )
  {
   var qmac=  topic.substring(4,6)+"-"+topic.substring(6,8)+"-"+topic.substring(8,10)+"-"+topic.substring(10,12)+"-"+topic.substring(12,14)+"-"+topic.substring(14,16)
   qmac = qmac.toUpperCase();
   dev = devicelist.find(dev => dev.mac ===  qmac);
    swingCheck(`operate${qmac}state`);
   pnum = devicepic(qmac)[1];
   for(idx=1;idx<=pnum;idx++)
    {  if (payload.includes(`p6${idx} ok`))
      {
      let inf1=  payload.split("tag=")
      let inf2= inf1[1].split("SW")[1]
      let eport = inf2.substring(0,1)
      dev.btnv[eport-1] = inf2.substring(1,2)
      document.getElementById(`operate${dev.mac}S${eport}`).className = (dev.btnv[eport-1] == "1")? "isON":"isOFF"}
    } 
   
  }

  // ── Route getschedule / getping ACKs to getschedule.js ─────────────────
  if (payload.includes('cmd=getschedule') || payload.includes('cmd=getping')) {
    // Extract MAC from topic: mac/XXXXXXXXXXXX/cmd_ack/...
    const tparts = topic.split('/');
    if (tparts.length >= 2) {
      const tmac = tparts[1]; // 12-char no-dash uppercase
      const qmac = tmac.match(/.{2}/g).join('-').toUpperCase();
      const topic_str = payload.includes('cmd=getschedule') ? 'ACKgetschedule' : 'ACKgetping';
      consolelog('[MQTT] schedule/ping ACK for', qmac, '| topic:', topic_str);
      const devEntry = devicelist.find(d => d.mac === qmac);
      if (devEntry && typeof handleMQTTScheduleAck === 'function') {
        handleMQTTScheduleAck(qmac, topic_str, payload);
      }
    }
  }
  
  });
    // ❌ On error
    mqttclient.on('error', (err) => { consolelog('❌ MQTT Error:', err); });
    // 🔄 On reconnect
    mqttclient.on('reconnect', () => { consolelog('🔄 Attempting to reconnect...'); });
    // 🚫 On disconnect
    mqttclient.on('close', () => { consolelog('🚫 MQTT connection closed');  }); 
}  // mqttinit end

// ── Device option popup CSS (injected once) ────────────────────────────────
(function injectDoptCSS() {
  if (document.getElementById('doptCSS')) return;
  const s = document.createElement('style');
  s.id = 'doptCSS';
  s.textContent = `
    /* Fixed-position popup — always fully visible, never clipped by card */
    #doptPopup {
      position: fixed;
      z-index: 9800;
      background: #1e2030;
      border: 1px solid #414458;
      border-radius: 10px;
      box-shadow: 0 6px 32px rgba(0,0,0,.7);
      padding: 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      width: 230px;
    }
    #doptPopup .dopt-label {
      width: 100%;
      font-size: 10px;
      color: #6c7086;
      padding: 2px 4px 4px;
      letter-spacing: .06em;
      text-transform: uppercase;
    }
    .dopt-btn {
      flex: 1 1 calc(50% - 6px);
      min-width: 90px;
      padding: 9px 10px;
      border: 1px solid #414458;
      border-radius: 7px;
      background: #2a2d3e;
      color: #c0c4d8;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      text-align: left;
      transition: background .12s, border-color .12s, color .12s, transform .1s;
      user-select: none;
    }
    .dopt-btn:hover:not(:disabled) {
      background: #323650;
      border-color: #89b4fa;
      color: #e0e4f8;
      transform: translateY(-1px);
    }
    .dopt-btn:active:not(:disabled) {
      transform: translateY(0);
      background: #3a4060;
    }
    .dopt-remove { border-color: #6b3040; color: #e8a0b8; }
    .dopt-remove:hover:not(:disabled) { background: #3d2030; border-color: #f38ba8; color: #fbc4d4; }
    .dopt-dis    { border-color: #5a4e28; color: #d4b870; }
    .dopt-dis:hover:not(:disabled) { background: #342e18; border-color: #f9e2af; color: #f0d898; }
    .dopt-ena    { border-color: #2a5038; color: #88c888; }
    .dopt-ena:hover:not(:disabled) { background: #1a3020; border-color: #a6e3a1; color: #b0f0a8; }
    .dopt-btn:disabled {
      opacity: .32;
      cursor: not-allowed;
      transform: none !important;
    }
  `;
  document.head.appendChild(s);
})();

// ── Central handler for all device option actions ─────────────────────────
async function handleDevOpt(emac, val) {
  const index = devicelist.findIndex(d => d.mac === emac);
  if (index === -1) return;

  // All actions first restore the dash div (grid self-removes when drawState runs)
  // Actions that open a modal (3/5/6) do NOT call drawState so the card stays live.

  if (val === 0) {                              // 🚮 Remove
    if (!confirm(`Remove ${devicelist[index].devicename || emac}?`)) {
      drawState(devicelist[index]); return;
    }
    devicelist.splice(index, 1);
    db.data.devices = devicelist; db.write();
    const card = document.getElementById(`operate${emac}`);
    if (card) card.remove();
    return;
  }

  if (val === 1) {                              // 🚫 Disable
    devicelist[index].inuse = 0;
    db.data.devices = devicelist; db.write();
    drawState(devicelist[index]); return;
  }

  if (val === 2) {                              // 🕹️ Enable
    devicelist[index].inuse = 1;
    db.data.devices = devicelist; db.write();
    drawState(devicelist[index]); return;
  }

  if (val === 3) {                              // 🖧 Network
    devicelist[index].inuse = 1;
    drawState(devicelist[index]);
    if (typeof showUdpEditModal === 'function') {
      showUdpEditModal(devicelist[index]);
    } else {
      showEditMenu(emac, 'set.cmd?cmd=getpower', 'Configuration');
    }
    return;
  }

  if (val === 5) {                              // 🗓️ Schedule
    drawState(devicelist[index]);
    // Fetch fresh schedule data, then open the view
    if (typeof fetchScheduleAndPing === 'function') {
      fetchScheduleAndPing(devicelist[index]).then(() => {
        if (typeof openScheduleView === 'function') openScheduleView(devicelist[index]);
        else alert('scheduleview.js not loaded');
      });
    } else {
      if (typeof openScheduleView === 'function') openScheduleView(devicelist[index]);
      else alert('scheduleview.js not loaded');
    }
    return;
  }

  if (val === 6) {                              // 📡 Ping
    drawState(devicelist[index]);
    // Fetch fresh ping data, then open the view
    if (typeof fetchScheduleAndPing === 'function') {
      fetchScheduleAndPing(devicelist[index]).then(() => {
        if (typeof openPingView === 'function') openPingView(devicelist[index]);
        else alert('pingview.js not loaded');
      });
    } else {
      if (typeof openPingView === 'function') openPingView(devicelist[index]);
      else alert('pingview.js not loaded');
    }
    return;
  }

  if (val === 9) {                              // 🧪 MQTT debug toggle
    window._mqttForceMode = !window._mqttForceMode;
    consolelog('[MQTT debug] force mode:', window._mqttForceMode ? 'ON' : 'OFF');
    drawState(devicelist[index]);  // re-render so button label updates
    return;
  }

  if (val === 7) {                              // 🌐 → Internet
    devicelist[index].cmode = 'internet';  // always lowercase
    devicelist[index].inuse = 1;
    db.data.devices = devicelist; db.write();
    drawState(devicelist[index]);
    const el7 = document.getElementById(`cmode${emac}`);
    if (el7) el7.textContent = 'internet';
    publishmqtt(emac, 'getinfo');
    return;
  }

  if (val === 8) {                              // 🖧 → LAN
    devicelist[index].cmode = 'LAN';
    devicelist[index].inuse = 1;
    resetErrCount(emac);
    db.data.devices = devicelist; db.write();
    drawState(devicelist[index]);
    const el8 = document.getElementById(`cmode${emac}`);
    if (el8) el8.textContent = 'LAN';
    await ipFallbackRequest(emac, 'getpower');
    return;
  }
}

function drawState(sdev)
{
   let dsbt="<div>";     pnum =  devicepic(sdev.mac)[1];
   var  dnum = (pnum > 4 )? 4: pnum 
   for( btn=1;btn<= dnum; btn++)
             {    clname = sdev.btnv[btn-1]? 'isON': 'isOFF'; 
                  dsbt = dsbt+`<div id="operate${sdev.mac}S${btn}" class="${clname}">${btn}</div>`;   } 
          if (pnum >4){   dsbt = dsbt +"</div><div>"
                  for( btn=5;btn<= pnum; btn++)
                   {  clname = sdev.btnv[btn-1]? 'isON': 'isOFF';
                      dsbt = dsbt +  `<div id="operate${sdev.mac}S${btn}" class="${clname}">${btn}</div>`
                   }
                   }
          document.getElementById('dash'+ sdev.mac).innerHTML= dsbt;
             document.getElementById(`state${sdev.mac}`).innerHTML=(sdev.inuse==0)? "disabled":""
     
           
}

function  iscall(imac,ifw){

  // let num= ifw.replace(/[^0-9]/gi,"").substring(0,3)
  // if(dev.mac.substring(0,6)=="00-32-"  && num > 202)
  // if( sdk > 206)
  // if(sdk > 200)
 return `<div  id="call${imac}" class="callme">🔔</div>`   
}
// async function  httppost(emac,cmd) {
  
//   const controller = new AbortController();
//   const timeoutId = setTimeout(() => controller.abort(), 5000);
//    var res = "timeout" 
// if(cmd.includes("setpower")){  
//   document.getElementById(`state${emac}`).innerHTML= "http busy!";
//    editError.innerHTML=  "http busy!";
//   }
//   dev = devicelist.find(dev => dev.mac ===  emac);
//   const requestInfo = {
//       controller,
//       reason: `${emac},${cmd} timeout, ${dev.ipv4}`
//       };
//   try { 
//         consolelog("emac",emac, dev.mac,"resolvedIp:", resolvedIp, cmd)
//         document.getElementById(`operate${dev.mac}state`).innerHTML= "🕑"
//         if(emac.substring(0,6)==="00-32-"){
          
//         //  res1= await httpPost(`http://${gdev.ipv4}/postvary.cgi `,gdev.username,gdev.password,`vartype=ipservice&varval=idMMqtt=${ipsenable}`);                 
//       //    res1= await httppost(`http://${gdev.ipv4}/tgi/iocontrol.tgi`,gdev.username,gdev.password,`pw1Name=&P60=Off&P60_TS=0&P60_TC=&pw2Name=&P61=&P61_TS=0&P61_TC=&pw3Name=&P62=&P62_TS=0&P62_TC=&pw4Name=&P63=&P63_TS=0&P63_TC=&Apply=Apply`)
//            } 
//    } catch (err) {     }
// }
async function httprequest(emac,cmd, activeIp)
{
  // Cancel any in-flight request for this device before starting a new one
  if (_reqCtrl[emac]) { _reqCtrl[emac].abort(); }
  const controller = new AbortController();
  _reqCtrl[emac] = controller;
  const timeoutId = setTimeout(() => controller.abort(), 5000);
   var res = "timeout" 
if(cmd.includes("setpower")){ 
  document.getElementById(`state${emac}`).innerHTML= "http busy!";
   editError.innerHTML=  "http busy!";
  }
  dev = devicelist.find(dev => dev.mac ===  emac);
  const index = devicelist.findIndex(d => d.mac === emac);
  // Use caller-supplied IP for this request only — NEVER write it back to dev.ipv4.
  // Writing activeIp (which may be a .local mDNS hostname) into dev.ipv4 would
  // corrupt the stored address on the next db.write().
  // ipFallbackRequest() is responsible for persisting a winner after verifying it.
  const resolvedIp = activeIp || dev.ipv4;
  const requestInfo = {
      controller,
      reason: `${emac},${cmd} timeout, ${resolvedIp}`
      };
  try { 
        consolelog("emac",emac, dev.mac,dev.ipv4,cmd)
        document.getElementById(`operate${dev.mac}state`).innerHTML= "🕑"
        if(cmd=="beep")
        {
         //  if(emac.substring(0,6)==="00-32-"){
          res = await fetch(`http://${resolvedIp}/set.cmd?user=${dev.username}&pass=${dev.password}&cmd=devbeep=1`,{ signal: controller.signal });
          // 0 mute 1: beep : 2 beep2sec
         //  }
       //    else { bres = await fetch(`http://${dev.ipv4}/goform/devbeep?user=${dev.username}&pass=${dev.password}`,{ signal: controller.signal });}
           
           //  http://10.33.122.146/goform/devbeep?user=root+pass=12345678
           res.msg = await res.text();
           consolelog("status:",res.status,"text:", res.msg)
           return;
        }
        res = await fetch(`http://${resolvedIp}/set.cmd?user=${dev.username}&pass=${dev.password}&cmd=${cmd}&tag=${emac}`,{ signal: controller.signal });
        res.msg = await res.text();
        consolelog("status:",res.status,"text:", res.msg)
        rurl = res.url;
         rcmd = (rurl.split("cmd=")[1]).split("&tag=")[0]
         let resmac = rurl.split("tag=")[1].substring(0,17)
        let resip =  rurl.split("/")[2] ;
        consolelog("url:",res.url,"res.mac",resmac,"resip",resip);

           if(res.status=="401" && res.msg.includes("Unauthorized")) {     //sdk
                let title="Authorization Required"
                 consolelog("sdk Unauthorized!!,  mac:", resmac ,"ip:", resip,"rcmd:", rcmd  )
                 consolelog("res.status:", res.status, "text:",res.msg ,"rurl:",rurl) 
                  document.getElementById(`state${resmac}`).innerHTML= "Unauthorized" 
                   editError.innerHTML=  "Unauthorized";
                 showEditMenu(resmac,rcmd,title)
                  devicelist[index].httpstatus=0;
                  return false; }  

        if(res.status=="200") { 
               let title="Authorization Required"
              if(resmac.substring(0,6)== "00-32-"  && res.msg.includes("Timeout")) //esp
                {    consolelog("res ESP  UnAuthorization!! mac:", resmac ,"ip:", resip,"rcmd:", rcmd  ) 
                     document.getElementById(`operate${resmac}state`).innerHTML= "🔒" 
                     document.getElementById(`state${resmac}`).innerHTML= "Unauthorized"
                      editError.innerHTML=  "Unauthorized";

                     devicelist[index].httpstatus=0;
                     showEditMenu(resmac,rcmd,title)
                    return false;
                } 
              if((resmac.substring(0,8) == "00-76-55" || resmac.substring(0,8) == "00-76-56" || resmac.substring(0,8) == "00-76-A5" || resmac.substring(0,8) == "00-76-A8" || resmac.substring(0,8) == "00-76-A4" || resmac.substring(0,8) == "00-76-A7" )  &&  res.msg.includes("UnAuthorization") )
                {    document.getElementById(`operate${resmac}state`).innerHTML= "🔒"    // opwrt
                     consolelog("OPWRT UnAuthorization!!,  mac:", resmac ,"ip:", resip,"rcmd:", rcmd  )
                     document.getElementById(`state${resmac}`).innerHTML= "Unauthorized"
                      editError.innerHTML=  "Unauthorized";
                     showEditMenu(resmac,rcmd,title)
                      devicelist[index].httpstatus=0;
                     return false;
                }

                 dev = devicelist.find(dev => dev.mac ===  resmac);
               // if(selmode="ipc"){ drawState(dev);}
              swingCheck(`operate${resmac}state`);
              resetErrCount(resmac);   // successful response — clear failure streak
              devicelist[index].httpstatus=1
              // consolelog( "status", res.status,"mac", resmac,dev.mac,dev.ipv4,' Text response:', text);
           
               consolelog("emac",emac, dev.mac,dev.ipv4,cmd,"response:",res.msg)
              pnum =  devicepic(dev.mac)[1];
              if(rurl.includes("cmd=setpower") || rurl.includes("cmd=getpower")){
              for(idx=1;idx<=pnum;idx++)
              {  p6x = res.msg.split(`p6${idx}=`)
                if (p6x.length == 2) {  dev.btnv[idx-1] = p6x[1].substring(0,1) 
                                        document.getElementById(`operate${resmac}S${idx}`).className = (dev.btnv[idx-1] == "1")? "isON":"isOFF" }
              }}
              return true
            }
          
   } catch (err) {  
      consolelog("httprequest err",err.message)
      if (err.name === 'AbortError') {
 
          requinfo = requestInfo;
          errmac = requestInfo.reason.split(",")[0];
          errcmd = requestInfo.reason.split(",")[1];
          if(errmac.length==17)
          {
          consolelog("AbortError!!!!!!!!! ", errmac, errcmd)
  
          let index=devicelist.findIndex(dev => dev.mac === errmac);
         if(selmode=="ipc"){
          if(errcmd.includes("setpower") && errcmd.includes("timeout") || errcmd.includes("getpower timeout") && errmac.length==17) // esp
          { 
              const stateEl  = document.getElementById(`state${errmac}`);
              const opStateEl = document.getElementById(`operate${errmac}state`);
              const failCount = bumpErrCount(errmac);
              if(stateEl)   stateEl.innerHTML = (failCount >= HTTP_MAX_FAILS) ? "⛔ unreachable" : "timeout";
              if(typeof editError !== 'undefined' && editError) editError.innerHTML= "timeout!";
              if(opStateEl) opStateEl.innerHTML = (failCount >= HTTP_MAX_FAILS) ? "⛔" : "🚫";
              if(failCount >= HTTP_MAX_FAILS) {
                consolelog('HTTP_MAX_FAILS reached for', errmac, '— polling stopped');
              }
              devicelist[index].httpstatus=0;
          }
        }
          if( err.message.includes("connect ECONNREFUSED ")){
            console.log(" AbortError err.message ",err.message)
            return false
           } 
          }
      }
      else {  // none AbortError,     
        if(res.status!=200 ) // unreachable AbortErr
        {
        consolelog("httprequest  none 200, err  ",err)  
       //    console.log(" none AbortError err.message ",err.message)
           if(err.message.includes("connect ECONNREFUSED") && err.message.includes("tag="))
           {
           let errmac= err.message.split("tag=")[1].substring(0,17)
           let errip = err.message.split("/")[2]
           const opStateEl2 = document.getElementById(`operate${errmac}state`);
           const stateEl2   = document.getElementById(`state${errmac}`);
           const failCount2 = bumpErrCount(errmac);
           if(opStateEl2) opStateEl2.innerHTML = (failCount2 >= HTTP_MAX_FAILS) ? "⛔" : "🚫";
           if(stateEl2)   stateEl2.innerHTML   = (failCount2 >= HTTP_MAX_FAILS) ? "⛔ unreachable" : "unreachable";
           if(typeof editError !== 'undefined' && editError) editError.innerHTML= "unreachable";
            console.log(" timeout mac=",errmac,"ip=", errip, err.code )
            // devicelist[index].httpstatus=0
           }
           else{
            console.log("err",err.message,err.type)
           }
         return false 
        } 
      
        // errmac = `${err.message}`.split("tag=")[1].substring(0,17)
        // errip =  `${err.message}`.split("/")[2] ;
        // consolelog("emac",emac, dev.mac,dev.ipv4,cmd,err.message)
        // 
      }
    }
  finally {
    clearTimeout(timeoutId);
    if (_reqCtrl[emac] === controller) delete _reqCtrl[emac];
  }
}
function publishmqtt(emac,cmd)
{ 
  
  consolelog("publish",emac,"cmd",cmd)
  dev = devicelist.find(dev => dev.mac ===  emac);
  let mmac=`mac/${dev.mac.replaceAll("-","").toUpperCase()}/cmd`
  let tstamp = Date.now().toString().substring(0,10)
  let tag = cmd;  // fix: default so tag is never undefined if cmd doesn't match any branch
  if(cmd.includes("setpower")){
    eport = (cmd.split("p6")[1]).substring(0,1)
    tag = `fw${dev.fw.substring(0,4)}SW${eport}${dev.btnv[eport-1]}`
  } 
  if(cmd.includes("getinfo")){
   tag = "getinfo"
  }
 let oldpayload = `user=${dev.username}+pass=${dev.password}+appid=${clientID}+cmd=${cmd}+timestamp=${tstamp}+tag=${tag}`
  if(dev.mac.substring(0,6) === '00-76-'  &&   dev.mac.substring(0,8) !== '00-76-55' && dev.mac.substring(0,8) !== '00-76-56' &&  dev.mac.substring(0,7) !== '00-76-A')
  {   
   newpayload = encryptAES128(oldpayload,0,dev.password)
   mqttclient.publish(mmac, newpayload, { qos: 0 });  
   consolelog("aes 0 topic:",mmac, oldpayload,"newpayload",newpayload);
   return
  }
  // if(dev.mac.substring(0,6) === '00-32-' && dev.fw.includes("v1."))
  // {
  //  mqttclient.publish(mmac, oldpayload, { qos: 0 });  
  //  consolelog("aes 0 topic:",mmac, oldpayload,"oldpayload",oldpayload);
  //  return
  // }
  if(dev.mac.substring(0,6) === '00-32-')
  {
   mqttclient.publish(mmac, oldpayload, { qos: 0 });  
   consolelog("aes 0 topic:",mmac, oldpayload,"oldpayload",oldpayload);
   return
  }

   if(dev.mac.substring(0,8) === '00-76-55' || dev.mac.substring(0,8) === '00-76-56' ||  dev.mac.substring(0,7) === '00-76-A' ) 
 {
  newpayload = encryptAES128(oldpayload,1,dev.password)
   mqttclient.publish(mmac, newpayload, { qos: 0 });  
   consolelog("aes 0 topic:",mmac, oldpayload,"newpayload",newpayload);
   return
 }

//   if((dev.mac.substring(0,8) === '00-76-55' || dev.mac.substring(0,8) === '00-76-56' ||  dev.mac.substring(0,7) === '00-76-A')  && dev.fw.includes("v1.") ) 
//  {
//   newpayload = encryptAES128(oldpayload,1,dev.password)
//    mqttclient.publish(mmac, newpayload, { qos: 0 });  
//    consolelog("aes 0 topic:",mmac, oldpayload,"newpayload",newpayload);
//    return
//  }
  let  salt = generateRandomSalt(16);  
  let nonceHex = generateRandomSalt(8)
  let originalInfo = `appid=${clientID}&tag=${tag}&user=${dev.username}&nonce=${nonceHex}&timestamp=${tstamp}&salt=${salt}&cmd=${tag}`;
  let iterations = (dev.mac.substring(0,6) === '00-32-') ? 3000 : 6000;
  consolelog("salt",salt, "nonceHex",nonceHex, "originalInfo",originalInfo, iterations)
  let signature =  generateSignature( dev.password,salt,originalInfo,iterations)
  let sigpayload = `${originalInfo}&signature=${signature}`

//  if(dev.mac.substring(0,6) === '00-32-' && dev.fw.includes("v2."))
//   {
//    mqttclient.publish(mmac, sigpayload, { qos: 0 });  
//    consolelog("aes 0 topic:",mmac,"sigpayload",sigpayload);
//    return
//   }

//    if((dev.mac.substring(0,8) === '00-76-55' || dev.mac.substring(0,8) === '00-76-56' ||  dev.mac.substring(0,7) === '00-76-A')  && dev.fw.includes("v2.") ) 
//  {
//     newpayload = encryptAES128(sigpayload,1,dev.password)
//    mqttclient.publish(mmac, newpayload, { qos: 0 });  
//    consolelog("aes 0 topic:",mmac,"newpayload",newpayload);
//    return
//  }  
}

function encryptAES128(input,type,password) {
 // password= input.split("pass=")[1].split("+")[0]
 let keys =  (type==0) ? (password + "H7%y6#t8_p8Ah6$9").substring(0,16) : ( "H7%y6#t8_p8Ah6$9"+ password).substring(0,16) 
  const key = Buffer.from(keys, 'utf8'); // Explicitly match Swift bytes
  consolelog(input)
  const iv = Buffer.from("h8_Ydw#avio%+5uM", 'utf8');
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
  cipher.setAutoPadding(true); // PKCS7 padding
  const encrypted = Buffer.concat([
    cipher.update(input, 'utf8'),
    cipher.final()
  ]);

  return encrypted.toString('hex').toUpperCase();
}

function generateRandomSalt(length) {
  return crypto.randomBytes(length).toString('hex'); // returns a Buffer
}
function generateSignature(password,salt,originalInfo,iterations) {
  //salt= originalInfo.split("salt=")[1].split("&")[0]
  const derivedKeyLength = 32; // 32 bytes = 256 bits (SHA256)
 
  // Derive the key using PBKDF2 with HMAC-SHA256
  const derivedKey = crypto.pbkdf2Sync(
    password,
    salt,
    iterations,
    derivedKeyLength,
    'sha256'
  );

  // Compute HMAC using the derived key and originalInfo
  const hmac = crypto.createHmac('sha256', derivedKey)
                     .update(originalInfo, 'utf8')
                     .digest('hex');

  return hmac.toString();
}

async function tryAuth(emac, username, password,cmd) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);
  var res = "timeout" 
   dev = devicelist.find(dev => dev.mac ===  emac);
   const index = devicelist.findIndex(dev => dev.mac ===  emac);
  const requestInfo = {
  controller,
  reason: `${emac},${cmd} timeout, ${dev.ipv4}`}
  try {
     // document.getElementById(`operate${dev.mac}state`).innerHTML= "🕑"
   const res = await fetch(`http://${dev.ipv4}/set.cmd?user=${username}&pass=${password}&cmd=${cmd}&tag=${emac}`,{ signal: controller.signal });
   res.msg = await res.text();
  if(res.status == 200 && !res.msg.includes("Timeout") && !res.msg.includes("UnAuthorization") ) { 
    devicelist[index].httpstatus= 1;
    return true  }
  if(res.status == 401){  console.log(res); 
      devicelist[index].httpstatus= 0;
    return false}
  console.log("not 200,not 401", res);
  return
  } catch (e) {
    if(e.message.includes("tag="))
    {
    errmac= e.message.split("tag=")[1].substring(0,17)
    consolelog("Login error", e);
      devicelist[index].httpstatus= 0;
    return false;
  }}
  consolelog("clear timeoutID",timeoutId , res)
    clearTimeout(timeoutId);
}


