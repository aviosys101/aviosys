
window.addEventListener('DOMContentLoaded', () => {
    const replaceText = (selector, text) => {
      const element = document.getElementById(selector)
      if (element) element.innerText = text
    }
  
    for (const type of ['chrome', 'node', 'electron']) {
      replaceText(`${type}-version`, process.versions[type])
    } 

  })

// preload.js


  // const { contextBridge, ipcRenderer } = require('electron')
//  require('electron').contextBridge.executeInMainWorld('api', {
//   getDevices: () => ipcRenderer.invoke('get-devices'),
//   addDevice: (device) => ipcRenderer.invoke('add-device', device),
// })
  