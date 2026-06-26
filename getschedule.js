/**
 * getschedule.js
 * Fetches and parses Schedule + Ping data for all device families.
 *
 * Device routing by MAC prefix:
 *   00-32-5*   → ESP32 / IPS series   (HTTP: ping.html, set.cmd?cmd=getschedule)
 *   00-76-55 / 00-76-56 / 00-76-A*
 *              → OPWRT/ATS9820 series (HTTP: luci Ping page + goform/getschedule11)
 *   00-76-*    → 7620/9820MT series   (HTTP: cgi-bin/ExportSettings.sh)
 *   Internet (cmode != 'LAN')
 *              → MQTT: publish getschedule / getping → parse ACK response
 *
 * Public API:
 *   fetchScheduleAndPing(device)          — auto-detect LAN vs Internet
 *   parseScheduleResponse(device, html)   — re-parse stored HTML (for debugging)
 *   parsePingResponse(device, html)       — re-parse stored HTML (for debugging)
 *
 * Results are stored in device.schedules, device.schedulesT, device.ping_address,
 * device.ping_config, device.ping_timeX, device.ping_lanrule
 * and written to db immediately.
 *
 * All steps emit consolelog messages for debugging.
 */

(function () {
  'use strict';

  // ── MAC prefix helpers ──────────────────────────────────────────────────
  function macUC(mac)  { return mac.toUpperCase().replace(/:/g, '-'); }
  function is32(mac)   { return macUC(mac).startsWith('00-32-'); }
  function is9855(mac) { const m = macUC(mac); return m.startsWith('00-76-55') || m.startsWith('00-76-56') || m.startsWith('00-76-A'); }
  function is7620(mac) { return macUC(mac).startsWith('00-76-') && !is9855(mac); }
  function isATS(mac)  { return macUC(mac).startsWith('00-76-A'); }

  // ── MAC formatted as 12-char uppercase (for MQTT topics) ───────────────
  function macS(mac)   { return mac.replace(/-/g, '').toUpperCase(); }

  // ── save to devicelist + db ─────────────────────────────────────────────
  function saveDevice(dev) {
    const idx = devicelist.findIndex(d => d.mac === dev.mac);
    if (idx !== -1) { devicelist[idx] = dev; }
    if (typeof db !== 'undefined') { db.data.devices = devicelist; db.write(); }
    consolelog('[getschedule] saved to db:', dev.mac);
  }

  /* ════════════════════════════════════════════════════════════════════════
     PUBLIC: main entry point
  ════════════════════════════════════════════════════════════════════════ */
  window.fetchScheduleAndPing = async function (dev) {
    if (!dev) return;
    const mac = dev.mac;
    consolelog('[fetchScheduleAndPing] mac:', mac, 'cmode:', dev.cmode);

    // _mqttForceMode: debug flag set from device option popup (🧪 MQTT button)
    // Forces MQTT path even when LAN is reachable, so MQTT parsing can be tested.
    const forceMQTT = !!window._mqttForceMode;
    if (dev.cmode !== 'LAN' || forceMQTT) {
      consolelog('[fetchScheduleAndPing] → MQTT path' + (forceMQTT && dev.cmode==='LAN' ? ' (forced for debug)' : ''));
      fetchViaMQTT(dev);
    } else {
      consolelog('[fetchScheduleAndPing] → HTTP/LAN path');
      await fetchViaHTTP(dev);
    }
  };

  /* ════════════════════════════════════════════════════════════════════════
     MQTT PATH
     Publishes getschedule + getping commands.
     Responses arrive in the existing mqttclient.on('message') handler.
     We hook a one-shot listener on window._mqttScheduleHandler.
  ════════════════════════════════════════════════════════════════════════ */
  function fetchViaMQTT(dev) {
    const mac = dev.mac;
    const ms  = macS(mac);

    if (typeof publishmqtt !== 'function') {
      consolelog('[MQTT] publishmqtt not available');
      return;
    }

    consolelog('[MQTT] publishing getschedule + getping for', ms);
    publishmqtt(ms, dev.username || 'admin', dev.password || '12345678', 'getschedule', 'getschedule');
    publishmqtt(ms, dev.username || 'admin', dev.password || '12345678', 'getping',     'getping');

    // Register a handler for the ACK — this is called by the existing MQTT
    // message router in devicelist.js when topic contains /cmd_ack/
    window._pendingScheduleMQTT = window._pendingScheduleMQTT || {};
    window._pendingScheduleMQTT[mac] = {
      dev,
      gotSchedule: false,
      gotPing:     false,
    };
  }

  // Called by MQTT message handler when ACKgetschedule / ACKgetping arrives.
  // Insert this call in your existing MQTT onCNTresponse handler.
  window.handleMQTTScheduleAck = function (mac, topic, message) {
    const pending = window._pendingScheduleMQTT && window._pendingScheduleMQTT[mac];
    if (!pending) return;
    const dev = pending.dev;

    consolelog('[MQTT ACK] mac:', mac, 'topic:', topic, 'msg (first 120):', message.substring(0, 120));

    if (topic.includes('getschedule') || message.includes('cmd=getschedule')) {
      consolelog('[MQTT] parsing getschedule response');
      const ok = parseMQTTSchedule(dev, message);
      pending.gotSchedule = true;
      if (!ok) consolelog('[MQTT] ⚠ getschedule parse returned warning — check raw above');
    }

    if (topic.includes('getping') || message.includes('cmd=getping')) {
      consolelog('[MQTT] parsing getping response');
      const ok = parseMQTTping(dev, message, mac);
      pending.gotPing = true;
      if (!ok) consolelog('[MQTT] ⚠ getping parse returned warning — check raw above');
    }

    if (pending.gotSchedule && pending.gotPing) {
      saveDevice(dev);
      delete window._pendingScheduleMQTT[mac];
      consolelog('[MQTT] ✅ both schedule and ping done for', mac);
    }
  };

  /* ────────────────────────────────────────────────────────────────────────
     MQTT getschedule parse
     Raw response (from CNTclass.swift onCNTresponse handler):
       Lines of pairs:
         sch0=<scheduleString>
         sch0t=<cycleTimeString>
         sch1=...
         sch1t=...
         ...
     device.schedules = "#sch0#sch1#..."   (# separated)
     device.schedulesT = "#sch0t#sch1t#..."
  ──────────────────────────────────────────────────────────────────────── */
  function parseMQTTSchedule(dev, raw) {
    consolelog('[parseMQTTSchedule] raw length:', raw.length);
    consolelog('[parseMQTTSchedule] raw:', raw.substring(0, 300));

    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    consolelog('[parseMQTTSchedule] line count:', lines.length);

    // Find pairs: even lines are sch0=, odd lines are sch0t=
    const tot = Math.floor((lines.length - 1) / 2);
    if (tot < 1) {
      consolelog('[parseMQTTSchedule] ⚠ no schedule lines found. Raw lines:', lines.slice(0, 10));
      return false;
    }

    let schedules  = '';
    let schedulesT = '';
    for (let i = 0; i < tot; i++) {
      const schLine  = lines[i * 2 + 1] || '';
      const schtLine = lines[i * 2 + 2] || '';
      // Strip the key prefix "schN=" → value
      const schVal  = schLine.split(`sch${i}=`).pop()  || schLine;
      const schtVal = schtLine.split(`sch${i}t=`).pop() || schtLine;
      schedules  += '#' + schVal;
      schedulesT += '#' + schtVal;
      consolelog(`[parseMQTTSchedule] sch${i}=`, schVal, `| sch${i}t=`, schtVal);
    }

    dev.schedules  = schedules;
    dev.schedulesT = schedulesT;
    consolelog('[parseMQTTSchedule] ✅ schedules:', schedules.substring(0, 120));
    consolelog('[parseMQTTSchedule] ✅ schedulesT:', schedulesT.substring(0, 120));
    return true;
  }

  /* ────────────────────────────────────────────────────────────────────────
     MQTT getping parse (matches InformationView.swift onCNTresponse getping block)
     Two sub-formats depending on MAC:
       OPT (00-76-55/56/A4/A5): 3 lines per rule: config, address, lanrule
       NON-OPT (others):         2 lines per rule: config, address
     First data line: ping_time=<value>
  ──────────────────────────────────────────────────────────────────────── */
  function parseMQTTping(dev, raw, mac) {
    consolelog('[parseMQTTPing] raw length:', raw.length);
    consolelog('[parseMQTTPing] raw:', raw.substring(0, 300));

    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    consolelog('[parseMQTTPing] line count:', lines.length);

    const tot = lines.length - 2;
    if (tot < 1) {
      consolelog('[parseMQTTPing] ⚠ too few lines:', lines);
      return false;
    }

    // Parse ping_time from line[1]
    const timeLine = lines[1] || '';
    const ping_timeX = timeLine.split('ping_time=').pop() || timeLine;
    dev.ping_timeX = ping_timeX;
    consolelog('[parseMQTTPing] ping_timeX:', ping_timeX);

    // Determine if this device uses lanrule (3 lines per entry)
    const ms6 = macS(mac).substring(0, 6);
    const opt  = ['007656','0076A4','0076A5','007656'].includes(ms6);
    consolelog('[parseMQTTPing] opt (has lanrule):', opt);

    let ping_address = '';
    let ping_config  = '';
    let ping_lanrule = '';

    if (opt) {
      const tots = Math.floor(tot / 3);
      consolelog('[parseMQTTPing] opt mode, entries:', tots);
      for (let i = 1; i <= tots; i++) {
        const cfgLine  = lines[i * 3 - 1] || '';
        const addrLine = lines[i * 3]     || '';
        const lrLine   = lines[i * 3 + 1] || '';
        const cfg  = cfgLine.split(`config${i}=`).pop()  || cfgLine;
        const addr = addrLine.split(`address${i}=`).pop() || addrLine;
        const lr   = lrLine.split(`lanrule${i}=`).pop()  || lrLine;
        ping_config  += cfg  + '#';
        ping_address += addr + '#';
        ping_lanrule += lr   + '#';
        consolelog(`[parseMQTTPing] rule${i}: cfg=${cfg} addr=${addr} lr=${lr}`);
      }
      dev.ping_lanrule = ping_lanrule;
    } else {
      const tots = Math.floor(tot / 2);
      consolelog('[parseMQTTPing] standard mode, entries:', tots);
      for (let i = 1; i <= tots; i++) {
        const cfgLine  = lines[i * 2]     || '';
        const addrLine = lines[i * 2 + 1] || '';
        const cfg  = cfgLine.split(`config${i}=`).pop()  || cfgLine;
        const addr = addrLine.split(`address${i}=`).pop() || addrLine;
        ping_config  += cfg  + '#';
        ping_address += addr + '#';
        consolelog(`[parseMQTTPing] rule${i}: cfg=${cfg} addr=${addr}`);
      }
    }

    dev.ping_config  = ping_config;
    dev.ping_address = ping_address;
    consolelog('[parseMQTTPing] ✅ ping_config:', ping_config.substring(0, 120));
    consolelog('[parseMQTTPing] ✅ ping_address:', ping_address.substring(0, 120));
    consolelog('[parseMQTTPing] ✅ ping_lanrule:', ping_lanrule.substring(0, 120));
    return true;
  }

  /* ════════════════════════════════════════════════════════════════════════
     HTTP PATH  — fetch with node-fetch / existing httprequest pattern
  ════════════════════════════════════════════════════════════════════════ */
  async function fetchViaHTTP(dev) {
    const mac  = dev.mac;
    const url  = dev.ipv4 || '';
    const port = dev.lanPort || '80';
    const base = `http://${url}:${port}`;
    const user = dev.username || 'admin';
    const pass = dev.password || '12345678';
    const auth = 'Basic ' + btoa(`${user}:${pass}`);

    consolelog('[HTTP] base URL:', base, '| mac:', mac);

    if (is32(mac)) {
      await http32(dev, base, auth, mac);
    } else if (is9855(mac)) {
      await http9855(dev, base, auth, mac, user, pass);
    } else if (is7620(mac)) {
      await http7620(dev, base, auth, mac, user, pass);
    } else {
      consolelog('[HTTP] ⚠ unknown MAC prefix — no HTTP handler for:', mac);
    }
  }

  // ── Helper: generic HTTP GET / POST ─────────────────────────────────────
  async function httpGet(url, auth, timeout = 8000) {
    consolelog('[httpGet]', url);
    const ctrl = new AbortController();
    const tid  = setTimeout(() => ctrl.abort(), timeout);
    try {
      const resp = await fetch(url, {
        signal: ctrl.signal,
        headers: { Authorization: auth },
      });
      clearTimeout(tid);
      consolelog('[httpGet] status:', resp.status, url);
      return await resp.text();
    } catch (e) {
      clearTimeout(tid);
      consolelog('[httpGet] ❌ error:', e.message, url);
      return null;
    }
  }

  async function httpPost(url, body, auth, timeout = 8000) {
    consolelog('[httpPost]', url, '| body:', body.substring(0, 80));
    const ctrl = new AbortController();
    const tid  = setTimeout(() => ctrl.abort(), timeout);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          Authorization: auth,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      });
      clearTimeout(tid);
      consolelog('[httpPost] status:', resp.status, url);
      return await resp.text();
    } catch (e) {
      clearTimeout(tid);
      consolelog('[httpPost] ❌ error:', e.message, url);
      return null;
    }
  }

  /* ────────────────────────────────────────────────────────────────────────
     00-32-5* (ESP32 / IPS series)
     Schedule: GET set.cmd?cmd=getschedule  (token auth)
     Ping:     GET ping.html?AuthToken=...
     Uses getoken() from adddevice.js / existing util
  ──────────────────────────────────────────────────────────────────────── */
  async function http32(dev, base, auth, mac) {
    const token = (typeof getoken === 'function')
      ? getoken(dev.username || 'admin', dev.password || '12345678')
      : '';
    consolelog('[http32] token:', token ? token.substring(0, 10) + '…' : '(none)');

    // ── Schedule ───────────────────────────────────────────────────────────
    const schUrl = `${base}/set.cmd?cmd=getschedule${token ? '&AuthToken=' + token : ''}`;
    const schHTML = await httpGet(schUrl, auth);
    consolelog('[http32] schedule raw (first 200):', schHTML ? schHTML.substring(0, 200) : 'null');
    if (schHTML) {
      const ok = parse32schedule(dev, schHTML, mac);
      consolelog('[http32] schedule parse:', ok ? '✅' : '⚠');
    }

    // ── Ping ───────────────────────────────────────────────────────────────
    const pingUrl = `${base}/ping.html${token ? '?AuthToken=' + token : ''}`;
    const pingHTML = await httpGet(pingUrl, auth);
    consolelog('[http32] ping raw (first 200):', pingHTML ? pingHTML.substring(0, 200) : 'null');
    if (pingHTML) {
      const ok = parse32ping(dev, pingHTML, mac);
      consolelog('[http32] ping parse:', ok ? '✅' : '⚠');
    }

    saveDevice(dev);
  }

  // Schedule parse for 00-32-5*
  // From InformationView.swift parse96schedule:
  //   <script> block → look for ping_timeX, schedule[N], schedule[N]t
  function parse32schedule(dev, html, mac) {
    consolelog('[parse32schedule]');
    if (html.includes('IP9258E Login')) {
      consolelog('[parse32schedule] ⚠ auth required');
      return false;
    }
    const s1 = html.split('<script>');
    if (s1.length < 2) { consolelog('[parse32schedule] ⚠ no <script> block'); return false; }
    const s2 = s1[1].split('function buildDOC()')[0];

    const ping_timeX = extractBetween(s2, "ping_timeX='", "';") || '';
    dev.ping_timeX = ping_timeX + (ping_timeX ? ';' : '');
    consolelog('[parse32schedule] ping_timeX:', dev.ping_timeX);

    // Detect number of schedule slots (0..N)
    let schedules  = '';
    let schedulesT = '';
    for (let i = 0; i < 32; i++) {
      const val  = extractBetween(s2, `schedule[${i}]='`, "';");
      const valt = extractBetween(s2, `schedule[${i}]t='`, "';");
      if (val === null) break;
      schedules  += (val  || '') + '#';
      schedulesT += (valt || '') + '#';
      consolelog(`[parse32schedule] [${i}] val=${val} | valt=${valt}`);
    }
    dev.schedules  = schedules;
    dev.schedulesT = schedulesT;
    consolelog('[parse32schedule] ✅ schedules count:', schedules.split('#').length - 1);
    return true;
  }

  // Ping parse for 00-32-5*
  // From InformationView.swift parse96ping:
  //   00-32-58 → num=3 (indices 0..3), others → num=0 (index 0 only)
  //   ping_address[N]='...' ping_config[N]=' ...'  ping_timeX='...'
  function parse32ping(dev, html, mac) {
    consolelog('[parse32ping]');
    if (html.includes('IP9258E Login')) {
      consolelog('[parse32ping] ⚠ auth required');
      return false;
    }
    const s1 = html.split('<script>');
    if (s1.length < 2) { consolelog('[parse32ping] ⚠ no <script> block'); return false; }
    const s2 = s1[1].split('function buildDOC()')[0];

    const num = macUC(mac).startsWith('00-32-58') ? 3 : 0;
    consolelog('[parse32ping] mac prefix → num rules:', num + 1);

    const ping_timeX = extractBetween(s2, "ping_timeX='", "';") || '';
    dev.ping_timeX = ping_timeX + ';';
    consolelog('[parse32ping] ping_timeX:', dev.ping_timeX);

    let ping_address = '';
    let ping_config  = '';
    for (let i = 0; i <= num; i++) {
      const addr = extractBetween(s2, `ping_address[${i}]='`, "';") || '';
      const cfg  = extractBetween(s2, `ping_config[${i}]= '`,  "';") || '';
      ping_address += addr + ';';
      ping_config  += cfg  + ';';
      consolelog(`[parse32ping] [${i}] addr=${addr} | cfg=${cfg}`);
    }
    dev.ping_address = ping_address;
    dev.ping_config  = ping_config;
    consolelog('[parse32ping] ✅');
    return true;
  }

  /* ────────────────────────────────────────────────────────────────────────
     00-76-55 / 00-76-56 / 00-76-A* (OPWRT/ATS/9820 series)
     Schedule: GET goform/getschedule11?user=&pass=
     Ping:     POST cgi-bin/luci/admin/powercontrol/Ping
  ──────────────────────────────────────────────────────────────────────── */
  async function http9855(dev, base, auth, mac, user, pass) {
    // ── Schedule ───────────────────────────────────────────────────────────
    const schUrl  = `${base}/goform/getschedule11?user=${user}&pass=${pass}`;
    const schHTML = await httpGet(schUrl, auth);
    consolelog('[http9855] schedule raw (first 300):', schHTML ? schHTML.substring(0, 300) : 'null');
    if (schHTML) {
      const ok = parse9855schedule(dev, schHTML);
      consolelog('[http9855] schedule parse:', ok ? '✅' : '⚠');
    }

    // ── Ping ───────────────────────────────────────────────────────────────
    const pingBody = `luci_username=${user}&luci_password=${pass}`;
    const pingURL  = `${base}/cgi-bin/luci/admin/powercontrol/Ping`;
    const pingHTML = await httpPost(pingURL, pingBody, auth);
    consolelog('[http9855] ping raw (first 300):', pingHTML ? pingHTML.substring(0, 300) : 'null');
    if (pingHTML) {
      const ok = parse9855ping(dev, pingHTML);
      consolelog('[http9855] ping parse:', ok ? '✅' : '⚠');
    }

    saveDevice(dev);
  }

  // Schedule parse for 00-76-55/56/A*
  // From InformationView.swift parse9855schedule:
  //   Between <!--CGI-DATABEG--> and <!--CGI-DATAEND-->
  //   Lines: schedule0=<val>, schedule0t=<val>, schedule1=...
  function parse9855schedule(dev, html) {
    consolelog('[parse9855schedule]');
    if (html.includes('UnAuthorization')) {
      consolelog('[parse9855schedule] ⚠ auth required');
      return false;
    }
    if (!html.includes('<!--CGI-DATABEG-->')) {
      consolelog('[parse9855schedule] ⚠ no CGI-DATABEG marker. First 200:', html.substring(0, 200));
      return false;
    }
    const s1 = html.split('<!--CGI-DATABEG-->')[1].split('<!--CGI-DATAEND-->')[0]
      .trim().replace(/,/g, '');
    const lines = s1.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    consolelog('[parse9855schedule] data lines:', lines.length);

    let scheduleX  = '';
    let scheduleXt = '';
    const numSlots = Math.min(Math.floor(lines.length / 2), 30);
    for (let i = 0; i < numSlots; i++) {
      const sv  = (lines[i * 2]     || '').replace(`schedule${i}=`,  '');
      const svt = (lines[i * 2 + 1] || '').replace(`schedule${i}t=`, '');
      scheduleX  += sv  + '#';
      scheduleXt += svt + '#';
      consolelog(`[parse9855schedule] [${i}] val=${sv} | t=${svt}`);
    }
    dev.schedules  = scheduleX;
    dev.schedulesT = scheduleXt;
    consolelog('[parse9855schedule] ✅ slots:', numSlots);
    return true;
  }

  // Ping parse for 00-76-55/56/A*
  // From InformationView.swift parse9855ping:
  //   var Pname = '...' then ping_timeX='...', ping_address[N]=('...'), ping_config[N]= '...'
  function parse9855ping(dev, html) {
    consolelog('[parse9855ping]');
    const s1 = html.split("var Pname = '");
    if (s1.length < 2) {
      consolelog('[parse9855ping] ⚠ no Pname marker. First 200:', html.substring(0, 200));
      return false;
    }
    const info1 = s1[1];

    const arPName   = extractBetween(info1, '', "'") || '';
    const ping_timeX = extractBetween(info1, "ping_timeX='", "'") || '';
    dev.arPName  = arPName;
    dev.ping_timeX = ping_timeX;
    consolelog('[parse9855ping] arPName:', arPName, '| ping_timeX:', ping_timeX);

    let ping_address = '';
    let ping_config  = '';
    for (let i = 1; i <= 8; i++) {
      // Note: Swift uses ping_address[N]=(' pattern
      const addr = extractBetween(info1, `ping_address[${i}]=('`, "')") || '';
      const cfg  = extractBetween(info1, `ping_config[${i}]= '`,  "'"  ) || '';
      ping_address += addr + '@';
      ping_config  += cfg  + ';';
      consolelog(`[parse9855ping] [${i}] addr=${addr} | cfg=${cfg}`);
    }
    dev.ping_address = ping_address;
    dev.ping_config  = ping_config;
    consolelog('[parse9855ping] ✅');
    return true;
  }

  /* ────────────────────────────────────────────────────────────────────────
     00-76-* (7620/9820MT, non-OPWRT)
     Schedule + Ping + everything: POST cgi-bin/ExportSettings.sh
  ──────────────────────────────────────────────────────────────────────── */
  async function http7620(dev, base, auth, mac, user, pass) {
    const url  = `${base}/cgi-bin/ExportSettings.sh`;
    const html = await httpPost(url, 'Export=Apply', auth);
    consolelog('[http7620] ExportSettings raw (first 300):', html ? html.substring(0, 300) : 'null');
    if (html) {
      const ok = parse7620settings(dev, html);
      consolelog('[http7620] parse:', ok ? '✅' : '⚠');
    }
    saveDevice(dev);
  }

  // ExportSettings.sh parse for 00-76-* (non-OPWRT)
  // From InformationView.swift parse98information:
  //   Key=value\n format, no separators
  function parse7620settings(dev, info) {
    consolelog('[parse7620settings]');
    if (!info.includes('#The following line must not be removed.')) {
      consolelog('[parse7620settings] ⚠ sentinel not found. First 200:', info.substring(0, 200));
      return false;
    }

    // ── Schedule (30 slots) ────────────────────────────────────────────────
    let schedule  = '';
    let schedulet = '';
    for (let i = 0; i < 30; i++) {
      const sv  = extractLine(info, `schedule${i}=`);
      const svt = extractLine(info, `schedule${i}t=`);
      if (sv === null) { consolelog('[parse7620settings] schedule slots found:', i); break; }
      schedule  += sv  + '#';
      schedulet += svt + '#';
    }
    dev.schedules  = schedule;
    dev.schedulesT = schedulet;
    consolelog('[parse7620settings] schedules:', schedule.substring(0, 120));

    // ── Ping (8 rules) ─────────────────────────────────────────────────────
    const ping_timeX = extractLine(info, 'ping_time=') || '';
    dev.ping_timeX = ping_timeX;
    consolelog('[parse7620settings] ping_timeX:', ping_timeX);

    let ping_address = '';
    let ping_config  = '';
    for (let i = 1; i <= 8; i++) {
      const addr = extractLine(info, `ping${i}_address=`) || '';
      const cfg  = extractLine(info, `ping${i}_config=`)  || '';
      ping_address += addr + '#';
      ping_config  += cfg  + '#';
      consolelog(`[parse7620settings] ping[${i}] addr=${addr} | cfg=${cfg}`);
    }
    dev.ping_address = ping_address;
    dev.ping_config  = ping_config;

    // ── Outlet names (for reference) ───────────────────────────────────────
    const arPName = extractLine(info, 'pname_PX=') || '';
    if (arPName) { dev.arPName = arPName; consolelog('[parse7620settings] pname:', arPName); }

    consolelog('[parse7620settings] ✅');
    return true;
  }

  /* ════════════════════════════════════════════════════════════════════════
     PUBLIC: set schedule (LAN HTTP or MQTT)
     command string format:
       setschedule&schedule=<scheduleStr>&cycle_time=<cycleStr>
  ════════════════════════════════════════════════════════════════════════ */
  window.setScheduleCommand = async function (dev, scheduleStr, cycleStr) {
    const cmd = `setschedule&schedule=${scheduleStr}&cycle_time=${cycleStr}`;
    consolelog('[setSchedule] cmd:', cmd, 'cmode:', dev.cmode);
    if (dev.cmode !== 'LAN') {
      const ms = macS(dev.mac);
      if (typeof publishmqtt === 'function') {
        publishmqtt(ms, dev.username || 'admin', dev.password || '12345678', cmd, 'setschedule');
        consolelog('[setSchedule] MQTT published');
      }
    } else {
      const base = `http://${dev.ipv4}:${dev.lanPort || 80}`;
      const auth = 'Basic ' + btoa(`${dev.username}:${dev.password}`);
      let url;
      if (is32(dev.mac)) {
        url = `${base}/set.cmd?cmd=${cmd}&user=${dev.username}&pass=${dev.password}`;
        consolelog('[setSchedule] GET', url);
        const r = await httpGet(url, auth);
        consolelog('[setSchedule] response:', (r || '').substring(0, 80));
      } else {
        url = `${base}/set.cmd?user=${dev.username}&pass=${dev.password}&cmd=${cmd}`;
        consolelog('[setSchedule] GET', url);
        const r = await httpGet(url, auth);
        consolelog('[setSchedule] response:', (r || '').substring(0, 80));
      }
    }
  };

  /* ════════════════════════════════════════════════════════════════════════
     PUBLIC: set ping rule (LAN HTTP or MQTT)
  ════════════════════════════════════════════════════════════════════════ */
  window.setPingCommand = async function (dev, pingCmd) {
    consolelog('[setPing] cmd:', pingCmd, 'cmode:', dev.cmode);
    if (dev.cmode !== 'LAN') {
      const ms = macS(dev.mac);
      if (typeof publishmqtt === 'function') {
        publishmqtt(ms, dev.username || 'admin', dev.password || '12345678', pingCmd, 'setping');
        consolelog('[setPing] MQTT published');
      }
    } else {
      const base = `http://${dev.ipv4}:${dev.lanPort || 80}`;
      const auth = 'Basic ' + btoa(`${dev.username}:${dev.password}`);
      const url  = `${base}/set.cmd?user=${dev.username}&pass=${dev.password}&cmd=${pingCmd}`;
      consolelog('[setPing] GET', url);
      const r = await httpGet(url, auth);
      consolelog('[setPing] response:', (r || '').substring(0, 80));
    }
  };

  /* ════════════════════════════════════════════════════════════════════════
     UTILITY
  ════════════════════════════════════════════════════════════════════════ */

  // Extract value between two delimiters (returns null if not found)
  function extractBetween(str, start, end) {
    const si = str.indexOf(start);
    if (si === -1) return null;
    const after = str.substring(si + start.length);
    const ei    = after.indexOf(end);
    if (ei === -1) return null;
    return after.substring(0, ei);
  }

  // Extract the rest of a line after "key=" (returns null if key not found)
  function extractLine(str, key) {
    const si = str.indexOf(key);
    if (si === -1) return null;
    const after = str.substring(si + key.length);
    return after.split('\n')[0].trim();
  }

})();
