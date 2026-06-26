const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron')
const path = require('path')
let win = null;

function createWindow () {
   win = new BrowserWindow({
    width: 850,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  win.webContents.openDevTools()
  win.loadFile('index.html')
}


// ═══════════════════════════════════════════════════════════════
// Encrypted WiFi sync server (AES-256-GCM, no extra npm packages)
// ═══════════════════════════════════════════════════════════════
const http   = require('http');
const fs     = require('fs');
const os     = require('os');
const crypto = require('crypto');

const SYNC_PORT     = 8765;
const SYNC_KEY_PATH = path.join(__dirname, 'sync-key.json');
let   syncServer    = null;
let   SYNC_KEY_HEX  = '';

function loadOrCreateKey() {
  try {
    const s = JSON.parse(fs.readFileSync(SYNC_KEY_PATH, 'utf8'));
    if (s.key && s.key.length === 64) return s.key;
  } catch(e) {}
  const key = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SYNC_KEY_PATH, JSON.stringify({ key }, null, 2));
  console.log('[sync] New encryption key saved to sync-key.json');
  return key;
}

// AES-256-GCM: IV(12) + AuthTag(16) + Ciphertext → base64
function encryptPayload(plaintext) {
  const key = Buffer.from(SYNC_KEY_HEX, 'hex');
  const iv  = crypto.randomBytes(12);
  const c   = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct  = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

function decryptPayload(b64) {
  const key = Buffer.from(SYNC_KEY_HEX, 'hex');
  const buf = Buffer.from(b64, 'base64');
  const d   = crypto.createDecipheriv('aes-256-gcm', key, buf.slice(0,12));
  d.setAuthTag(buf.slice(12, 28));
  return d.update(buf.slice(28)) + d.final('utf8');
}

function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets))
    for (const net of nets[name])
      if (net.family === 'IPv4' && !net.internal) return net.address;
  return '127.0.0.1';
}

function startSyncServer() {
  if (syncServer) return;
  SYNC_KEY_HEX = loadOrCreateKey();
  const dbPath = path.join(__dirname, 'deviceinfo.json');

  syncServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin',  '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Key');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    // Reject unknown clients
    if ((req.headers['x-sync-key'] || '') !== SYNC_KEY_HEX) {
      res.writeHead(401); res.end(JSON.stringify({ error: 'unauthorized' })); return;
    }

    if (req.url === '/sync' && req.method === 'GET') {
      try {
        const enc = encryptPayload(fs.readFileSync(dbPath, 'utf8'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ encrypted: enc }));
      } catch(e) { res.writeHead(500); res.end(JSON.stringify({ error: e.message })); }
      return;
    }

    if (req.url === '/sync' && req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const parsed   = JSON.parse(body);
          const plain    = parsed.encrypted ? decryptPayload(parsed.encrypted) : body;
          const incoming = JSON.parse(plain);
          const list     = Array.isArray(incoming) ? incoming : (incoming.devices || []);
          const existing = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
          const devices  = existing.devices || [];
          let added = 0, updated = 0;
          list.forEach(dev => {
            if (!dev.mac) return;
            const i = devices.findIndex(d => d.mac === dev.mac);
            if (i < 0) { devices.push(dev); added++; }
            else { Object.assign(devices[i], dev); updated++; }
          });
          fs.writeFileSync(dbPath, JSON.stringify({ devices }, null, 2));
          if (win) win.webContents.send('sync-received', { added, updated });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, added, updated }));
        } catch(e) { res.writeHead(400); res.end(JSON.stringify({ error: e.message })); }
      });
      return;
    }
    res.writeHead(404); res.end();
  });

  syncServer.listen(SYNC_PORT, '0.0.0.0', () =>
    console.log(`[sync] Ready on ${getLocalIP()}:${SYNC_PORT} (AES-256-GCM)`));
  syncServer.on('error', e => { console.error('[sync] error:', e.message); syncServer = null; });
}

ipcMain.handle('get-sync-info', () => {
  const ip = getLocalIP();
  return {
    ip, port: SYNC_PORT,
    url:    `http://${ip}:${SYNC_PORT}/sync`,
    key:    SYNC_KEY_HEX,
    qrData: `ippowersync://${ip}:${SYNC_PORT}?key=${SYNC_KEY_HEX}`
  };
});
// ═══════════════════════════════════════════════════════════════

app.whenReady().then(() => {
  createWindow()
  startSyncServer()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
win.webContents.on('did-finish-load', () => {
 //   win.webContents.send('lan_search', "searchering from main star");
  })
  
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

let edit_win = null;
ipcMain.on('open_edit_window', (event, arg) => {
  console.log(arg);
  event.reply('open_edit_window', 'open edit window ok');

  //const { BrowserWindow } = require('electron');
  edit_win = new BrowserWindow({ 
    // width: 500,
    // height: 600,
    show: false ,
    webPreferences: {
      //preload: path.join(__dirname, 'edit_preload.js'),
      nodeIntegration: true,
      contextIsolation: false
    }
  });
  edit_win.removeMenu();
  //edit_win.webContents.openDevTools()
  edit_win.loadFile('editor_mtk.html');
  edit_win.once('ready-to-show', () => {
    edit_win.webContents.send('load_data', arg);
    edit_win.show()
  })

})

ipcMain.on('close_edit_window', (event, arg) => {
  console.log(arg);
  edit_win.close();
})

require('update-electron-app')({
  repo: 'aviosys101/ipedit_update',
  updateInterval: '20 minutes',
  //logger: require('electron-log')
})

ipcMain.on('open-url', (event, url) => {
  console.log("get open-url msg",url)
  shell.openExternal(url);
});

ipcMain.on('go-back', () => {
  if (win && win.webContents.canGoBack()) {
    win.webContents.goBack();
  }
});
