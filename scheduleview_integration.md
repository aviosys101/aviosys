# scheduleview.js — Integration Guide

## MAC Routing Rules

| MAC prefix        | Schedule UI          | Device series          |
|-------------------|----------------------|------------------------|
| `00-32`           | `sch32` (IPS style)  | IPS9658PRT, IPS96xx    |
| `00-76-A`, `00-76-5` | `sch76A5` (OPWRT) | ATS9820, ATS9050       |
| `00-76` (others)  | `sch7620` (9820MT)   | IP POWER 9820MT, 7620  |

---

## 1. Include the script in your HTML

```html
<!-- In your renderer html, after jQuery if used -->
<script src="./scheduleview.js"></script>
```

---

## 2. Add the "Info" button in devicelist.js

In the row builder where you generate the device table row, add an info button:

```javascript
// Inside your row-render loop
const infoBtn = document.createElement('button');
infoBtn.textContent = 'ℹ️ Info';
infoBtn.className = 'dev-info-btn';
infoBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  openScheduleView(device);   // ← call scheduleview.js API
});
tdActions.appendChild(infoBtn);
```

---

## 3. Device object expected by `openScheduleView(device)`

```js
{
  mac:     "00-32-58-f0-01-84",   // used for routing
  ip:      "10.33.122.249",
  name:    "IPS9658PRT",
  outlets: 4,                     // number of outlet ports

  // Optional: pre-populated schedule data from the device
  schedules: {
    // sch32 style (00-32 devices)
    sch32: [
      {
        enabled: true,
        cycle: 0,                 // 0=once,1=every day,2=every week
        weekdays: [false,false,false,false,false,false,false],
        date: "2026-07-01",
        time: "08:00:00",
        outlet1: "1", delay1: 10,
        outlet2: "0", delay2: 10,
        outlet3: "3", delay3: 10,
        outlet4: "3", delay4: 10,
      },
      // up to 8 slots
    ],

    // sch7620 style (00-76 non-A/5 devices)
    sch7620: [
      {
        cycle: 0, dateOnce: "2026-07-01",
        dateFrom: "", dateTo: "",
        weekdays: [false,false,false,false,false,false,false],
        time: "07:03",
        p1_action: "0", p1_sec: "",
        p2_action: "0", p2_sec: "",
        // ... p3..p8
      },
    ],

    // sch76A5 style (00-76-A / 00-76-5 devices)
    sch76A5: [
      {
        cycle: 0, dateOnce: "2026/06/25",
        weekdays: [false,false,false,false,false,false,false],
        time: "04:00:00",
        p1_action: "0", p1_sec: "", p1_enabled: false,
        p2_action: "2", p2_sec: "", p2_enabled: true,
        // ... p3..p8
      },
    ],
  }
}
```

If `schedules` is absent, the view opens with empty/default slots.

---

## 4. Listening for Save / Delete events

```javascript
// In main renderer or devicelist.js
document.addEventListener('schedSave', (e) => {
  const { type, device, slots } = e.detail;
  // Serialize `slots` and HTTP POST/PUT to device.ip
  // Example for sch32:
  if (type === 'sch32') {
    sendSch32ToDevice(device.ip, slots);
  }
  if (type === 'sch7620') {
    sendSch7620ToDevice(device.ip, slots);
  }
  if (type === 'sch76A5') {
    sendSch76A5ToDevice(device.ip, slots);
  }
});

document.addEventListener('schedDelete', (e) => {
  const { type, device, slotIdx } = e.detail;
  // Send delete request to device
});
```

---

## 5. Parsing schedule data from the device

When you fetch schedule data from a device (e.g. via HTTP GET to the device IP),
convert the raw response into the `schedules` format above and attach it to
the device object before calling `openScheduleView(device)`.

### sch32 (GET /schedule.html or similar)
The device returns JSON or form data. Map fields like:
- `sch_enabled_N` → `enabled`
- `sch_cycle_N` → `cycle`
- `sch_week_N` → `weekdays` array
- `sch_date_N` → `date`
- `sch_time_N` → `time`
- `sch_act_N_M` → `outletM` (action value)
- `sch_dly_N_M` → `delayM`

### sch7620 / sch76A5 (io_sch_fn.js fetches from device)
The devices return a schedule array via their CGI endpoint.
Translate port fields `p6N_sch_action` → `pN_action` etc.

---

## 6. Closing programmatically

```javascript
closeScheduleView();
```
