/**
 * scheduleview.js
 * Schedule view for IPC Electron app.
 *
 * MAC routing rules:
 *   "00-32"              → Schedule32   (IPS/IP Power series, e.g. IPS9658PRT)
 *   "00-76-A" | "00-76-5" → Schedule76A5 (OPWRT/ATS series, e.g. ATS9820)
 *   "00-76" (other)      → Schedule7620  (IP Power 9820MT style)
 *
 * Usage:
 *   openScheduleView(device)   // called from device-info button in devicelist table
 *   closeScheduleView()
 *
 * Data source: devicelist.json (window.deviceList or passed device object)
 * Expected device fields: mac, ip, name, outlets (number of outlets)
 */

(function () {
  'use strict';

  /* ─────────────────────────────────────────────────────────────
     MAC prefix routing
  ───────────────────────────────────────────────────────────── */
  function getScheduleType(mac) {
    if (!mac) return null;
    const m = mac.toUpperCase().replace(/:/g, '-');
    if (m.startsWith('00-32')) return 'sch32';
    if (m.startsWith('00-76-A') || m.startsWith('00-76-5')) return 'sch76A5';
    if (m.startsWith('00-76')) return 'sch7620';
    return null;
  }

  /* ─────────────────────────────────────────────────────────────
     Modal shell – shared by all types
  ───────────────────────────────────────────────────────────── */
  function ensureModal() {
    let overlay = document.getElementById('schedOverlay');
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'schedOverlay';
    overlay.style.cssText = `
      position:fixed;inset:0;z-index:9000;
      background:rgba(0,0,0,.55);
      display:flex;align-items:center;justify-content:center;
    `;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeScheduleView();
    });

    const modal = document.createElement('div');
    modal.id = 'schedModal';
    modal.style.cssText = `
      background:#1e1e2e;color:#cdd6f4;
      border-radius:10px;box-shadow:0 8px 40px #000a;
      width:min(900px,96vw);max-height:90vh;
      display:flex;flex-direction:column;overflow:hidden;
      font-family:'Segoe UI',sans-serif;font-size:14px;
    `;

    const header = document.createElement('div');
    header.id = 'schedHeader';
    header.style.cssText = `
      display:flex;align-items:center;justify-content:space-between;
      padding:12px 18px;background:#313244;flex-shrink:0;
    `;
    header.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;">
        <span style="font-size:18px;">🗓️</span>
        <span id="schedTitle" style="font-weight:600;font-size:15px;">Schedule</span>
        <span id="schedBadge" style="font-size:11px;padding:2px 8px;border-radius:99px;background:#45475a;color:#a6e3a1;"></span>
      </div>
      <button id="schedClose" style="background:none;border:none;color:#f38ba8;font-size:20px;cursor:pointer;line-height:1;">✕</button>
    `;

    const body = document.createElement('div');
    body.id = 'schedBody';
    body.style.cssText = `flex:1;overflow-y:auto;padding:18px;`;

    modal.appendChild(header);
    modal.appendChild(body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    document.getElementById('schedClose').addEventListener('click', closeScheduleView);
    return overlay;
  }

  /* ─────────────────────────────────────────────────────────────
     Public API
  ───────────────────────────────────────────────────────────── */
  window.openScheduleView = function (device) {
    if (!device) return;
    const type = getScheduleType(device.mac);
    if (!type) {
      alert('Schedule not supported for MAC prefix: ' + device.mac);
      return;
    }

    const overlay = ensureModal();
    overlay.style.display = 'flex';

    // Title / badge
    document.getElementById('schedTitle').textContent =
      (device.name || device.ip || 'Device') + ' — Schedule';

    const badgeMap = {
      sch32:   'IPS Series',
      sch7620: 'IP POWER 7620',
      sch76A5: 'ATS/OPWRT Series',
    };
    document.getElementById('schedBadge').textContent = badgeMap[type];

    const body = document.getElementById('schedBody');
    body.innerHTML = '';

    if (type === 'sch32')   renderSch32(body, device);
    if (type === 'sch7620') renderSch7620(body, device);
    if (type === 'sch76A5') renderSch76A5(body, device);
  };

  window.closeScheduleView = function () {
    const ov = document.getElementById('schedOverlay');
    if (ov) ov.style.display = 'none';
  };

  /* ═══════════════════════════════════════════════════════════
     SHARED HELPERS
  ═══════════════════════════════════════════════════════════ */

  /** CSS string injected once */
  let cssInjected = false;
  function injectCSS() {
    if (cssInjected) return;
    cssInjected = true;
    const s = document.createElement('style');
    s.textContent = `
      /* ── shared schedule UI ── */
      .sch-section { margin-bottom:18px; }
      .sch-section-title {
        font-size:12px;font-weight:600;text-transform:uppercase;
        letter-spacing:.06em;color:#89b4fa;margin-bottom:8px;
      }

      /* List rows */
      .sch-list { display:flex;flex-direction:column;gap:6px; }
      .sch-row {
        display:grid;gap:8px;align-items:center;
        background:#313244;border-radius:8px;padding:10px 14px;
        cursor:pointer;transition:background .15s;
        border:1.5px solid transparent;
      }
      .sch-row:hover { background:#45475a; }
      .sch-row.active { border-color:#89b4fa;background:#2a3249; }
      .sch-row-num {
        font-weight:700;color:#cba6f7;font-size:13px;min-width:28px;
      }
      .sch-row-status {
        font-size:11px;padding:2px 7px;border-radius:99px;
        background:#45475a;color:#a6adc8;white-space:nowrap;
      }
      .sch-row-status.on { background:#1f3a26;color:#a6e3a1; }
      .sch-row-cycle { color:#a6adc8;font-size:12px; }
      .sch-row-date { color:#89dceb;font-size:12px; }
      .sch-row-time { color:#f9e2af;font-size:13px;font-weight:600; }
      .sch-port-pills { display:flex;gap:4px;flex-wrap:wrap; }
      .sch-port-pill {
        font-size:10px;padding:2px 6px;border-radius:6px;
        background:#181825;color:#6c7086;
        border:1px solid #313244;
      }
      .sch-port-pill.on  { background:#1f3a26;color:#a6e3a1;border-color:#40694a; }
      .sch-port-pill.off { background:#3a1f1f;color:#f38ba8;border-color:#694040; }
      .sch-port-pill.cycle { background:#2d2a1f;color:#f9e2af;border-color:#6a5a30; }
      .sch-port-pill.reboot { background:#2d1f3a;color:#cba6f7;border-color:#5a4069; }
      .sch-port-pill.wol { background:#1f2d3a;color:#89b4fa;border-color:#304969; }
      .sch-port-pill.none { background:#1e1e2e;color:#45475a;border-color:#313244; }

      /* Edit panel */
      .sch-edit-panel {
        background:#11111b;border-radius:10px;padding:16px;
        border:1.5px solid #313244;margin-top:10px;
      }
      .sch-edit-title { font-size:13px;font-weight:700;color:#cba6f7;margin-bottom:12px; }
      .sch-field { margin-bottom:12px; }
      .sch-label { font-size:11px;color:#a6adc8;margin-bottom:4px;display:block; }
      .sch-radio-group { display:flex;gap:12px;flex-wrap:wrap; }
      .sch-radio-group label { display:flex;align-items:center;gap:5px;cursor:pointer;color:#cdd6f4; }
      .sch-week-grid { display:flex;gap:6px;flex-wrap:wrap;margin-top:6px; }
      .sch-week-btn {
        padding:4px 10px;border-radius:6px;cursor:pointer;font-size:12px;
        background:#313244;color:#a6adc8;border:1.5px solid #45475a;
        user-select:none;transition:all .15s;
      }
      .sch-week-btn.sel { background:#2a3249;color:#89b4fa;border-color:#89b4fa; }
      .sch-time-row { display:flex;gap:8px;align-items:center; }
      .sch-input {
        background:#181825;border:1.5px solid #45475a;border-radius:6px;
        color:#cdd6f4;padding:6px 10px;font-size:13px;
        outline:none;transition:border-color .15s;
      }
      .sch-input:focus { border-color:#89b4fa; }
      .sch-select {
        background:#181825;border:1.5px solid #45475a;border-radius:6px;
        color:#cdd6f4;padding:5px 8px;font-size:12px;outline:none;
      }
      .sch-outlet-grid {
        display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;
        margin-top:6px;
      }
      .sch-outlet-card {
        background:#181825;border-radius:8px;padding:10px 12px;
        border:1.5px solid #313244;
      }
      .sch-outlet-name { font-size:11px;color:#89b4fa;margin-bottom:6px;font-weight:600; }
      .sch-btn-row { display:flex;gap:8px;margin-top:14px;justify-content:flex-end; }
      .sch-btn {
        padding:7px 18px;border-radius:7px;border:none;cursor:pointer;
        font-size:13px;font-weight:600;transition:opacity .15s;
      }
      .sch-btn:hover { opacity:.85; }
      .sch-btn-save { background:#89b4fa;color:#1e1e2e; }
      .sch-btn-del  { background:#f38ba8;color:#1e1e2e; }
      .sch-btn-add  { background:#a6e3a1;color:#1e1e2e; }
      .sch-btn-cancel { background:#45475a;color:#cdd6f4; }

      /* 32-style enable toggle */
      .sch32-enable { display:flex;align-items:center;gap:8px; }
      .sch32-toggle {
        position:relative;width:36px;height:20px;cursor:pointer;
      }
      .sch32-toggle input { display:none; }
      .sch32-slider {
        position:absolute;inset:0;border-radius:10px;background:#45475a;
        transition:background .2s;
      }
      .sch32-slider:before {
        content:'';position:absolute;width:14px;height:14px;border-radius:50%;
        background:#fff;top:3px;left:3px;transition:transform .2s;
      }
      .sch32-toggle input:checked + .sch32-slider { background:#a6e3a1; }
      .sch32-toggle input:checked + .sch32-slider:before { transform:translateX(16px); }

      /* 32-row cols */
      .sch32-row { grid-template-columns:28px 36px 80px 1fr 90px 1fr; }

      /* 7620 / 76A5 row cols */
      .sch76-row { grid-template-columns:36px 1fr 110px 1fr; }

      .sch-empty { color:#45475a;font-size:13px;padding:10px 0; }

      /* date-range row */
      .sch-date-range { display:flex;align-items:center;gap:8px;flex-wrap:wrap; }
    `;
    document.head.appendChild(s);
  }

  function pillClass(action) {
    if (!action || action === 'none' || action === 'Nop') return 'none';
    const a = action.toString().toLowerCase();
    if (a === 'on' || a === '1') return 'on';
    if (a === 'off' || a === '0') return 'off';
    if (a.includes('cycle') || a === '2') return 'cycle';
    if (a.includes('reboot') || a === '7') return 'reboot';
    if (a.includes('wol') || a === '3') return 'wol';
    if (a.includes('sol') || a === '4') return 'wol';
    if (a.includes('opposite') || a === '4') return 'cycle';
    return 'none';
  }

  function pillLabel(action, outletNum) {
    const map = {
      '1': 'ON', '0': 'OFF', '2': 'CYCLE', '3': 'WOL', '4': 'SOL',
      '5': 'C-ON', '6': 'C-OFF', '7': 'REBOOT', '8': 'SOL', 'none': '--',
    };
    const key = String(action);
    const label = map[key] || action || '--';
    return `<span class="sch-port-pill ${pillClass(action)}">${outletNum}:${label}</span>`;
  }

  function cycleLabel(cycle, weekdays, dateFrom, dateTo) {
    if (cycle === 0 || cycle === '0') return `Once • ${dateFrom || '—'}`;
    if (cycle === 1 || cycle === '1') return `Every Day`;
    if (cycle === 2 || cycle === '2') {
      const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
      const bits = weekdays ? [...String(weekdays)].map((v,i) => v==='1'?days[i]:null).filter(Boolean) : [];
      const range = (dateFrom && dateTo) ? ` • ${dateFrom}~${dateTo}` : '';
      return `Weekly [${bits.join(',')||'—'}]${range}`;
    }
    return '—';
  }

  /* ═══════════════════════════════════════════════════════════
     SCHEDULE TYPE: 00-32  (IPS9658, schedule32.html style)
     Layout:  enable | # | cycle | date | time | outlet pills
     Outlet actions: ON/OFF/Sys.Reboot/Nop/Opposite/Cycle On/Cycle Off/WOL/SOL
     Up to 8 schedule slots, 4 outlets per device.
  ═══════════════════════════════════════════════════════════ */
  function renderSch32(container, device) {
    injectCSS();
    const numOutlets = device.outlets || 4;
    const numSlots = 8;

    // Build state from device.schedules if present, else empty defaults
    const slots = buildSch32State(device, numSlots, numOutlets);

    container.innerHTML = `
      <div class="sch-section">
        <div class="sch-section-title">Schedule Slots (${numSlots} max) — ${device.ip}</div>
        <div class="sch-list" id="sch32List"></div>
      </div>
      <div id="sch32EditPanel"></div>
    `;

    renderSch32List(container, slots, numOutlets, device);
  }

  function buildSch32State(device, numSlots, numOutlets) {
    const slots = [];
    const src = (device.schedules && device.schedules.sch32) || [];
    for (let i = 0; i < numSlots; i++) {
      const s = src[i] || {};
      const outlets = [];
      for (let o = 1; o <= numOutlets; o++) {
        outlets.push({ id: o, action: s['outlet' + o] ?? 'Nop', delay: s['delay' + o] ?? 10 });
      }
      slots.push({
        idx: i + 1,
        enabled: s.enabled ?? false,
        cycle: s.cycle ?? 0,       // 0=once,1=day,2=week
        weekdays: s.weekdays ?? [false,false,false,false,false,false,false],
        date: s.date ?? '1970-01-01',
        time: s.time ?? '00:00:00',
        outlets,
      });
    }
    return slots;
  }

  function renderSch32List(container, slots, numOutlets, device) {
    const list = container.querySelector('#sch32List');
    list.innerHTML = '';

    const days = ['SUN','MON','TUE','WED','THU','FRI','SAT'];

    slots.forEach((slot, idx) => {
      const row = document.createElement('div');
      row.className = 'sch-row sch32-row';
      row.id = 'sch32row' + slot.idx;

      const cycleStr = slot.cycle === 2
        ? `Weekly [${slot.weekdays.map((v,i)=>v?days[i]:null).filter(Boolean).join(',')||'—'}]`
        : slot.cycle === 1 ? 'Every Day'
        : `Once`;

      const dateStr = slot.cycle === 0 ? slot.date : '';
      const timeStr = slot.time;

      const pillsHtml = slot.outlets.map(o => pillLabel(o.action, o.id)).join('');

      row.innerHTML = `
        <span class="sch32-enable">
          <label class="sch32-toggle">
            <input type="checkbox" id="sch32en${slot.idx}" ${slot.enabled ? 'checked' : ''}>
            <span class="sch32-slider"></span>
          </label>
        </span>
        <span class="sch-row-num">#${slot.idx}</span>
        <span class="sch-row-status ${slot.enabled ? 'on' : ''}">${slot.enabled ? '✓ Active' : 'Inactive'}</span>
        <span class="sch-row-cycle">${cycleStr} ${dateStr ? '• ' + dateStr : ''}</span>
        <span class="sch-row-time">${timeStr}</span>
        <span class="sch-port-pills">${pillsHtml}</span>
      `;

      // Toggle enable without opening editor
      row.querySelector('input[type=checkbox]').addEventListener('change', (e) => {
        e.stopPropagation();
        slot.enabled = e.target.checked;
        renderSch32List(container, slots, numOutlets, device);
        showSch32Editor(container, slots, slot, numOutlets, device);
      });

      // Click row → open editor
      row.addEventListener('click', (e) => {
        if (e.target.type === 'checkbox') return;
        document.querySelectorAll('.sch-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        showSch32Editor(container, slots, slot, numOutlets, device);
      });

      list.appendChild(row);
    });
  }

  function showSch32Editor(container, slots, slot, numOutlets, device) {
    const panel = container.querySelector('#sch32EditPanel');
    const days = ['SUN','MON','TUE','WED','THU','FRI','SAT'];
    const actions32 = [
      {v:'1',l:'ON 💡'},{v:'0',l:'OFF'},{v:'2',l:'Sys.Reboot'},
      {v:'3',l:'Nop'},{v:'4',l:'Opposite'},{v:'5',l:'Cycle On'},
      {v:'6',l:'Cycle Off'},{v:'7',l:'WOL'},{v:'8',l:'SOL'},
    ];

    const weekBtns = days.map((d, i) => `
      <span class="sch-week-btn ${slot.weekdays[i] ? 'sel' : ''}"
        data-wi="${i}">${d}</span>
    `).join('');

    const outletCards = slot.outlets.map(o => `
      <div class="sch-outlet-card">
        <div class="sch-outlet-name">Outlet ${o.id}</div>
        <select class="sch-select" id="sch32act${slot.idx}_${o.id}">
          ${actions32.map(a => `<option value="${a.v}" ${String(o.action)===a.v?'selected':''}>${a.l}</option>`).join('')}
        </select>
        <div style="margin-top:6px;display:flex;align-items:center;gap:4px;">
          <span style="font-size:11px;color:#6c7086;">Delay</span>
          <input type="number" class="sch-input" style="width:60px;"
            id="sch32dly${slot.idx}_${o.id}" value="${o.delay}" min="1" max="50000">
          <span style="font-size:11px;color:#6c7086;">sec</span>
        </div>
      </div>
    `).join('');

    panel.innerHTML = `
      <div class="sch-edit-panel">
        <div class="sch-edit-title">Edit Slot #${slot.idx}</div>

        <div class="sch-field">
          <span class="sch-label">Repeat Mode</span>
          <div class="sch-radio-group">
            <label><input type="radio" name="sch32cyc" value="0" ${slot.cycle===0?'checked':''}> ONCE</label>
            <label><input type="radio" name="sch32cyc" value="1" ${slot.cycle===1?'checked':''}> Every Day</label>
            <label><input type="radio" name="sch32cyc" value="2" ${slot.cycle===2?'checked':''}> Every Week</label>
          </div>
        </div>

        <div class="sch-field" id="sch32WeekField" style="${slot.cycle===2?'':'display:none'}">
          <span class="sch-label">Weekdays</span>
          <div class="sch-week-grid">${weekBtns}</div>
        </div>

        <div class="sch-field" id="sch32DateField" style="${slot.cycle===0?'':'display:none'}">
          <span class="sch-label">Date</span>
          <input type="date" class="sch-input" id="sch32date${slot.idx}"
            value="${slot.date}" min="2024-01-01" max="2044-12-31">
        </div>

        <div class="sch-field">
          <span class="sch-label">Time</span>
          <input type="time" class="sch-input" id="sch32time${slot.idx}"
            value="${slot.time.substring(0,5)}" step="30">
        </div>

        <div class="sch-field">
          <span class="sch-label">Outlet Actions</span>
          <div class="sch-outlet-grid">${outletCards}</div>
        </div>

        <div class="sch-btn-row">
          <button class="sch-btn sch-btn-cancel" id="sch32Cancel">Cancel</button>
          <button class="sch-btn sch-btn-save" id="sch32Save">💾 Save</button>
        </div>
      </div>
    `;

    // Repeat mode change
    panel.querySelectorAll('input[name=sch32cyc]').forEach(r => {
      r.addEventListener('change', () => {
        const v = parseInt(r.value);
        panel.querySelector('#sch32WeekField').style.display = v === 2 ? '' : 'none';
        panel.querySelector('#sch32DateField').style.display = v === 0 ? '' : 'none';
      });
    });

    // Week day toggle
    panel.querySelectorAll('.sch-week-btn').forEach(btn => {
      btn.addEventListener('click', () => btn.classList.toggle('sel'));
    });

    // Save
    panel.querySelector('#sch32Save').addEventListener('click', () => {
      const cycleVal = parseInt(panel.querySelector('input[name=sch32cyc]:checked').value);
      slot.cycle = cycleVal;
      slot.weekdays = days.map((_, i) =>
        !!panel.querySelector(`.sch-week-btn[data-wi="${i}"]`)?.classList.contains('sel'));
      slot.date = panel.querySelector(`#sch32date${slot.idx}`)?.value || slot.date;
      const tv = panel.querySelector(`#sch32time${slot.idx}`).value;
      slot.time = tv.length === 5 ? tv + ':00' : tv;
      slot.outlets.forEach(o => {
        o.action = panel.querySelector(`#sch32act${slot.idx}_${o.id}`).value;
        o.delay = parseInt(panel.querySelector(`#sch32dly${slot.idx}_${o.id}`).value) || 10;
      });
      renderSch32List(container, slots, numOutlets, device);
      panel.innerHTML = '';
      // Emit event for parent app to handle HTTP PUT/POST
      document.dispatchEvent(new CustomEvent('schedSave', {
        detail: { type: 'sch32', device, slots }
      }));
    });

    // Cancel
    panel.querySelector('#sch32Cancel').addEventListener('click', () => {
      panel.innerHTML = '';
      document.querySelectorAll('.sch-row').forEach(r => r.classList.remove('active'));
    });
  }

  /* ═══════════════════════════════════════════════════════════
     SCHEDULE TYPE: 00-76 (non A/5) → 7620 style
     (IP POWER 9820MT, Scheduler.shtml)
     Layout:  # | cycle/date-range | time | outlet pills (8 ports)
     Outlet actions: ON/OFF/CYCLE/WOL/SOL/Reboot
     Up to 8 schedule entries.  Date range (from/to) for week/day modes.
  ═══════════════════════════════════════════════════════════ */
  function renderSch7620(container, device) {
    injectCSS();
    const numOutlets = device.outlets || 8;
    const numSlots = 8;
    const slots = buildSch7620State(device, numSlots, numOutlets);

    container.innerHTML = `
      <div class="sch-section">
        <div class="sch-section-title">Schedule Entries — ${device.ip}</div>
        <div style="font-size:11px;color:#6c7086;margin-bottom:8px;">
          WOL = Wake-On-Lan &nbsp;|&nbsp; SOL = Shutdown-On-Lan
        </div>
        <div class="sch-list" id="sch7620List"></div>
      </div>
      <div id="sch7620EditPanel"></div>
      <div class="sch-btn-row" style="margin-top:12px;">
        <button class="sch-btn sch-btn-add" id="sch7620Add">＋ Add Schedule</button>
      </div>
    `;

    renderSch7620List(container, slots, numOutlets, device);

    container.querySelector('#sch7620Add').addEventListener('click', () => {
      if (slots.length >= numSlots) { alert('Maximum 8 schedules reached.'); return; }
      const newSlot = buildSch7620Default(slots.length + 1, numOutlets);
      slots.push(newSlot);
      renderSch7620List(container, slots, numOutlets, device);
      showSch7620Editor(container, slots, newSlot, numOutlets, device);
    });
  }

  function buildSch7620Default(idx, numOutlets) {
    const outlets = [];
    for (let o = 1; o <= numOutlets; o++) outlets.push({ id: o, action: '3', sec: '' });
    return {
      idx, cycle: 0, weekdays: [false,false,false,false,false,false,false],
      dateFrom: '', dateTo: '', dateOnce: '',
      time: '00:00',
      outlets,
    };
  }

  function buildSch7620State(device, numSlots, numOutlets) {
    const slots = [];
    const src = (device.schedules && device.schedules.sch7620) || [];
    for (let i = 0; i < src.length && i < numSlots; i++) {
      const s = src[i];
      const outlets = [];
      for (let o = 1; o <= numOutlets; o++) {
        outlets.push({ id: o, action: s['p' + o + '_action'] ?? '3', sec: s['p' + o + '_sec'] ?? '' });
      }
      slots.push({
        idx: i + 1,
        cycle: s.cycle ?? 0,
        weekdays: s.weekdays ?? [false,false,false,false,false,false,false],
        dateFrom: s.dateFrom ?? '', dateTo: s.dateTo ?? '',
        dateOnce: s.dateOnce ?? '',
        time: s.time ?? '00:00',
        outlets,
      });
    }
    return slots;
  }

  function renderSch7620List(container, slots, numOutlets, device) {
    const list = container.querySelector('#sch7620List');
    list.innerHTML = '';
    if (!slots.length) {
      list.innerHTML = '<div class="sch-empty">No schedules configured.</div>';
      return;
    }
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    slots.forEach(slot => {
      const row = document.createElement('div');
      row.className = 'sch-row sch76-row';

      const cycleStr = slot.cycle === 2
        ? `Weekly [${slot.weekdays.map((v,i)=>v?days[i]:null).filter(Boolean).join(',')||'—'}] ${slot.dateFrom}~${slot.dateTo}`
        : slot.cycle === 1 ? `Every Day ${slot.dateFrom}~${slot.dateTo}`
        : `Once ${slot.dateOnce}`;

      const pillsHtml = slot.outlets.map(o => {
        const actionMap = {'1':'ON','0':'OFF','2':'CYCLE','3':'WOL','4':'SOL','7':'REBOOT'};
        const lbl = actionMap[o.action] || o.action;
        return `<span class="sch-port-pill ${pillClass(o.action)}">${o.id}:${lbl}</span>`;
      }).join('');

      row.innerHTML = `
        <span class="sch-row-num">No.${slot.idx}</span>
        <span class="sch-row-cycle">${cycleStr}</span>
        <span class="sch-row-time">${slot.time}</span>
        <span class="sch-port-pills">${pillsHtml}</span>
      `;

      row.addEventListener('click', () => {
        document.querySelectorAll('.sch-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        showSch7620Editor(container, slots, slot, numOutlets, device);
      });

      list.appendChild(row);
    });
  }

  function showSch7620Editor(container, slots, slot, numOutlets, device) {
    const panel = container.querySelector('#sch7620EditPanel');
    const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const dayShort = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const actions76 = [
      {v:'1',l:'ON'},{v:'0',l:'OFF'},{v:'2',l:'CYCLE'},
      {v:'3',l:'WOL'},{v:'4',l:'SOL'},{v:'7',l:'Reboot'},
    ];

    const weekBtns = dayShort.map((d, i) => `
      <span class="sch-week-btn ${slot.weekdays[i] ? 'sel' : ''}" data-wi="${i}">${d}</span>
    `).join('');

    const outletCards = slot.outlets.map(o => `
      <div class="sch-outlet-card">
        <div class="sch-outlet-name">
          <input type="checkbox" id="sch76cb${slot.idx}_${o.id}"
            ${o.action !== '3' && o.action !== 'Nop' ? 'checked' : ''}>
          <label for="sch76cb${slot.idx}_${o.id}" style="cursor:pointer;">power${o.id}</label>
        </div>
        <select class="sch-select" id="sch76act${slot.idx}_${o.id}">
          ${actions76.map(a => `<option value="${a.v}" ${o.action===a.v?'selected':''}>${a.l}</option>`).join('')}
        </select>
        <div style="margin-top:5px;display:flex;align-items:center;gap:4px;">
          <input type="text" class="sch-input" style="width:50px;"
            id="sch76sec${slot.idx}_${o.id}" value="${o.sec}" maxlength="3"
            placeholder="sec">
          <span style="font-size:11px;color:#6c7086;">sec</span>
        </div>
      </div>
    `).join('');

    panel.innerHTML = `
      <div class="sch-edit-panel">
        <div class="sch-edit-title">Edit No.${slot.idx}</div>

        <div class="sch-field">
          <span class="sch-label">Duration Mode</span>
          <div class="sch-radio-group">
            <label><input type="radio" name="sch76cyc" value="0" ${slot.cycle===0?'checked':''}> Once</label>
            <label><input type="radio" name="sch76cyc" value="2" ${slot.cycle===2?'checked':''}> Every Week</label>
            <label><input type="radio" name="sch76cyc" value="1" ${slot.cycle===1?'checked':''}> Every Day</label>
          </div>
        </div>

        <div class="sch-field" id="sch76WeekField" style="${slot.cycle===2?'':'display:none'}">
          <span class="sch-label">Weekly Select</span>
          <div class="sch-week-grid">${weekBtns}</div>
        </div>

        <div class="sch-field" id="sch76OnceDate" style="${slot.cycle===0?'':'display:none'}">
          <span class="sch-label">Date</span>
          <input type="text" class="sch-input" id="sch76dateonce${slot.idx}"
            placeholder="YYYY-MM-DD" value="${slot.dateOnce}">
        </div>

        <div class="sch-field" id="sch76RangeDate" style="${slot.cycle!==0?'':'display:none'}">
          <span class="sch-label">Date Range</span>
          <div class="sch-date-range">
            <span style="color:#a6adc8;font-size:12px;">From</span>
            <input type="text" class="sch-input" id="sch76from${slot.idx}"
              placeholder="YYYY-MM-DD" value="${slot.dateFrom}" style="width:130px;">
            <span style="color:#a6adc8;font-size:12px;">to</span>
            <input type="text" class="sch-input" id="sch76to${slot.idx}"
              placeholder="YYYY-MM-DD" value="${slot.dateTo}" style="width:130px;">
          </div>
        </div>

        <div class="sch-field">
          <span class="sch-label">Time</span>
          <div class="sch-time-row">
            <select class="sch-select" id="sch76hh${slot.idx}" style="width:70px;font-size:16px;">
              ${[...Array(24).keys()].map(h=>`<option value="${h}" ${parseInt(slot.time)===h?'selected':''}>${String(h).padStart(2,'0')}</option>`).join('')}
            </select>
            <span style="font-size:18px;color:#cdd6f4;">:</span>
            <select class="sch-select" id="sch76mm${slot.idx}" style="width:70px;font-size:16px;">
              ${[...Array(60).keys()].map(m=>`<option value="${m}" ${parseInt(slot.time.split(':')[1])===m?'selected':''}>${String(m).padStart(2,'0')}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="sch-field">
          <span class="sch-label">Outlet Actions</span>
          <div class="sch-outlet-grid">${outletCards}</div>
        </div>

        <div class="sch-btn-row">
          <button class="sch-btn sch-btn-del" id="sch76Del">🗑 Delete</button>
          <button class="sch-btn sch-btn-cancel" id="sch76Cancel">Cancel</button>
          <button class="sch-btn sch-btn-save" id="sch76Save">💾 Save &amp; Apply</button>
        </div>
      </div>
    `;

    // Cycle mode toggle
    panel.querySelectorAll('input[name=sch76cyc]').forEach(r => {
      r.addEventListener('change', () => {
        const v = parseInt(r.value);
        panel.querySelector('#sch76WeekField').style.display = v === 2 ? '' : 'none';
        panel.querySelector('#sch76OnceDate').style.display  = v === 0 ? '' : 'none';
        panel.querySelector('#sch76RangeDate').style.display = v !== 0 ? '' : 'none';
      });
    });

    panel.querySelectorAll('.sch-week-btn').forEach(btn => {
      btn.addEventListener('click', () => btn.classList.toggle('sel'));
    });

    panel.querySelector('#sch76Save').addEventListener('click', () => {
      const cycleVal = parseInt(panel.querySelector('input[name=sch76cyc]:checked').value);
      slot.cycle = cycleVal;
      slot.weekdays = dayShort.map((_,i) =>
        !!panel.querySelector(`.sch-week-btn[data-wi="${i}"]`)?.classList.contains('sel'));
      slot.dateOnce = panel.querySelector(`#sch76dateonce${slot.idx}`)?.value || '';
      slot.dateFrom = panel.querySelector(`#sch76from${slot.idx}`)?.value || '';
      slot.dateTo   = panel.querySelector(`#sch76to${slot.idx}`)?.value || '';
      const hh = panel.querySelector(`#sch76hh${slot.idx}`).value;
      const mm = panel.querySelector(`#sch76mm${slot.idx}`).value;
      slot.time = `${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}`;
      slot.outlets.forEach(o => {
        o.action = panel.querySelector(`#sch76act${slot.idx}_${o.id}`).value;
        o.sec    = panel.querySelector(`#sch76sec${slot.idx}_${o.id}`).value;
      });
      renderSch7620List(container, slots, numOutlets, device);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('schedSave', {
        detail: { type: 'sch7620', device, slots }
      }));
    });

    panel.querySelector('#sch76Del').addEventListener('click', () => {
      if (!confirm(`Delete schedule No.${slot.idx}?`)) return;
      const i = slots.findIndex(s => s.idx === slot.idx);
      if (i !== -1) slots.splice(i, 1);
      slots.forEach((s, n) => s.idx = n + 1);
      renderSch7620List(container, slots, numOutlets, device);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('schedDelete', {
        detail: { type: 'sch7620', device, slotIdx: slot.idx }
      }));
    });

    panel.querySelector('#sch76Cancel').addEventListener('click', () => {
      panel.innerHTML = '';
      document.querySelectorAll('.sch-row').forEach(r => r.classList.remove('active'));
    });
  }

  /* ═══════════════════════════════════════════════════════════
     SCHEDULE TYPE: 00-76-A / 00-76-5 → 76A5 / OPWRT style
     (ATS9820, LuCI-based, Scheduler page)
     Layout:  # | date | time | outlet pills (8 ports)
     Outlet actions: ON/OFF/CYCLE/WOL/Reboot
     Up to 8 entries.  ONCE/week/day modes.
  ═══════════════════════════════════════════════════════════ */
  function renderSch76A5(container, device) {
    injectCSS();
    const numOutlets = device.outlets || 8;
    const numSlots = 8;
    const slots = buildSch76A5State(device, numSlots, numOutlets);

    container.innerHTML = `
      <div class="sch-section">
        <div class="sch-section-title">Scheduler — ${device.ip}</div>
        <div class="sch-list" id="sch76A5List"></div>
      </div>
      <div id="sch76A5EditPanel"></div>
      <div class="sch-btn-row" style="margin-top:12px;">
        <button class="sch-btn sch-btn-add" id="sch76A5Add">＋ Add Schedule</button>
      </div>
    `;

    renderSch76A5List(container, slots, numOutlets, device);

    container.querySelector('#sch76A5Add').addEventListener('click', () => {
      if (slots.length >= numSlots) { alert('Maximum 8 schedules reached.'); return; }
      const newSlot = buildSch76A5Default(slots.length + 1, numOutlets);
      slots.push(newSlot);
      renderSch76A5List(container, slots, numOutlets, device);
      showSch76A5Editor(container, slots, newSlot, numOutlets, device);
    });
  }

  function buildSch76A5Default(idx, numOutlets) {
    const outlets = [];
    for (let o = 1; o <= numOutlets; o++) outlets.push({ id: o, action: '3', sec: '', enabled: false });
    return {
      idx, cycle: 0, weekdays: [false,false,false,false,false,false,false],
      dateOnce: '', time: '00:00', outlets,
    };
  }

  function buildSch76A5State(device, numSlots, numOutlets) {
    const slots = [];
    const src = (device.schedules && device.schedules.sch76A5) || [];
    for (let i = 0; i < src.length && i < numSlots; i++) {
      const s = src[i];
      const outlets = [];
      for (let o = 1; o <= numOutlets; o++) {
        outlets.push({
          id: o,
          action: s['p' + o + '_action'] ?? 'none',
          sec: s['p' + o + '_sec'] ?? '',
          enabled: s['p' + o + '_enabled'] ?? false,
        });
      }
      slots.push({
        idx: i + 1,
        cycle: s.cycle ?? 0,
        weekdays: s.weekdays ?? [false,false,false,false,false,false,false],
        dateOnce: s.dateOnce ?? '0000/00/00',
        time: s.time ?? '00:00:00',
        outlets,
      });
    }
    return slots;
  }

  function renderSch76A5List(container, slots, numOutlets, device) {
    const list = container.querySelector('#sch76A5List');
    list.innerHTML = '';
    if (!slots.length) {
      list.innerHTML = '<div class="sch-empty">No schedules configured.</div>';
      return;
    }
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    slots.forEach(slot => {
      const row = document.createElement('div');
      row.className = 'sch-row sch76-row';

      const dateDisplay = slot.cycle === 0
        ? `On ${slot.dateOnce || '—'}`
        : slot.cycle === 1 ? 'Every Day'
        : `Weekly [${slot.weekdays.map((v,i)=>v?days[i]:null).filter(Boolean).join(',')||'—'}]`;

      const pillsHtml = slot.outlets.map(o => {
        const actionMap = {'1':'ON','0':'OFF','2':'CYCLE','3':'WOL','7':'REBOOT','none':'—'};
        const lbl = actionMap[o.action] || o.action;
        const cls = o.enabled ? pillClass(o.action) : 'none';
        return `<span class="sch-port-pill ${cls}">${o.id}:${lbl}</span>`;
      }).join('');

      row.innerHTML = `
        <span class="sch-row-num">No.${slot.idx}</span>
        <span class="sch-row-date">${dateDisplay}</span>
        <span class="sch-row-time">Action at ${slot.time}</span>
        <span class="sch-port-pills">${pillsHtml}</span>
      `;

      row.addEventListener('click', () => {
        document.querySelectorAll('.sch-row').forEach(r => r.classList.remove('active'));
        row.classList.add('active');
        showSch76A5Editor(container, slots, slot, numOutlets, device);
      });

      list.appendChild(row);
    });
  }

  function showSch76A5Editor(container, slots, slot, numOutlets, device) {
    const panel = container.querySelector('#sch76A5EditPanel');
    const dayShort = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const actions76A5 = [
      {v:'1',l:'ON'},{v:'0',l:'OFF'},{v:'2',l:'CYCLE'},{v:'3',l:'WOL'},{v:'7',l:'Reboot'},
    ];

    const weekBtns = dayShort.map((d, i) => `
      <span class="sch-week-btn ${slot.weekdays[i] ? 'sel' : ''}" data-wi="${i}">${d}</span>
    `).join('');

    const outletCards = slot.outlets.map(o => `
      <div class="sch-outlet-card">
        <div class="sch-outlet-name" style="display:flex;align-items:center;gap:6px;">
          <input type="checkbox" id="sch76A5cb${slot.idx}_${o.id}" ${o.enabled ? 'checked' : ''}>
          <label for="sch76A5cb${slot.idx}_${o.id}" style="cursor:pointer;color:#89b4fa;">power${o.id}</label>
        </div>
        <select class="sch-select" id="sch76A5act${slot.idx}_${o.id}" style="margin-top:6px;">
          ${actions76A5.map(a => `<option value="${a.v}" ${o.action===a.v?'selected':''}>${a.l}</option>`).join('')}
        </select>
        <div style="margin-top:5px;display:flex;align-items:center;gap:4px;">
          <input type="text" class="sch-input" style="width:50px;"
            id="sch76A5sec${slot.idx}_${o.id}" value="${o.sec}" maxlength="3" placeholder="sec">
          <span style="font-size:11px;color:#6c7086;">sec</span>
        </div>
      </div>
    `).join('');

    panel.innerHTML = `
      <div class="sch-edit-panel">
        <div class="sch-edit-title">Edit No.${slot.idx}</div>

        <div class="sch-field">
          <span class="sch-label">Schedule Mode</span>
          <div class="sch-radio-group">
            <label><input type="radio" name="sch76A5cyc" value="0" ${slot.cycle===0?'checked':''}> ONCE</label>
            <label><input type="radio" name="sch76A5cyc" value="2" ${slot.cycle===2?'checked':''}> Every Week</label>
            <label><input type="radio" name="sch76A5cyc" value="1" ${slot.cycle===1?'checked':''}> Every Day</label>
          </div>
        </div>

        <div class="sch-field" id="sch76A5WeekField" style="${slot.cycle===2?'':'display:none'}">
          <span class="sch-label">Weekly Select</span>
          <div class="sch-week-grid">${weekBtns}</div>
        </div>

        <div class="sch-field" id="sch76A5DateField" style="${slot.cycle===0?'':'display:none'}">
          <span class="sch-label">Date</span>
          <input type="text" class="sch-input" id="sch76A5date${slot.idx}"
            placeholder="YYYY/MM/DD" value="${slot.dateOnce}" style="width:140px;">
        </div>

        <div class="sch-field">
          <span class="sch-label">Time</span>
          <div class="sch-time-row">
            <select class="sch-select" id="sch76A5hh${slot.idx}" style="width:70px;font-size:16px;">
              ${[...Array(24).keys()].map(h=>`<option value="${h}" ${parseInt(slot.time)===h?'selected':''}>${String(h).padStart(2,'0')}</option>`).join('')}
            </select>
            <span style="font-size:18px;color:#cdd6f4;">:</span>
            <select class="sch-select" id="sch76A5mm${slot.idx}" style="width:70px;font-size:16px;">
              ${[...Array(60).keys()].map(m=>`<option value="${m}" ${parseInt(slot.time.split(':')[1])===m?'selected':''}>${String(m).padStart(2,'0')}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="sch-field">
          <span class="sch-label">Outlet Actions</span>
          <div class="sch-outlet-grid">${outletCards}</div>
        </div>

        <div class="sch-btn-row">
          <button class="sch-btn sch-btn-del" id="sch76A5Del">🗑 Delete</button>
          <button class="sch-btn sch-btn-cancel" id="sch76A5Cancel">Cancel</button>
          <button class="sch-btn sch-btn-save" id="sch76A5Save">💾 Save &amp; Apply</button>
        </div>
      </div>
    `;

    // Cycle mode toggle
    panel.querySelectorAll('input[name=sch76A5cyc]').forEach(r => {
      r.addEventListener('change', () => {
        const v = parseInt(r.value);
        panel.querySelector('#sch76A5WeekField').style.display = v === 2 ? '' : 'none';
        panel.querySelector('#sch76A5DateField').style.display = v === 0 ? '' : 'none';
      });
    });

    panel.querySelectorAll('.sch-week-btn').forEach(btn => {
      btn.addEventListener('click', () => btn.classList.toggle('sel'));
    });

    panel.querySelector('#sch76A5Save').addEventListener('click', () => {
      const cycleVal = parseInt(panel.querySelector('input[name=sch76A5cyc]:checked').value);
      slot.cycle = cycleVal;
      slot.weekdays = dayShort.map((_,i) =>
        !!panel.querySelector(`.sch-week-btn[data-wi="${i}"]`)?.classList.contains('sel'));
      slot.dateOnce = panel.querySelector(`#sch76A5date${slot.idx}`)?.value || '';
      const hh = panel.querySelector(`#sch76A5hh${slot.idx}`).value;
      const mm = panel.querySelector(`#sch76A5mm${slot.idx}`).value;
      slot.time = `${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}:00`;
      slot.outlets.forEach(o => {
        o.enabled = !!panel.querySelector(`#sch76A5cb${slot.idx}_${o.id}`)?.checked;
        o.action  = panel.querySelector(`#sch76A5act${slot.idx}_${o.id}`).value;
        o.sec     = panel.querySelector(`#sch76A5sec${slot.idx}_${o.id}`).value;
      });
      renderSch76A5List(container, slots, numOutlets, device);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('schedSave', {
        detail: { type: 'sch76A5', device, slots }
      }));
    });

    panel.querySelector('#sch76A5Del').addEventListener('click', () => {
      if (!confirm(`Delete schedule No.${slot.idx}?`)) return;
      const i = slots.findIndex(s => s.idx === slot.idx);
      if (i !== -1) slots.splice(i, 1);
      slots.forEach((s, n) => s.idx = n + 1);
      renderSch76A5List(container, slots, numOutlets, device);
      panel.innerHTML = '';
      document.dispatchEvent(new CustomEvent('schedDelete', {
        detail: { type: 'sch76A5', device, slotIdx: slot.idx }
      }));
    });

    panel.querySelector('#sch76A5Cancel').addEventListener('click', () => {
      panel.innerHTML = '';
      document.querySelectorAll('.sch-row').forEach(r => r.classList.remove('active'));
    });
  }

})();
