/**
 * pingview.js
 * Ping Watch view for IPC Electron app.
 *
 * MAC routing rules:
 *   "00-32"                → Ping32   (IPS series: 4 independent ping rules,
 *                                       each with enable/IP/failNum/delaySec/outletActions)
 *   "00-76-A" | "00-76-5" → Ping76A5 (OPWRT/ATS9820: up to 8 rules, Single/OR/AND mode,
 *                                       per-port enable checkbox + action + sec)
 *   "00-76" (other)        → Ping7620 (IP Power 9820MT: up to 8 rules, same logic as 76A5
 *                                       but slightly different field layout)
 *
 * Usage:
 *   openPingView(device)    // called from device-info button in devicelist table
 *   closePingView()
 *
 * Data model is explained in the pingview_integration.md companion file.
 * Save/delete events are emitted as CustomEvents on document:
 *   "pingSave"   → { type, device, global, rules }
 *   "pingDelete" → { type, device, ruleIdx }
 */

(function () {
  'use strict';

  /* ─────────────────────────────────────────────────────────────
     MAC prefix routing
  ───────────────────────────────────────────────────────────── */
  function getPingType(mac) {
    if (!mac) return null;
    const m = mac.toUpperCase().replace(/:/g, '-');
    if (m.startsWith('00-32'))  return 'ping32';
    if (m.startsWith('00-76-A') || m.startsWith('00-76-5')) return 'ping76A5';
    if (m.startsWith('00-76')) return 'ping7620';
    return null;
  }

  /* ─────────────────────────────────────────────────────────────
     Modal shell (shared)
  ───────────────────────────────────────────────────────────── */
  function ensureModal() {
    let overlay = document.getElementById('pingOverlay');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'pingOverlay';
    overlay.style.cssText = `
      position:fixed;inset:0;z-index:9100;
      background:rgba(0,0,0,.58);
      display:flex;align-items:center;justify-content:center;
    `;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closePingView();
    });

    const modal = document.createElement('div');
    modal.id = 'pingModal';
    modal.style.cssText = `
      background:#1e1e2e;color:#cdd6f4;
      border-radius:10px;box-shadow:0 8px 40px #000a;
      width:min(960px,96vw);max-height:90vh;
      display:flex;flex-direction:column;overflow:hidden;
      font-family:'Segoe UI',sans-serif;font-size:14px;
    `;

    const header = document.createElement('div');
    header.style.cssText = `
      display:flex;align-items:center;justify-content:space-between;
      padding:12px 18px;background:#313244;flex-shrink:0;
    `;
    header.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;">
        <span style="font-size:18px;">📡</span>
        <span id="pingTitle" style="font-weight:600;font-size:15px;">Ping Watch</span>
        <span id="pingBadge" style="font-size:11px;padding:2px 8px;border-radius:99px;
          background:#45475a;color:#89dceb;"></span>
      </div>
      <button id="pingClose" style="background:none;border:none;color:#f38ba8;
        font-size:20px;cursor:pointer;line-height:1;">✕</button>
    `;

    const body = document.createElement('div');
    body.id = 'pingBody';
    body.style.cssText = `flex:1;overflow-y:auto;padding:18px;`;

    modal.appendChild(header);
    modal.appendChild(body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    document.getElementById('pingClose').addEventListener('click', closePingView);
    return overlay;
  }

  /* ─────────────────────────────────────────────────────────────
     Public API
  ───────────────────────────────────────────────────────────── */
  window.openPingView = function (device) {
    if (!device) return;
    const type = getPingType(device.mac);
    if (!type) {
      alert('Ping Watch not supported for MAC prefix: ' + device.mac);
      return;
    }

    const overlay = ensureModal();
    overlay.style.display = 'flex';

    document.getElementById('pingTitle').textContent =
      (device.name || device.ip || 'Device') + ' — Ping Watch';

    const badgeMap = {
      ping32:   'IPS Series',
      ping7620: 'IP POWER 9820MT',
      ping76A5: 'ATS/OPWRT Series',
    };
    document.getElementById('pingBadge').textContent = badgeMap[type];

    const body = document.getElementById('pingBody');
    body.innerHTML = '';

    if (type === 'ping32')   renderPing32(body, device);
    if (type === 'ping7620') renderPing7620(body, device);
    if (type === 'ping76A5') renderPing76A5(body, device);
  };

  window.closePingView = function () {
    const ov = document.getElementById('pingOverlay');
    if (ov) ov.style.display = 'none';
  };

  /* ═══════════════════════════════════════════════════════════
     CSS (injected once)
  ═══════════════════════════════════════════════════════════ */
  let pingCSSInjected = false;
  function injectPingCSS() {
    if (pingCSSInjected) return;
    pingCSSInjected = true;
    const s = document.createElement('style');
    s.textContent = `
      /* ── pingview shared ── */
      .pv-section { margin-bottom:20px; }
      .pv-section-title {
        font-size:12px;font-weight:600;text-transform:uppercase;
        letter-spacing:.06em;color:#89dceb;margin-bottom:8px;
      }

      /* Global settings panel */
      .pv-global {
        background:#11111b;border-radius:10px;padding:14px 16px;
        border:1.5px solid #313244;margin-bottom:18px;
        display:grid;gap:10px 20px;
        grid-template-columns:repeat(auto-fill,minmax(200px,1fr));
      }
      .pv-global-title {
        grid-column:1/-1;font-size:12px;font-weight:700;
        color:#a6e3a1;margin-bottom:4px;
      }
      .pv-gfield { display:flex;flex-direction:column;gap:4px; }
      .pv-label { font-size:11px;color:#a6adc8; }
      .pv-input {
        background:#181825;border:1.5px solid #45475a;border-radius:6px;
        color:#cdd6f4;padding:5px 10px;font-size:13px;
        outline:none;transition:border-color .15s;width:100%;box-sizing:border-box;
      }
      .pv-input:focus { border-color:#89dceb; }
      .pv-select {
        background:#181825;border:1.5px solid #45475a;border-radius:6px;
        color:#cdd6f4;padding:5px 8px;font-size:12px;outline:none;
      }
      .pv-gsave {
        grid-column:1/-1;
        padding:7px 18px;border-radius:7px;border:none;cursor:pointer;
        font-size:13px;font-weight:600;background:#a6e3a1;color:#1e1e2e;
        width:fit-content;
      }
      .pv-gsave:hover { opacity:.85; }

      /* Rule list */
      .pv-rule-list { display:flex;flex-direction:column;gap:6px; }
      .pv-rule-row {
        display:grid;gap:8px;align-items:center;
        background:#313244;border-radius:8px;padding:10px 14px;
        cursor:pointer;transition:background .15s;border:1.5px solid transparent;
      }
      .pv-rule-row:hover { background:#45475a; }
      .pv-rule-row.active { border-color:#89dceb;background:#1c2a3a; }
      .pv-rule-num { font-weight:700;color:#89dceb;font-size:13px;min-width:24px; }
      .pv-rule-status {
        font-size:11px;padding:2px 7px;border-radius:99px;
        background:#45475a;color:#a6adc8;white-space:nowrap;
      }
      .pv-rule-status.on { background:#1f3a26;color:#a6e3a1; }
      .pv-rule-ip { color:#89b4fa;font-size:13px;font-weight:600; }
      .pv-rule-mode { font-size:11px;color:#a6adc8; }
      .pv-rule-fail { font-size:11px;color:#f9e2af; }
      .pv-port-pills { display:flex;gap:4px;flex-wrap:wrap; }
      .pv-port-pill {
        font-size:10px;padding:2px 6px;border-radius:6px;
        background:#181825;color:#6c7086;border:1px solid #313244;
      }
      .pv-port-pill.on   { background:#1f3a26;color:#a6e3a1;border-color:#40694a; }
      .pv-port-pill.off  { background:#3a1f1f;color:#f38ba8;border-color:#694040; }
      .pv-port-pill.cycle{ background:#2d2a1f;color:#f9e2af;border-color:#6a5a30; }
      .pv-port-pill.reboot { background:#2d1f3a;color:#cba6f7;border-color:#5a4069; }
      .pv-port-pill.wol  { background:#1f2d3a;color:#89b4fa;border-color:#304969; }
      .pv-port-pill.none { background:#1e1e2e;color:#45475a;border-color:#313244; }

      /* Edit panel */
      .pv-edit-panel {
        background:#11111b;border-radius:10px;padding:16px;
        border:1.5px solid #313244;margin-top:10px;
      }
      .pv-edit-title { font-size:13px;font-weight:700;color:#89dceb;margin-bottom:12px; }
      .pv-field { margin-bottom:12px; }
      .pv-radio-group { display:flex;gap:16px;flex-wrap:wrap; }
      .pv-radio-group label { display:flex;align-items:center;gap:5px;cursor:pointer;color:#cdd6f4; }

      /* Mode tabs (Single / OR / AND) */
      .pv-mode-tabs { display:flex;gap:6px;margin-bottom:10px; }
      .pv-mode-tab {
        padding:5px 16px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;
        background:#313244;color:#a6adc8;border:1.5px solid #45475a;user-select:none;
        transition:all .15s;
      }
      .pv-mode-tab.sel { background:#1c2a3a;color:#89dceb;border-color:#89dceb; }

      /* IP address rows */
      .pv-ip-row { display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap; }
      .pv-ip-row .pv-input { max-width:200px; }
      .pv-ip-label { font-size:12px;color:#a6adc8;white-space:nowrap;min-width:80px; }
      .pv-fail-input { width:60px; }

      /* Outlet action grid */
      .pv-outlet-grid {
        display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;
        margin-top:6px;
      }
      .pv-outlet-card {
        background:#181825;border-radius:8px;padding:10px 12px;
        border:1.5px solid #313244;
      }
      .pv-outlet-name {
        font-size:11px;color:#89dceb;margin-bottom:6px;font-weight:600;
        display:flex;align-items:center;gap:6px;
      }
      .pv-sec-row { display:flex;align-items:center;gap:4px;margin-top:5px; }

      /* 32-style enable toggle */
      .pv-toggle { position:relative;width:36px;height:20px;cursor:pointer;flex-shrink:0; }
      .pv-toggle input { display:none; }
      .pv-slider {
        position:absolute;inset:0;border-radius:10px;background:#45475a;
        transition:background .2s;
      }
      .pv-slider:before {
        content:'';position:absolute;width:14px;height:14px;border-radius:50%;
        background:#fff;top:3px;left:3px;transition:transform .2s;
      }
      .pv-toggle input:checked + .pv-slider { background:#89dceb; }
      .pv-toggle input:checked + .pv-slider:before { transform:translateX(16px); }

      /* Buttons */
      .pv-btn-row { display:flex;gap:8px;margin-top:14px;justify-content:flex-end; }
      .pv-btn {
        padding:7px 18px;border-radius:7px;border:none;cursor:pointer;
        font-size:13px;font-weight:600;transition:opacity .15s;
      }
      .pv-btn:hover { opacity:.85; }
      .pv-btn-save   { background:#89dceb;color:#1e1e2e; }
      .pv-btn-del    { background:#f38ba8;color:#1e1e2e; }
      .pv-btn-add    { background:#a6e3a1;color:#1e1e2e; }
      .pv-btn-cancel { background:#45475a;color:#cdd6f4; }

      /* Row layouts */
      .pv32-row  { grid-template-columns:36px 24px 80px 140px 80px 80px 1fr; }
      .pv76-row  { grid-template-columns:28px 24px 80px 1fr 80px 1fr; }

      .pv-empty { color:#45475a;font-size:13px;padding:8px 0; }

      /* LAN rule row (76A5 / 7620) */
      .pv-lan-row { display:flex;align-items:center;gap:10px;margin-top:6px;flex-wrap:wrap; }
    `;
    document.head.appendChild(s);
  }

  /* ─────────────────────────────────────────────────────────────
     Shared pill helpers
  ───────────────────────────────────────────────────────────── */
  function portPillCls(action) {
    const a = String(action).toLowerCase();
    if (a === '1' || a === 'on')   return 'on';
    if (a === '0' || a === 'off')  return 'off';
    if (a === '2' || a === 'cycle')  return 'cycle';
    if (a === '5' || a === 'relink') return 'cycle';
    if (a === '3' || a === 'wol')  return 'wol';
    if (a === '4' || a === 'sol')  return 'wol';
    if (a === '2' || a === 'reboot') return 'reboot';
    return 'none';
  }
  const portLabelMap = {
    '0':'OFF','1':'ON','2':'CYCLE','3':'WOL','4':'SOL',
    '5':'Cycle On','6':'Cycle Off','7':'WOL','8':'SOL','9':'Relink',
  };

  /* ═══════════════════════════════════════════════════════════
     PING TYPE: 00-32  (IPS series)
     ─────────────────────────────────────────────────────────
     4 independent ping rules.  Each rule has:
       • enable toggle
       • ping IP address
       • fail count (how many consecutive failures before action)
       • delay (seconds to wait before action)
       • repeat mode: Stop | Repeat (N times, 0=∞)
       • per-outlet action + delay-sec
     Global settings: job interval, repeat times, response timeout
  ═══════════════════════════════════════════════════════════ */
  function renderPing32(container, device) {
    injectPingCSS();
    const numOutlets = device.outlets || 4;
    const numRules   = 4;
    const state      = buildPing32State(device, numRules, numOutlets);

    container.innerHTML = `
      <div class="pv-section">
        <div class="pv-section-title">Global Settings</div>
        <div class="pv-global">
          <div class="pv-global-title">⚙️ Ping Global Timing</div>
          <div class="pv-gfield">
            <span class="pv-label">Job Interval (sec)</span>
            <input class="pv-input" type="number" id="p32_jobInterval"
              min="1" max="999" value="${state.global.jobInterval}">
          </div>
          <div class="pv-gfield">
            <span class="pv-label">Response Timeout (ms)</span>
            <input class="pv-input" type="number" id="p32_timeout"
              min="1" max="9999" value="${state.global.timeout}">
          </div>
          <div class="pv-gfield">
            <span class="pv-label">Retry times (0 = ∞)</span>
            <input class="pv-input" type="number" id="p32_repeatNum"
              min="0" max="99" value="${state.global.repeatNum}">
          </div>
          <button class="pv-gsave" id="p32GlobalSave">💾 Save Global</button>
        </div>
      </div>

      <div class="pv-section">
        <div class="pv-section-title">Ping Rules (${numRules})</div>
        <div class="pv-rule-list" id="p32List"></div>
      </div>
      <div id="p32EditPanel"></div>
    `;

    container.querySelector('#p32GlobalSave').addEventListener('click', () => {
      state.global.jobInterval = parseInt(container.querySelector('#p32_jobInterval').value) || 10;
      state.global.timeout     = parseInt(container.querySelector('#p32_timeout').value) || 6000;
      state.global.repeatNum   = parseInt(container.querySelector('#p32_repeatNum').value) || 0;
      document.dispatchEvent(new CustomEvent('pingSave', {
        detail: { type: 'ping32', device, global: state.global, rules: state.rules }
      }));
    });

    renderPing32List(container, state, numOutlets, device);
  }

  function buildPing32State(device, numRules, numOutlets) {
    const src = (device.ping && device.ping.ping32) || {};
    const g   = src.global || {};
    const rules = [];
    for (let i = 0; i < numRules; i++) {
      const r = (src.rules && src.rules[i]) || {};
      const outlets = [];
      for (let o = 1; o <= numOutlets; o++) {
        outlets.push({
          id: o,
          action: r['outlet' + o] ?? '3',   // 3=Nop
          delay:  r['delay'  + o] ?? 10,
        });
      }
      rules.push({
        idx:       i + 1,
        enabled:   r.enabled   ?? false,
        ip:        r.ip        ?? '192.168.1.1',
        failNum:   r.failNum   ?? 3,
        delaySec:  r.delaySec  ?? 10,
        repeat:    r.repeat    ?? false,  // false=Stop, true=Repeat
        outlets,
      });
    }
    return {
      global: {
        jobInterval: g.jobInterval ?? 10,
        timeout:     g.timeout     ?? 6000,
        repeatNum:   g.repeatNum   ?? 0,
      },
      rules,
    };
  }

  function renderPing32List(container, state, numOutlets, device) {
    const list = container.querySelector('#p32List');
    list.innerHTML = '';

    state.rules.forEach(rule => {
      const row = document.createElement('div');
      row.className = 'pv-rule-row pv32-row';
      row.id = 'p32row' + rule.idx;

      const pillsHtml = rule.outlets.map(o => {
        const lbl = portLabelMap[String(o.action)] || o.action;
        return `<span class="pv-port-pill ${portPillCls(o.action)}">${o.id}:${lbl}</span>`;
      }).join('');

      row.innerHTML = `
        <label class="pv-toggle" title="Enable/Disable">
          <input type="checkbox" id="p32en${rule.idx}" ${rule.enabled ? 'checked' : ''}>
          <span class="pv-slider"></span>
        </label>
        <span class="pv-rule-num">#${rule.idx}</span>
        <span class="pv-rule-status ${rule.enabled ? 'on' : ''}">${rule.enabled ? '✓ Active' : 'Inactive'}</span>
        <span class="pv-rule-ip">${rule.ip}</span>
        <span class="pv-rule-fail">Fail ×${rule.failNum}</span>
        <span class="pv-rule-mode">${rule.repeat ? 'Repeat' : 'Stop'} after ${rule.delaySec}s</span>
        <span class="pv-port-pills">${pillsHtml}</span>
      `;

      row.querySelector('input[type=checkbox]').addEventListener('change', (e) => {
        e.stopPropagation();
        rule.enabled = e.target.checked;
        renderPing32List(container, state, numOutlets, device);
        showPing32Editor(container, state, rule, numOutlets, device);
      });

      row.addEventListener('click', (e) => {
        if (e.target.type === 'checkbox') return;
        document.querySelectorAll('.pv-rule-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        showPing32Editor(container, state, rule, numOutlets, device);
      });

      list.appendChild(row);
    });
  }

  function showPing32Editor(container, state, rule, numOutlets, device) {
    const panel = container.querySelector('#p32EditPanel');
    const actions32 = [
      {v:'1',l:'ON 💡'},{v:'0',l:'OFF'},{v:'2',l:'Sys.Reboot'},
      {v:'3',l:'Nop'},{v:'4',l:'Opposite'},{v:'5',l:'Cycle On'},
      {v:'6',l:'Cycle Off'},{v:'7',l:'WOL'},{v:'8',l:'SOL'},
    ];

    const outletCards = rule.outlets.map(o => `
      <div class="pv-outlet-card">
        <div class="pv-outlet-name">Outlet ${o.id}</div>
        <select class="pv-select" id="p32act_${rule.idx}_${o.id}">
          ${actions32.map(a => `<option value="${a.v}" ${String(o.action)===a.v?'selected':''}>${a.l}</option>`).join('')}
        </select>
        <div class="pv-sec-row">
          <input type="number" class="pv-input pv-fail-input"
            id="p32dly_${rule.idx}_${o.id}" value="${o.delay}" min="1" max="50000">
          <span style="font-size:11px;color:#6c7086;">sec</span>
        </div>
      </div>
    `).join('');

    panel.innerHTML = `
      <div class="pv-edit-panel">
        <div class="pv-edit-title">📡 Edit Rule #${rule.idx}</div>

        <div class="pv-field">
          <span class="pv-label">Ping Target IP / Host</span>
          <div class="pv-ip-row">
            <input type="text" class="pv-input" id="p32ip_${rule.idx}"
              placeholder="xxx.xxx.xxx.xxx" value="${rule.ip}" style="max-width:220px;">
          </div>
        </div>

        <div class="pv-field" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
          <div>
            <span class="pv-label">Fail count before action</span>
            <input type="number" class="pv-input" id="p32fail_${rule.idx}"
              min="1" max="99" value="${rule.failNum}">
          </div>
          <div>
            <span class="pv-label">Delay after action (sec)</span>
            <input type="number" class="pv-input" id="p32delay_${rule.idx}"
              min="0" max="999" value="${rule.delaySec}">
          </div>
          <div>
            <span class="pv-label">On Fail Mode</span>
            <div class="pv-radio-group" style="margin-top:6px;">
              <label>
                <input type="radio" name="p32repeat_${rule.idx}" value="0" ${!rule.repeat?'checked':''}> Stop
              </label>
              <label>
                <input type="radio" name="p32repeat_${rule.idx}" value="1" ${rule.repeat?'checked':''}> Repeat
              </label>
            </div>
          </div>
        </div>

        <div class="pv-field">
          <span class="pv-label">Outlet Actions on Ping Fail</span>
          <div class="pv-outlet-grid">${outletCards}</div>
        </div>

        <div class="pv-btn-row">
          <button class="pv-btn pv-btn-cancel" id="p32Cancel">Cancel</button>
          <button class="pv-btn pv-btn-save"   id="p32Save">💾 Save</button>
        </div>
      </div>
    `;

    panel.querySelector('#p32Save').addEventListener('click', () => {
      rule.ip       = panel.querySelector(`#p32ip_${rule.idx}`).value.trim();
      rule.failNum  = parseInt(panel.querySelector(`#p32fail_${rule.idx}`).value)  || 3;
      rule.delaySec = parseInt(panel.querySelector(`#p32delay_${rule.idx}`).value) || 10;
      const rep = panel.querySelector(`input[name="p32repeat_${rule.idx}"]:checked`);
      rule.repeat = rep ? rep.value === '1' : false;
      rule.outlets.forEach(o => {
        o.action = panel.querySelector(`#p32act_${rule.idx}_${o.id}`).value;
        o.delay  = parseInt(panel.querySelector(`#p32dly_${rule.idx}_${o.id}`).value) || 10;
      });
      renderPing32List(container, state, numOutlets, device);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('pingSave', {
        detail: { type: 'ping32', device, global: state.global, rules: state.rules }
      }));
    });

    panel.querySelector('#p32Cancel').addEventListener('click', () => {
      panel.innerHTML = '';
      document.querySelectorAll('.pv-rule-row').forEach(r => r.classList.remove('active'));
    });
  }

  /* ═══════════════════════════════════════════════════════════
     SHARED for 7620 / 76A5  (very similar pages)
     ─────────────────────────────────────────────────────────
     Each rule has:
       • enable toggle
       • Logic Mode: Single | OR (any IP fails) | AND (all IPs fail)
       • 1–4 IP addresses + fail-count each
       • repeat: Continue | Stop
       • per-port enable checkbox + action (ON/OFF/CYCLE/WOL/SOL/Relink) + sec (for CYCLE)
       • LAN rule (76A5 only): enable + schedule rule no.
     Global settings: interval, response timeout, delay after action, max repeat times
  ═══════════════════════════════════════════════════════════ */

  /* ── 7620 ── */
  function renderPing7620(container, device) {
    injectPingCSS();
    const numOutlets = device.outlets || 8;
    const numRules   = 8;
    const state      = buildPing76State(device, numRules, numOutlets, 'ping7620');

    buildPing76UI(container, device, state, numOutlets, 'ping7620');
  }

  /* ── 76A5 ── */
  function renderPing76A5(container, device) {
    injectPingCSS();
    const numOutlets = device.outlets || 8;
    const numRules   = 8;
    const state      = buildPing76State(device, numRules, numOutlets, 'ping76A5');

    buildPing76UI(container, device, state, numOutlets, 'ping76A5');
  }

  /* ── shared state builder ── */
  function buildPing76State(device, numRules, numOutlets, typeKey) {
    const src = (device.ping && device.ping[typeKey]) || {};
    const g   = src.global || {};
    const rules = [];
    const srcRules = src.rules || [];
    for (let i = 0; i < srcRules.length && i < numRules; i++) {
      const r = srcRules[i];
      const ports = [];
      for (let p = 1; p <= numOutlets; p++) {
        ports.push({
          id:      p,
          enabled: r['p' + p + '_enabled'] ?? false,
          action:  r['p' + p + '_action']  ?? '1',
          sec:     r['p' + p + '_sec']     ?? '000',
        });
      }
      rules.push({
        idx:     i + 1,
        enabled: r.enabled ?? false,
        mode:    r.mode    ?? '2',    // '2'=Single,'1'=OR,'0'=AND
        ips:     r.ips     || ['', '', '', ''],
        fails:   r.fails   || ['02','00','00','00'],
        repeat:  r.repeat  ?? '1',   // '1'=Continue,'0'=Stop
        lanRule: r.lanRule ?? { enabled: false, schedNo: '1' }, // 76A5 only
        ports,
      });
    }
    return {
      global: {
        interval:    g.interval    ?? 10,
        timeout:     g.timeout     ?? 1000,
        delayAfter:  g.delayAfter  ?? 10,
        maxRepeat:   g.maxRepeat   ?? 0,
      },
      rules,
    };
  }

  /* ── shared UI builder ── */
  function buildPing76UI(container, device, state, numOutlets, typeKey) {
    const is76A5 = typeKey === 'ping76A5';
    const badgeLabel = is76A5 ? 'ATS/OPWRT' : 'IP POWER 9820MT';
    const portActions = is76A5
      ? [{v:'1',l:'ON'},{v:'0',l:'OFF'},{v:'2',l:'CYCLE'},{v:'3',l:'WOL'},{v:'5',l:'Relink'}]
      : [{v:'1',l:'ON'},{v:'0',l:'OFF'},{v:'2',l:'CYCLE'},{v:'3',l:'WOL'},{v:'4',l:'SOL'},{v:'5',l:'Relink'}];

    container.innerHTML = `
      <div class="pv-section">
        <div class="pv-section-title">Global Settings</div>
        <div class="pv-global">
          <div class="pv-global-title">⚙️ Ping Timing — ${badgeLabel}</div>
          <div class="pv-gfield">
            <span class="pv-label">Interval (sec)</span>
            <input class="pv-input" type="number" id="p76_interval"
              min="1" max="9999" value="${state.global.interval}">
          </div>
          <div class="pv-gfield">
            <span class="pv-label">Response Timeout (ms)</span>
            <input class="pv-input" type="number" id="p76_timeout"
              min="1" max="9999" value="${state.global.timeout}">
          </div>
          <div class="pv-gfield">
            <span class="pv-label">Delay after action (sec)</span>
            <input class="pv-input" type="number" id="p76_delayAfter"
              min="1" max="9999" value="${state.global.delayAfter}">
          </div>
          <div class="pv-gfield">
            <span class="pv-label">Max repeat times (0 = ∞)</span>
            <input class="pv-input" type="number" id="p76_maxRepeat"
              min="0" max="99999" value="${state.global.maxRepeat}">
          </div>
          <button class="pv-gsave" id="p76GlobalSave">💾 Save Global</button>
        </div>
      </div>

      <div class="pv-section">
        <div class="pv-section-title">Ping Rules — ${state.rules.length || 0} configured</div>
        <div class="pv-rule-list" id="p76List"></div>
      </div>
      <div id="p76EditPanel"></div>
      <div class="pv-btn-row" style="margin-top:12px;">
        <button class="pv-btn pv-btn-add" id="p76Add">＋ Add Rule</button>
      </div>
    `;

    container.querySelector('#p76GlobalSave').addEventListener('click', () => {
      state.global.interval   = parseInt(container.querySelector('#p76_interval').value)   || 10;
      state.global.timeout    = parseInt(container.querySelector('#p76_timeout').value)    || 1000;
      state.global.delayAfter = parseInt(container.querySelector('#p76_delayAfter').value) || 10;
      state.global.maxRepeat  = parseInt(container.querySelector('#p76_maxRepeat').value)  || 0;
      document.dispatchEvent(new CustomEvent('pingSave', {
        detail: { type: typeKey, device, global: state.global, rules: state.rules }
      }));
    });

    container.querySelector('#p76Add').addEventListener('click', () => {
      if (state.rules.length >= 8) { alert('Maximum 8 ping rules reached.'); return; }
      const ports = [];
      for (let p = 1; p <= numOutlets; p++) {
        ports.push({ id: p, enabled: false, action: '1', sec: '000' });
      }
      const newRule = {
        idx: state.rules.length + 1,
        enabled: false, mode: '2',
        ips: ['', '', '', ''], fails: ['02','00','00','00'],
        repeat: '1', lanRule: { enabled: false, schedNo: '1' }, ports,
      };
      state.rules.push(newRule);
      renderPing76List(container, state, numOutlets, device, typeKey, portActions);
      showPing76Editor(container, state, newRule, numOutlets, device, typeKey, portActions);
    });

    renderPing76List(container, state, numOutlets, device, typeKey, portActions);
  }

  function renderPing76List(container, state, numOutlets, device, typeKey, portActions) {
    const list = container.querySelector('#p76List');
    list.innerHTML = '';
    if (!state.rules.length) {
      list.innerHTML = '<div class="pv-empty">No ping rules configured.</div>';
      return;
    }
    const modeLabel = { '2': 'Single', '1': 'OR', '0': 'AND' };

    state.rules.forEach(rule => {
      const row = document.createElement('div');
      row.className = 'pv-rule-row pv76-row';

      const ipSummary = rule.ips.filter(Boolean).join(' | ') || '—';
      const pillsHtml = rule.ports
        .filter(p => p.enabled)
        .map(p => {
          const lbl = portActions.find(a => a.v === String(p.action))?.l || p.action;
          return `<span class="pv-port-pill ${portPillCls(p.action)}">${p.id}:${lbl}</span>`;
        }).join('') || '<span class="pv-port-pill none">no ports</span>';

      row.innerHTML = `
        <label class="pv-toggle" title="Enable">
          <input type="checkbox" id="p76en${rule.idx}" ${rule.enabled?'checked':''}>
          <span class="pv-slider"></span>
        </label>
        <span class="pv-rule-num">R${rule.idx}</span>
        <span class="pv-rule-status ${rule.enabled?'on':''}">${rule.enabled?'✓ On':'Off'}</span>
        <span class="pv-rule-ip">${ipSummary}</span>
        <span class="pv-rule-mode">[${modeLabel[rule.mode]||rule.mode}] Fail×${rule.fails[0]}</span>
        <span class="pv-port-pills">${pillsHtml}</span>
      `;

      row.querySelector('input[type=checkbox]').addEventListener('change', (e) => {
        e.stopPropagation();
        rule.enabled = e.target.checked;
        renderPing76List(container, state, numOutlets, device, typeKey, portActions);
        showPing76Editor(container, state, rule, numOutlets, device, typeKey, portActions);
      });

      row.addEventListener('click', (e) => {
        if (e.target.type === 'checkbox') return;
        document.querySelectorAll('.pv-rule-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        showPing76Editor(container, state, rule, numOutlets, device, typeKey, portActions);
      });

      list.appendChild(row);
    });
  }

  function showPing76Editor(container, state, rule, numOutlets, device, typeKey, portActions) {
    const panel = container.querySelector('#p76EditPanel');
    const is76A5 = typeKey === 'ping76A5';
    const modeLabel = { '2': 'Single', '1': 'OR', '0': 'AND' };

    // IP address rows: Single uses only [0], OR/AND uses up to [3]
    function ipRowsHtml(mode) {
      const modes = ['2','1','0'];
      return modes.map(m => {
        const visible = mode === m || (m === '2' && mode === '2');
        const maxIps  = m === '2' ? 1 : 4;
        const label   = m === '2' ? 'Single' : m === '1' ? 'OR' : 'AND';
        const rows    = [];
        for (let i = 0; i < maxIps; i++) {
          rows.push(`
            <div class="pv-ip-row" id="p76_iprow_${m}_${i}"
              style="${(m==='2'&&i>0)?'display:none':''}">
              <span class="pv-ip-label">${label} IP ${i===0?'#1':'#'+(i+1)}</span>
              <input type="text" class="pv-input" id="p76_ip_${m}_${i}_${rule.idx}"
                placeholder="xxx.xxx.xxx.xxx" value="${rule.ips[i]||''}"
                style="max-width:200px;">
              <input type="number" class="pv-input pv-fail-input"
                id="p76_fail_${m}_${i}_${rule.idx}" min="0" max="99"
                value="${rule.fails[i]||'02'}" title="Fail times">
              <span style="font-size:11px;color:#6c7086;">fails</span>
            </div>
          `);
        }
        return `<div id="p76_ipsec_${m}_${rule.idx}"
          style="display:${mode===m?'block':'none'}">${rows.join('')}</div>`;
      }).join('');
    }

    // Port action cards
    const portCards = rule.ports.map(p => `
      <div class="pv-outlet-card">
        <div class="pv-outlet-name">
          <input type="checkbox" id="p76cb_${rule.idx}_${p.id}"
            ${p.enabled?'checked':''}>
          <label for="p76cb_${rule.idx}_${p.id}" style="cursor:pointer;">power${p.id}</label>
        </div>
        <select class="pv-select" id="p76act_${rule.idx}_${p.id}" style="margin-top:6px;">
          ${portActions.map(a => `<option value="${a.v}" ${p.action===a.v?'selected':''}>${a.l}</option>`).join('')}
        </select>
        <div class="pv-sec-row">
          <input type="text" class="pv-input pv-fail-input"
            id="p76sec_${rule.idx}_${p.id}" value="${p.sec}" maxlength="3"
            placeholder="sec" title="Cycle reset time (sec, only for CYCLE)">
          <span style="font-size:11px;color:#6c7086;">sec</span>
        </div>
      </div>
    `).join('');

    // LAN rule row (76A5 only)
    const lanHtml = is76A5 ? `
      <div class="pv-field">
        <span class="pv-label">LAN Rule (linked schedule)</span>
        <div class="pv-lan-row">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="p76_lan_en_${rule.idx}"
              ${rule.lanRule.enabled?'checked':''}>
            <span style="color:#cdd6f4;">Enable LAN rule</span>
          </label>
          <span style="color:#a6adc8;font-size:12px;">Schedule No.</span>
          <input type="number" class="pv-input" id="p76_lan_sched_${rule.idx}"
            min="1" max="8" value="${rule.lanRule.schedNo}" style="width:60px;">
        </div>
      </div>
    ` : '';

    panel.innerHTML = `
      <div class="pv-edit-panel">
        <div class="pv-edit-title">📡 Edit Rule No.${rule.idx}</div>

        <div class="pv-field">
          <span class="pv-label">Logic Mode</span>
          <div class="pv-mode-tabs">
            ${['2','1','0'].map(m => `
              <span class="pv-mode-tab ${rule.mode===m?'sel':''}" data-mode="${m}">
                ${modeLabel[m]}
              </span>`).join('')}
          </div>
          <div id="p76_ipRows_${rule.idx}">${ipRowsHtml(rule.mode)}</div>
        </div>

        <div class="pv-field" style="display:flex;gap:20px;align-items:center;flex-wrap:wrap;">
          <div>
            <span class="pv-label">On Fail</span>
            <div class="pv-radio-group" style="margin-top:5px;">
              <label><input type="radio" name="p76rep_${rule.idx}" value="1"
                ${rule.repeat==='1'?'checked':''}> Continue</label>
              <label><input type="radio" name="p76rep_${rule.idx}" value="0"
                ${rule.repeat==='0'?'checked':''}> Stop</label>
            </div>
          </div>
        </div>

        ${lanHtml}

        <div class="pv-field">
          <span class="pv-label">Port Actions on Ping Fail</span>
          <div class="pv-outlet-grid">${portCards}</div>
        </div>

        <div class="pv-btn-row">
          <button class="pv-btn pv-btn-del"    id="p76Del">🗑 Delete</button>
          <button class="pv-btn pv-btn-cancel" id="p76Cancel">Cancel</button>
          <button class="pv-btn pv-btn-save"   id="p76Save">💾 Save &amp; Apply</button>
        </div>
      </div>
    `;

    // Mode tab toggle
    let currentMode = rule.mode;
    panel.querySelectorAll('.pv-mode-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        currentMode = tab.dataset.mode;
        panel.querySelectorAll('.pv-mode-tab').forEach(t => t.classList.remove('sel'));
        tab.classList.add('sel');
        ['2','1','0'].forEach(m => {
          const sec = panel.querySelector(`#p76_ipsec_${m}_${rule.idx}`);
          if (sec) sec.style.display = currentMode === m ? 'block' : 'none';
        });
      });
    });

    // Save
    panel.querySelector('#p76Save').addEventListener('click', () => {
      rule.mode = currentMode;
      const maxIps = currentMode === '2' ? 1 : 4;
      rule.ips   = [];
      rule.fails = [];
      for (let i = 0; i < 4; i++) {
        const ipEl   = panel.querySelector(`#p76_ip_${currentMode}_${i}_${rule.idx}`);
        const failEl = panel.querySelector(`#p76_fail_${currentMode}_${i}_${rule.idx}`);
        rule.ips.push(ipEl   ? ipEl.value.trim() : '');
        rule.fails.push(failEl ? String(failEl.value).padStart(2,'0') : '00');
      }
      const rep = panel.querySelector(`input[name="p76rep_${rule.idx}"]:checked`);
      rule.repeat = rep ? rep.value : '1';
      if (is76A5) {
        rule.lanRule.enabled = !!panel.querySelector(`#p76_lan_en_${rule.idx}`)?.checked;
        rule.lanRule.schedNo = panel.querySelector(`#p76_lan_sched_${rule.idx}`)?.value || '1';
      }
      rule.ports.forEach(p => {
        p.enabled = !!panel.querySelector(`#p76cb_${rule.idx}_${p.id}`)?.checked;
        p.action  = panel.querySelector(`#p76act_${rule.idx}_${p.id}`).value;
        p.sec     = panel.querySelector(`#p76sec_${rule.idx}_${p.id}`).value || '000';
        if (p.sec.length < 3) p.sec = p.sec.padStart(3, '0');
      });
      renderPing76List(container, state, numOutlets, device, typeKey, portActions);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('pingSave', {
        detail: { type: typeKey, device, global: state.global, rules: state.rules }
      }));
    });

    // Delete
    panel.querySelector('#p76Del').addEventListener('click', () => {
      if (!confirm(`Delete Rule No.${rule.idx}?`)) return;
      const i = state.rules.findIndex(r => r.idx === rule.idx);
      if (i !== -1) state.rules.splice(i, 1);
      state.rules.forEach((r, n) => r.idx = n + 1);
      renderPing76List(container, state, numOutlets, device, typeKey, portActions);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('pingDelete', {
        detail: { type: typeKey, device, ruleIdx: rule.idx }
      }));
    });

    // Cancel
    panel.querySelector('#p76Cancel').addEventListener('click', () => {
      panel.innerHTML = '';
      document.querySelectorAll('.pv-rule-row').forEach(r => r.classList.remove('active'));
    });
  }

})();
