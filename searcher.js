var ippower_list = []; 
let iputils = {};
const os = require('os');
const blueimpmd5 = require('blueimp-md5');
// const fetch = require( "node-fetch");
const fetch = require( "node-fetch").default;;
const { CookieJar } = require("tough-cookie");
const fetchCookie = require("fetch-cookie").default;
const jar = new CookieJar();
let cookieFetch; 
const { Low } = require('lowdb')
const { JSONFile } = require('lowdb/node')
const path = require('path') 
const file = path.join(__dirname, 'deviceinfo.json')
const adapter = new JSONFile(file)
const db = new Low(adapter, { devices: [] })
const dgram = require("dgram");
const brocast_dgram = require('dgram');
var listenpmsg=1;

var selmode='ipc'
var devicemac="";
var _batchMode = false;
var deviceip="";
var httpbusy = [];
var lastid="";
var editcmd = "";
var devicelist;
var Socketserver;
var edittimeoutId;
var repeattime=0;
 const { ipcRenderer } = require('electron')
    ipcRenderer.on('get-device', (event, message) => {
      const list = document.getElementById('deviceList');
      devices.forEach(device => {
         console.log(message);
        const li = document.createElement('li');
        li.textContent = JSON.stringify(device);
        list.appendChild(li);
      });
    });

 ipcRenderer.on('lan_search', (event, message) => {
          console.log(message);
          var msg = Buffer.from('IPQUERY,0');
          send_brocast(msg);
          var msg = Buffer.from('IPQUERY,0');
          send_brocast(msg);
        })

function mtk_server() {
    listenpmsg = 1;
    if (Socketserver) {
      consolelog("[mtk_server] socket already bound — reusing, listenpmsg=1");
      return;
    }
    Socketserver = dgram.createSocket("udp4");
    Socketserver.on("error", function (err) {
        if (err.code === 'EADDRINUSE') {
          consolelog("[mtk_server] EADDRINUSE — port 9999 already bound, discarding duplicate socket");
          try { Socketserver.close(); } catch(e) {}
          Socketserver = null;
          listenpmsg = 1;
          return;
        }
        consolelog("server error:\n" + err.stack);
        try { Socketserver.close(); } catch(e) {}
        Socketserver = null;
    })
    Socketserver.on("message", function (msg, rinfo) {
    const raw = msg.toString();
    const parts0 = raw.split(',');
    const isEditReplyUDP = (parts0.length === 10 || parts0.length === 8) &&
      (parts0[0]==='IPREPLY'||parts0[0]==='IPREPLYW'||parts0[0]==='IPREPLYS') &&
      parts0[1] !== '0';
    // Only log UDP for edit replies or IPv6 — suppress high-frequency scan noise
    if (isEditReplyUDP || parts0[0]==='IPREPLY_IPV6') {
      consolelog("[UDP IN]", rinfo.address + ":" + rinfo.port, raw.substring(0, 100));
    }
    if(listenpmsg){
      handleRecvData(raw, rinfo);
    } else {
      const parts = raw.split(",");
      const isEditReply = (parts.length === 10 || parts.length === 8) &&
        (parts[0] === "IPREPLY" || parts[0] === "IPREPLYW" || parts[0] === "IPREPLYS") &&
        parts[1] !== "0";
      if (isEditReply) {
        consolelog("[UDP] edit reply while listenpmsg=0 — routing");
        if (selmode === "ipc") { udpEditResponse(raw, rinfo); }
        else                   { checkInfo(parts); }
      } else {
        consolelog("[UDP] dropped (listenpmsg=0)");
      }
    }
    });

    Socketserver.on("listening", function () {
        var address = Socketserver.address();
        consolelog("server listening " +
            address.address + ":" + address.port);
    });

    Socketserver.bind(9999);

}
    // selmode = 'search'

function send_brocast(msg) {
  consolelog("[send_brocast] cmd:", msg.substring(0, 80), "selmode:", selmode);
  mtk_server();
  // Only disconnect MQTT if no device needs it — keeps internet-mode MQTT sessions alive
  const anyMQTTActive = window._mqttForceMode ||
    (typeof devicelist !== 'undefined' && devicelist.some(d => d.cmode && d.cmode.toLowerCase() !== 'lan'));
  if (mqttclient && mqttclient.connected && !anyMQTTActive) {
    mqttclient.end();
    consolelog("[send_brocast] MQTT disconnected (no active internet devices)");
  }
  send_brocast_mtk(msg);
  if (selmode === 'search') {
    xbody.innerHTML = '';
    global.ippower_list.length = 0;
    ippower_list = [];
    startAnimationS();
    let timeoutId = setTimeout(() => {
      clearTimeout(timeoutId);
      stopAnimationS();
      consolelog("Search Timeout — stop search!");
      listenpmsg = 0;
      refresh_search_table();
    }, 3000);
  }
}
function send_brocast_mtk(msg) {
  
    var port = 10000;
    var allhost = '255.255.255.255';
    var brocastAddrArray = getBrocastAddrArray();
    var brocast_addr;
   
    for(let i=0; i<brocastAddrArray.length; i++) {
        brocast_addr = brocastAddrArray[i];
        send_brocast_by_ip(brocast_addr, port, msg);
    }
    
    send_brocast_by_ip(allhost, port, msg);
}

function send_brocast_by_ip(brocast_addr, port, msg) {
  
    var client = brocast_dgram.createSocket('udp4');
   
    client.bind(function(){
        client.setBroadcast(true);        
    });
    var sendMsg = Buffer.from(msg, "latin1");
    try{
    client.send(sendMsg, 0, sendMsg.length, port, brocast_addr, function(err, bytes){
    //     if(err) {
    //         consolelog("send err",err);
    //         throw err;}
    //   //  consolelog('searching msg has been sent ' + bytes + ' bytes');
        client.close();
    });}
    catch(err)
    {
      consolelog("send brocast err",err)
    }
}
  
  //IPREPLY,0,00-76-23-00-00-20,192.168.31.123:80,255.255.255.0,192.168.31.1,IP_POWER,ON,v1.27_663
function handleRecvData(msgudp,oldadd) {
    var result = msgudp.split(",");
    consolelog("[handleRecvData] prefix=" + result[0] + " cmd=" + result[1] + " len=" + result.length + " selmode=" + selmode);
    if( result[1] == "0" || result.length == 9 || result.length == 7 ) {
      if (window._udpPreQuery) {
        // suppress per-packet log during pre-query
      } else {
        // scan reply — no per-packet log (too noisy); addInfo handles it silently
        addInfo(result);
      }
    } else if(result.length == 10 || result.length == 8) {
      if( result[0] === "IPREPLY" || result[0] === "IPREPLYW" || result[0] === "IMAGIAREPLY" || result[0] === "IPREPLYS") {
        consolelog("[handleRecvData] → edit reply, selmode=" + selmode + " status=" + result[7]);
        if(selmode === "ipc") { udpEditResponse(msgudp, oldadd); }
        else                  { checkInfo(result); }
      } else {
        consolelog("[handleRecvData] unrecognised prefix:", result[0]);
      }
    } else {
      // IPREPLY_IPV6 and other non-standard lengths handled by addInfo silently
      if (result[0] !== 'IPREPLY_IPV6') {
        consolelog("[handleRecvData] unhandled: prefix=" + result[0] + " len=" + result.length);
      }
    }
}

const fonts = [
  "Arial", 
  "Verdana", 
  "Tahoma", 
  "Georgia", 
  "Courier New", 
  "Trebuchet MS", 
  "Impact", 
  "Comic Sans MS", 
  "Times New Roman", 
  "Lucida Console"
];
function showmac(devmac) {
 return  '<div style="color: rgb('+ Math.floor(Math.random() * 256)+','+ Math.floor(Math.random() * 256)+','+ Math.floor(Math.random() * 256)+');font-size:'+ Math.floor(Math.random() * 20+30) +'px; font-family: '+ fonts[Math.floor(Math.random()* fonts.length)]+'" >'+devmac+'</div>'; 
}

 function addInfo(data) {
  
    if(data[2].substring(0,6).includes("0-90-")) {return;}
     var dev = devini();
     dev.mac = data[2].toUpperCase(); // optionally normalize if needed
   
      if ( selmode == 'ipc' ) // DeviceList page LAN search
      {
        deviceip = data[3].substring(0, data[3].indexOf(':'));
          console.log("appear",  dev.mac, "ip:",deviceip)
        if(devicemac== dev.mac)
        {   lastid = devicemac;
          console.log("find", devicemac, "ip:",deviceip)
           editError.innerHTML= `find ip:${deviceip}`;
          const index = devicelist.findIndex(dev => dev.mac ===  devicemac);
            devicelist[index].ipv4 = deviceip; 
            devicelist[index].netmask = data[4];
            devicelist[index].gateway = data[5]; 
            devicelist[index].devicename =  data[6];
            if (data.length == 9) {
            devicelist[index].dhcp = data[7];
            devicelist[index].fw = data[8].substring(0, 5);
            devicelist.bWifi = (data[0] === "IPREPLYW");
            db.data.devices= devicelist;
            db.write();
            drawEach(devicelist[index]);
             } else { consolelog("same IP!",deviceip);}
          devicemac="";
        }
        return;
      }
    if(selmode =="manual" && editMac.value == dev.mac)   {  addmyipedit(dev);  return } // editmenu lan serach    
  
  //======== LAN Search 
     aniText.innerHTML  += showmac(dev.mac);
     dev.cmode = "LAN"
      // Check if dev.mac already exists in ippower_list[]
    let foundIndex = -1;
    for (let i = 0; i < ippower_list.length; i++) {
        if (ippower_list[i].mac === dev.mac ) 
           {
            foundIndex = i;
            consolelog( "find same mac ",dev.mac, "index", foundIndex  )
            break;
           }
    }
    if (foundIndex == -1 ) //{ ippower_list[foundIndex] = dev; } // Overwrite existing object    
                    { 
                      foundIndex = ippower_list.length
                       ippower_list.push(dev); 
                    } // Add new object
  if(data[0] == "IPREPLY_IPV6"){
     // Strip brackets if present: "[2001:db8::1]" or "2001:db8::1" both work
     const _raw6 = data[3].trim();
     ippower_list[foundIndex].ipv6 = _raw6.startsWith('[')
       ? _raw6.substring(1, _raw6.indexOf(']') !== -1 ? _raw6.indexOf(']') : _raw6.length)
       : _raw6;
     const _rawgw = data[5] ? data[5].trim() : '';
     const _gw6 = _rawgw.startsWith('[')
       ? _rawgw.substring(1, _rawgw.indexOf(']') !== -1 ? _rawgw.indexOf(']') : _rawgw.length)
       : _rawgw;
     ippower_list[foundIndex].ipv6gw = _gw6 ? '['+_gw6+']' : '';
   // consolelog("find ipv6:",data)
   //   consolelog("find ipv6gw:",ippower_list[foundIndex].ipv6gw)
   
  } else {   
  if(data[0] == "IPREPLY")
  {
      ippower_list[foundIndex].devicename = data[6];
      ippower_list[foundIndex].ipv4 = data[3].substring(0, data[3].indexOf(':'));
      ippower_list[foundIndex].lanPort = data[3].substring(data[3].indexOf(':') + 1);
      ippower_list[foundIndex].netmask = data[4];
      ippower_list[foundIndex].gateway = data[5];
    if (data.length == 9) {
        ippower_list[foundIndex].dhcp = data[7];
        ippower_list[foundIndex].fw = data[8].substring(0, 5);
    }
  } else {if(data[0] == "IPREPLYS")
  {
      ippower_list[foundIndex].ipv4s = data[3].substring(0, data[3].indexOf(':'));
      ippower_list[foundIndex].lanPorts = data[3].substring(data[3].indexOf(':') + 1);
      ippower_list[foundIndex].netmasks = data[4];
      ippower_list[foundIndex].gateways = data[5];
    if (data.length == 9) {
        ippower_list[foundIndex].dhcps = data[7];
        if(!ippower_list[foundIndex].fw) ippower_list[foundIndex].fw = data[8].substring(0, 5);
    }
  } else {if(data[0] == "IPREPLYW")
  {
  ippower_list[foundIndex].ipv4w = data[3].substring(0, data[3].indexOf(':'));
  ippower_list[foundIndex].netmaskw = data[4].substring(0, data[4].indexOf(':') !== -1 ? data[4].indexOf(':') : data[4].length);
  ippower_list[foundIndex].gatewayw = data[5].substring(0, data[5].indexOf(':') !== -1 ? data[5].indexOf(':') : data[5].length);
  ippower_list[foundIndex].dhcpw = data[7];
   ippower_list[foundIndex].fw = data[8].substring(0, 5);
  }
  }}}
 
  

   
}
function devini(){
  return {
        mac: "00-00-00-00-00-00",ipv4: "",ipv4w: "",ipv4s: "", lanPort:"80", lanPorts:"80", netmask: "255.255.255.0", netmaskw: "255.255.255.0",netmasks:"255.255.255.0",gateway: "",gatewayw: "",gateways:"", devicename: "", dhcp: "", dhcpw: "",dhcps:"", fw: "",boot: "", ipv6: "", ipv6gw: "", wanip: "", wanPort: "", sport: "",
        dns: "", protocols: "########", netsetup: "#####", lan2: "###",type: "", mdns: "", mport: "", textRecord: "",Raddr: "", domain: "", ssid: "",
        inuse: "1",mqttprotocol: "#######",username: "admin",password: "12345678",ddns: "",cmode: "",productURL: "",listid: 0,lasttime: "",initdate: "",uptime: "",
        httpstatus: "",cntenable: "",cntstatus: "",ipsenable: "",ipsstatus: "",snmp: "###########", rule: "#########", interop: "#########",
        smtp: "#########",country:"",city:"",remark: "",arMail: ";;;;;;;;", arBeep: ";;;;;;;;",arPName: ";;;;;;;;", arPVal: ";;;;;;;;",
        arPDef: ";;;;;;;;",arWol: ";;;;;;;;", arSol: ";;;;;;;;", schedules: "##############################", schedulesT: "##############################",
        ping_address: "########",ping_config: "########", ping_timeX: "########",ping_lanrule: "########",syslog: "",bWifi:false, btnv:[2,2,2,2,2,2,2,2]
   } 
} 
function checkInfo(data) {
   
    if(data.length != 8 && data.length != 10) {
        return;
    }
    var replyTypeStr;	       
    replyTypeStr = data[1];
    var reply;
    try{
        replyTypeStr = replyTypeStr.trim();
        reply = parseInt(replyTypeStr);
    }catch(e) {
        reply = 0;
    }
  var dev = devini();  
    dev.mac = data[2];  
    dev.ipv4 = data[3];
    dev.netmask = data[4];
    dev.gateway = data[5];
    dev.devicename = data[6];
    dev.devReply = data[7];
    if(data.length == 10) {
        dev.dhcp =  data[8];
    }else {
        dev.dhcp = "";
    }
    if( data[0] == "IPREPLY") {
        dev.bWifi = false;
    }else if(data[0] == "IPREPLYW") {
        dev.bWifi = true;
    }
    var tempt = data[3].substring(data[3].indexOf(':')+1, data[3].length);
    try{
        tempt = tempt.trim();
        dev.wanPort =  parseInt(tempt);
    }catch(e) {
        dev.wanPort = 8080;
    }
    
    var msg = dev.devicename;
    var myDate = new Date();
    msg = myDate.toLocaleString( ) + " " + msg; 
    switch(reply) {
    case 1:
        msg += " IP/Netmask/Gateway ";
        break;
    case 3:
        msg += " " + "device name" + " "; 
        break;
    case 4:
        msg += " " + "port" + " ";
        break;
    case 5:
        msg += " DHCP ";
        break;
    default:
        msg += " " + "network settings" + " ";
        break;	
    }
    dev.devReply = dev.devReply.toLowerCase();
  
    if(dev.devReply == "success") {
        msg += "update successfully. Device is performing the operation, later will update the device list, please wait...";
        consolelog(msg);
        const udpOv = window._udpEditOverlay;
        if (udpOv && udpOv._countdownTick) {
          clearInterval(udpOv._countdownTick);
          udpOv._countdownTick = null;
          const arc = udpOv.querySelector('#udpArc');
          const secSpan = udpOv.querySelector('#udpCountSec');
          if (arc) { arc.style.stroke = '#89b4fa'; arc.style.strokeDashoffset = '0'; }
          if (secSpan) { secSpan.textContent = '✓'; }
          const waitLabel = udpOv.querySelector('#udpEditMsg div > div:last-child');
          if (waitLabel) waitLabel.textContent = '✅ Reply received — rescanning…';
          setTimeout(() => {
            if (udpOv && udpOv.parentNode) { udpOv.remove(); window._udpEditOverlay = null; }
          }, 4000);
        }
        listenpmsg = 1;
        send_brocast('IPQUERY,0');
    } else {
        msg += " update Failed";
        consolelog(msg);
        const udpOv = window._udpEditOverlay;
        if (udpOv) {
          const waitLabel = udpOv.querySelector('#udpEditMsg div > div:last-child');
          if (waitLabel) { waitLabel.style.color = '#f38ba8'; waitLabel.textContent = '❌ Device replied: FAILED'; }
        }
    }
}

function devicepic( htmac){

    devtype =  htmac.substring(0,9).toLowerCase()
imgSrc =  '/image/default.png'
       switch( devtype)
       {
            case '00-92-55-':
            imgSrc = './image/p9255.png'
            bgcol= "rgba(120,60,60,0.5)"; 
            num = 1
            break
            case '00-92-56-':
            imgSrc = './image/p9255.png'
             bgcol= "rgba(30,130,70,0.5)"; 
            num = 1
            break
            case '00-32-55-':
            imgSrc = './image/p9655.png' 
            bgcol= "rgba(30,100,100,0.5)"; 
            num = 1
            break
            case '00-76-55-':
            imgSrc = './image/p9855.png'
            bgcol= "rgba(100,30,100,0.5)";
            num = 1
            break
            case '00-76-56-':
            imgSrc = './image/p9855p.png'
            bgcol= "rgba(100,100,30,0.5)";
            num = 1
            break
            case '00-92-58-':
            imgSrc = './image/p9258D.png'
            bgcol= "rgba(30,30,100,0.5)";
            num = 4 
            break
            case '00-76-58-':
            imgSrc = './image/p9858.png'
            bgcol= "rgba(30,100,30,0.5)";
            num = 4
            break
            case '00-76-50-':
            imgSrc = './image/p9850.png'
            bgcol= "rgba(30,80,120,0.5)";
            num = 4
            break
            case '00-32-58-':
            imgSrc = './image/p9658D.png'
            bgcol= "rgba(20,20,70,0.5)";
            num = 4
            break
            case '00-76-25-':
            imgSrc = './image/p9825.png'
            bgcol= "rgba(80,120,80,0.5)";
            num = 4
            break
            case '00-76-20-':
            imgSrc = './image/p9820.png'
            bgcol= "rgba(120,30,80,0.5)";
            num = 8
            break
            case '00-76-28-':
            imgSrc = './image/p9828.png'
            bgcol= "rgba(30,120,120,0.5)";
            num = 2
            break
            case '00-76-60-':
            imgSrc = './image/p9860.png'
            bgcol= "rgba(120,80,30,0.5)";
            num = 8
            break
            case '00-76-a4-':
            imgSrc = './image/pA9050.png'
            bgcol= "rgba(90,70,30,0.5)";  
            num = 4
            break
            case '00-76-a5-':
            imgSrc = './image/pA9050.png'
            bgcol= "rgba(80,80,30,0.5)";  
            num = 4
            break
            case '00-76-a7-':
            imgSrc = './image/pA9820.png'
            bgcol= "rgba(80,150,30,0.5)"; 
            num = 8
            break
            case '00-76-a8-':
            imgSrc = './image/pA9820.png'
            bgcol= "rgba(80,150,30,0.5)"; 
            num = 8
            break
            default: 
            imgSrc = ''
            bgcol= "rgba(100,100,100,0.8)";
            num = 0
            break
       }
   

return  [imgSrc, num,bgcol]
} 

function createEditWindow(dev) {
   
    const { ipcRenderer } = require('electron');
    ipcRenderer.on('open_edit_window', (event, arg) => {
        consolelog("ipcRender.on:",arg);
    });
    ipcRenderer.send('open_edit_window', dev);

}

function getBrocastAddrArray() {
    var brocastIP;
    var brocastAddrArray = [];
    var ifaces=os.networkInterfaces();
    //consolelog(ifaces);

    for (var dev in ifaces) {
        let iface = ifaces[dev];

        for (let i = 0; i < iface.length; i++) {
            let {family, address, netmask, internal} = iface[i];

            if (family === 'IPv4' && address !== '127.0.0.1' && address !== '0.0.0.0' && !internal) {
        
                var netAddr = iputils.getNetAddress(address,netmask);
                var localNum = iputils.getLocalNumber(netmask);
                var brocastIP = iputils.getBroadcastAddress(netAddr, localNum);
                brocastAddrArray.push(brocastIP);
            }
        } 
    }
    return brocastAddrArray;
}


iputils.getNetAddress = function(ip, subnetMask) {
    var ip_str = '';
    var ip_arr = ip.split(".");
    var mask_arr = subnetMask.split(".");

    var ip2 = Number(ip_arr[2]);
    var ip3 = Number(ip_arr[3]);
    var mask2 = Number(mask_arr[2]);
    var mask3 = Number(mask_arr[3]);
 
    ip_str=(ip2&mask2)+"."+(ip3&mask3);
    ip_str = ip_arr[0]+"."+ip_arr[1]+"."+ip_str;
    return ip_str;
}

//获取广播地址
iputils.getBroadcastAddress = function(netAddress, localNumber){
	var netArr = netAddress.split(".");
	var length = netArr.length;
	var more = localNumber%8;
	var except = parseInt(localNumber/8);
	if(more!=0)
		++except;
	except = length - except;
	for(var i=except;i<length;i++) {
		var netPart = Number(netArr[i]);
		var temp = iputils.convertBinary(netPart);
		if(""==temp) {
			temp="00000000";
		}
		if(i==except) {
			if(more==0) {
				temp="11111111";
			}else {
				temp = temp.substring(0,8-more)+iputils.getNumber(more);
			}
			var result = Number(temp);
			result = iputils.binaryToDecimal(result);
			netArr[i]=result+"";
		}else {
			netArr[i]="255";
		}
	}
	return netArr.join(".");
}

//获取主机位0的个数
iputils.getLocalNumber = function(subnetMask){
    var maskArr = subnetMask.split(".");
    var length = maskArr.length;
    for(var i=0;i<length;i++) {
        var maskPart = Number(maskArr[i]);
        var temp = iputils.convertBinary(maskPart);
        if("11111111"!=temp) {
            var index = temp.lastIndexOf("1")+1;
            var result = (8-index)+(length-i-1)*8;
	    return result;
	}
    }
    return 0;
}
//转成二进制
iputils.convertBinary = function(sum){
    var binary = "";
    while (sum != 0 && sum != 1) {
	    binary=binary.slice(0,1)+(sum % 2)+binary.slice(1)
        sum = parseInt(sum / 2);
        if (sum == 0 || sum == 1) {
        	binary=binary.slice(0,1)+(sum % 2)+binary.slice(1)
        }
    }
    return binary.toString();
}
//获取1的字符串
iputils.getNumber = function(number){
	var result = "";
	for(var i=0;i<number;i++) {
		result="1"+result;
	}
	return result;
}

//二进制转十进制
iputils.binaryToDecimal = function(binaryNumber){
    var decimal = 0;
    var p = 0;
    while(true){
      if(binaryNumber == 0){
	    break;
      }else {
	    var temp = binaryNumber%10;
	    decimal += temp*Math.pow(2, p);
	    binaryNumber = parseInt(binaryNumber/10);
	    p++;
       }
    }
    return decimal;
}
 
async function addAllDevices() {
  if (!ippower_list.length) { alert('No devices found yet.'); return; }

  // Snapshot the list so forEach isn't affected by splices inside addDeviceInfo
  const toAdd = ippower_list.slice();

  // Apply default credentials and save all devices to DB first
  toAdd.forEach(dev => {
    if (['00-76-55','00-76-56','00-76-A4','00-76-A5','00-76-A7','00-76-A8']
        .some(p => dev.mac.substring(0,8).toUpperCase() === p.toUpperCase())) {
      dev.username = 'root';
    }
    const idx = devicelist.findIndex(x => x.mac === dev.mac);
    if (idx < 0) { devicelist.push(dev); }
    else         { Object.assign(devicelist[idx], dev); }
  });
  db.data.devices = devicelist;
  db.write();

  // Now fetch extended HTTP info for each device, same as individual add
  for (const dev of toAdd) {
    const emac = dev.mac;
    DevAnimation(`find${emac}`);
    let animTimeout = setTimeout(() => {
      stopDevAnimation(`find${emac}`);
   
    }, 4000);

    try {
      const stst = await getinfo(emac);
      clearTimeout(animTimeout);
      stopDevAnimation(`find${emac}`);
      if (stst) {
        consolelog(emac, "getinfo ok");
      } else {
        consolelog(emac, "getinfo failed — saved anyway");
      }
    } catch(e) {
      clearTimeout(animTimeout);
      stopDevAnimation(`find${emac}`);
      consolelog(emac, "getinfo error:", e);
    }

    // Remove card from DOM and ippower_list
    const card = document.getElementById(`find${emac}`);
    if (card) card.remove();
    const listIdx = ippower_list.findIndex(d => d.mac === emac);
    if (listIdx !== -1) ippower_list.splice(listIdx, 1);
  }

  // Refresh the toolbar / empty-state in search view
  refresh_search_table();
}

  function refresh_search_table() {
    // xbody.style.visibility="visible";
       xbody.style.opacity="1";  
    xbody.innerHTML = ''

    // ── Add All toolbar ──────────────────────────────────────
    if (ippower_list.length > 0) {
      const bar = document.createElement('div');
      bar.className = 'view-toolbar';
      bar.innerHTML =
        `<span style="font-size:12px;opacity:.7">${ippower_list.length} device(s) found</span>` +
        `<button class="tb-btn tb-addall" onclick="addAllDevices()" `+
        `style="margin-left:12px">&#x2795; Add All to Device List</button>`;
      xbody.appendChild(bar);
    }

    ippower_list.forEach( async (dev, i) => {
    var comp = 0
    var change = "";
    var hwanip="";
    var hipv6="";
    var hipv4="";
    var hgateway="";
    var hnetmask="";
    var hdhcp="";
    var hcountry="";
    var hremark="";
    const card = document.createElement("div");
    card.className = "device-card";
    card.id = `find${dev.mac}`;
    const index = devicelist.findIndex(devl => devl.mac ==  dev.mac);
    if (index !== -1) { 
      // comp = 1, consolelog(`${dev.mac} received`)
      // if( dev.mac == '00-32-55-00-00-80') {
      //   consolelog("test inuse");  }
  
    var  cdev = devicelist[index];                      
    if(cdev){ if(cdev.ipv4 !== dev.ipv4 ) {   const oldIpv4 = cdev.ipv4;
                                                  cdev.ipv4 = dev.ipv4;  
                                                   if(dev.wanip!==""){cdev.wanip= dev.wanip; }                
                                                  change =`<div class="change">&#x1F504; ${oldIpv4} &#x2192; ${dev.ipv4}</div>`
                                                  db.data.devices = devicelist;
                                                  db.write();
                                                  drawEach(cdev);
                                         }else {   change ='<div class="same"></div>';}}
                       }  else {  change = '<div class="change"> New!</div>';   }

    if(dev.wanip){ hwanip=`<h3>http://${dev.wanip}:${dev.wanPort}</h3>`;} 
    if(dev.ipv6){ hipv6=`<a href="http://[${dev.ipv6}]:${dev.lanPort||'80'}" target="_blank" rel="noopener"><h4>[${dev.ipv6}]:${dev.lanPort||'80'}</h4></a>`;}
    if(dev.ipv4){  hipv4=`<h3 class=${checkIP(dev.ipv4)} id='url${dev.ipv4}'>${dev.ipv4}:${dev.lanPort}</h3>`;}
    var hipv4s = "";
    if(dev.ipv4s){ hipv4s=`<h3 class=${checkIP(dev.ipv4s)} id='url${dev.ipv4s}' style="color:#fab387;">🔌 LAN2: ${dev.ipv4s}:${dev.lanPorts||dev.lanPort}</h3>`;}
      const add = `<a class='dev_url' href="http://${dev.ipv4}:${dev.lanPort}">http://${dev.ipv4}:${dev.lanPort} </a>`;
  
    var hipv4w="";
    if(dev.ipv4w){ hipv4w=`<h3 class=${checkIP(dev.ipv4w)} style="color:#7af">📶 WLAN: ${dev.ipv4w}</h3>`;}
    if(dev.gateway) {hgateway= `<h3>Gatway: ${dev.gateway}</h3> `;}
    if(dev.netmask) {hnetmask= `<h3>Netmask: ${dev.netmask}</h3>`;}
    if(dev.dhcp)  { hdhcp=  `<onl>${dev.dhcp.includes("ON") ? " DHCP " : " Static"}</onl>`;}
    if(dev.country|| dev.hcity ){ hcountry = `<h3>${dev.city} , ${dev.country}</h3>`}
    if(dev.remark){ hremark= `<p>${dev.remark}</p>`}
    let hmdns=`<h3><a class="dev_mdns" id='url${smdns(dev.mac,dev.lanPort)}' >${smdns(dev.mac,dev.lanPort)}</a></h3>`
    const devimg = `<div class="adding" id="add${dev.mac}"><img   src="${devicepic(dev.mac)[0]}" alt="device" style="background-color:${devicepic(dev.mac)[2]}"></div></div>`;           
     //const addbtn =  `<div class="editbtn" id="Editbtn${dev.mac}">Edit</div>`

 
     card.innerHTML = `
       ${change} <div class='eTitle'>${dev.devicename}</div>
        <div class="efw"> ${dev.fw.substring(0,5)}</div>
     
        ${devimg}
      <div class="blk" > <div class= "info"> 
           <div class= "lname">  ${dev.mac} </div>
           ${hipv4}
           ${hipv4s}
           ${hipv4w}
           ${hmdns}
           ${hdhcp}
        </div></div>
       ${hcountry}
       ${hwanip}
       ${hipv6}

        <div class= "lname">  ${add} </div>
      <div> ${hgateway}</div>
       ${hnetmask}
        <div class= "delcard" id = "deletefound${dev.mac}">🗑</div>
        <div id="msg${dev.mac}"></div>
       `;
//  <div class="blk"><div class="adding"></div></div>
       
    xbody.appendChild(card);
    // Add click listener directly on the card
    card.addEventListener("click", async (e) => {
        e.preventDefault(); // Prevent default click behavior
     // showContextMenu(e.pageX, e.pageY); // no show? 
        // ignore clicks on the anchor <a> link
    
        eid = e.target.id;
        if(eid === "") { eid= e.currentTarget.id;}
        consolelog("click eid",eid)
       if(eid.includes('url')){
        ipcRenderer.send('open-url', "http://"+document.getElementById(eid).innerHTML);
        return;
       }
        // if (document.getElementById(eid).closest('a')){ return; }
     if ( eid.includes("add")) {
    if(document.getElementById(e.currentTarget.id).className == 'device-card saving'){  lastid =eid; return; }
     emac = eid.split("add")[1]
      addDeviceInfo(emac);
     }
      
      if ( eid.includes("deletefound")){
                emac = eid.split("deletefound")[1]
                consolelog("click",emac, "delete! ")
                const index =  ippower_list.findIndex(fdev => fdev.mac ===  emac);
                if (index !== -1) {  ippower_list.splice(index, 1); 
                 document.getElementById(`find${dev.mac}`).remove();
                 }}
      if ( eid.includes("Editbtn")){
                emac = eid.split("Editbtn")[1]
                consolelog("click",emac, "edit! ")
                const index =  ippower_list.findIndex(fdev => fdev.mac ===  emac);
      }          
    });

      
});

}

async function addDeviceInfo(emac){
        const adddevice = ippower_list.find(dev => dev.mac == emac );
        if(adddevice){
        if(adddevice.mac.substring(0,8) == "00-76-55" || adddevice.mac.substring(0,8) == "00-76-56" || adddevice.mac.substring(0,8) == "00-76-A4" || adddevice.mac.substring(0,8) == "00-76-A7" || adddevice.mac.substring(0,8) == "00-76-A5" || adddevice.mac.substring(0,8) == "00-76-A8")
              { adddevice.username = "root" }
         consolelog("Reading OPWRT. ",emac," information...")
        if(devicelist.length>0)
              {   let index =  devicelist.findIndex(d => d.mac === emac )
                  if (index !== -1){
                    devicelist[index] = adddevice;
                    consolelog(emac, "update ! ",devicelist.length,devicelist);
                    }else{
                      devicelist.push(adddevice)
                      consolelog(emac, "save ! ",devicelist.length,devicelist);
             }}
          else{
                 devicelist.push(adddevice)
                 consolelog(emac, "save !",devicelist.length,devicelist);
           }
            db.data.devices= devicelist;
              db.write();
        DevAnimation(`find${emac}`);
        let timeoutId = setTimeout(() => {
        clearTimeout(timeoutId);
        stopDevAnimation(`find${emac}`);
        consolelog("Add Timeout1 10000  stop add! ");    
        },4000);  
       var stst;
        if(selmode == "search"){ stst= await getinfo(emac);  } else stst = true;
       
       if ((stst ||  document.getElementById(`find${emac}`).value == -1))
       { consolelog(emac,"getinfo ok"); 
          //  document.getElementById(`find${emac}`).style.backgroundColor = "" ;//rgba(187, 226, 30, 0.8)")       
               const index = ippower_list.findIndex(dev => dev.mac ===  emac);
              ippower_list.splice(index, 1);    
            
              let timeoutId1 = setTimeout(() => {
              clearTimeout(timeoutId);
              clearTimeout(timeoutId1);
              if( document.getElementById(`find${emac}`))
                    {    stopDevAnimation(`find${emac}`);
                        document.getElementById(`find${emac}`).remove();
                     }
              consolelog("Add Timeout2 800 stop add! ");    
              },800);} 
           else { 
           document.getElementById(`find${emac}`).value = -1
           document.getElementById(`find${emac}`).style.backgroundColor=  "rgba(150,0,0,0.5)";
           document.getElementById(`msg${emac}`).innerHTML="Force Save!?"
            consolelog (emac," stst:",stst); }
            } // end of add device
            else{  refresh_search_table();  } // not find on list 

}
 
async function getinfo(gmac){ 
     gdev =  devicelist.find(dev => dev.mac === gmac );
     consolelog("getinfo gdev.ipv4",gdev.ipv4 );
try {
        if( gmac.substring(0,6) == "00-76-"  && gmac.substring(0,8) != "00-76-55"  && gmac.substring(0,8) != "00-76-56"  && gmac.substring(0,7) != "00-76-A" )
        {  // 7688SDK  get NVRAM
            const res= await httpPost(`http://${gdev.ipv4}/cgi-bin/ExportSettings.sh`,gdev.username,gdev.password,  "Export=Apply" ) 
            if(res.status==401)
            {
              consolelog("SDK UnAuthorization!! mac:", gmac ,"ip:", gdev.ipv4,"NVRAM err"  ) 
                 let title="Authorization Required"       
                      editError.innerHTML=  "Unauthorized.";
                     showEditMenu(gmac,"getpower",title)
                    return false;
            }
            if (res.status == 200) 
            {  parse98nvram(res.msg,gmac); 
             consolelog("read NVRAM OK!");
            //  consolelog("Response:", res.text.substring(0,400));
            const enok=  enableCNT(gmac,1)
             return true;
            }
         }else {
        if( gmac.substring(0,8) == "00-76-55"  || gmac.substring(0,8) == "00-76-56"  || gmac.substring(0,7) == "00-76-A" ){ 
          // OPWRT entry each page 
          
          cookieFetch = fetchCookie(fetch, jar);
        const res =  await FetchLuciPage(gmac,gdev.username,gdev.password);

        if(res){    enableCNT(gmac,1)   }
        return res;
        } else{
        // esp32 entry  
        if( gmac.substring(0,6) == "00-32-" ){
        let esptoken = getoken( gdev.username, gdev.password )
        // consolelog( gdev.username, gdev.password ,"esptoken",esptoken)
        const res= await httpGet(`http://${gdev.ipv4}/ipservice.html?AuthToken=${esptoken}`,gdev.username,gdev.password) 
        console.log("httpget code=",res.status);
        if(res.status === 200)
        { 
            if(res.msg.includes("IP9658 Password Error" ||  res.msg.includes("Timeout")  )){ 
               let title="Authorization Required"
                 consolelog("res ESP  UnAuthorization!! mac:", gmac ,"ip:", gdev.ipv4,"ipservice err"  ) 
                 
                      editError.innerHTML=  "Unauthorized.";
                
                     showEditMenu(gmac,"getpower",title)
                    return false;
                } 
        
        parseEspcnt(res.msg,gmac);
        consolelog("read ipservice OK!", gmac)
      
        const res1= await httpGet(`http://${gdev.ipv4}/iocontrol.html?AuthToken=${esptoken}`,gdev.username,gdev.password) 
        if(res1.status === 200)
        {
        parseEspio(res1.msg,gmac);
        consolelog("read i/o config OK!", gmac)
        const res2= await httpGet(`http://${gdev.ipv4}/schedule.html?AuthToken=${esptoken}`,gdev.username,gdev.password) 
         if(res2.status === 200){
        parseEspsch(res2.msg,gmac);
        const res3= await  httpGet(`http://${gdev.ipv4}/ping.html?AuthToken=${esptoken}`,gdev.username,gdev.password) 
        if(res3.status === 200){
        parseEspping(res3.msg,gmac);
        consolelog("read ping OK!", gmac)
        const res4= await httpGet(`http://${gdev.ipv4}/mail.html?AuthToken=${esptoken}`,gdev.username,gdev.password) 
        parseEspmail(res4.msg,gmac);
        consolelog("read schedule OK!", gmac)
        }}}}}}}
          enableCNT(gmac,1)
        consolelog("getinfo complete ",gmac)
         return true
      }
    catch(e)
     { consolelog("getinfo err ",e )
       return false
      }
}
 
function getoken(user, pass) {
  const rnd = Math.floor(1000000000000000 + Math.random() * 8000000000000000).toString();
  const upass = `${user}${pass}${rnd}`;
  const hash = crypto.createHash('md5').update(upass).digest('hex');
  return hash;
}

async function httpPost(url, username, password, bodyData) {
    consolelog("httpPost URL:",url, username,password  ,bodyData )  // base64 encode
      const credentials = btoa(`${username}:${password}`);  // base64 encode
  const headers = {
    "Authorization": `Basic ${credentials}`,
    "Content-Type":  (typeof bodyData === 'string')? 'application/x-www-form-urlencoded': "application/json"
  };

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: headers,
      body: bodyData
    });
    const res = {};
     res.status = response.status;
     res.msg = await response.text(); // or .json() if expecting JSON

 //if(response.msg.includes('<form action="/login.cgi" method="post">') && response.msg.includes('IP9258E Login'))// esp32 password err
   //   {  response.msg ="IP9658 Password Error"  } 

    return res;
  } catch (err) {
    consolelog(url,"httpPOST failed:", err );
    return false;
  }
}      
 
async function httpGet(url, username, password) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  const requestInfo = {
  controller,
  reason: `${url} timeout`}
    consolelog("httpGet URL:",url, username,password )
  const credentials = btoa(`${username}:${password}`);  // base64 encode
  const headers = {
    "Authorization": `Basic ${credentials}`,
    "Content-Type":  'application/x-www-form-urlencoded'
  };
    var errmsg={'url':url,'msg':"err"}
  try {
      const response = await fetch(url, {
      method: "GET",
      headers: headers,
      signal: controller.signal
    });
    response.msg = await response.text(); // or .json() if expecting JSON
    if(response.msg.includes('<form action="/login.cgi" method="post">') && response.msg.includes('IP9258E Login'))// esp32 password err
      {  response.msg ="IP9658 Password Error"  } 
    return response;
  } catch (err) {
    consolelog(url,"httpGET failed:", err );
    errmsg.msg=err.message;
    return errmsg
   
  }
    consolelog(url,"httpGet clear timeoutID",timeoutId )
    clearTimeout(timeoutId);
}
 
async function FetchLuciPage(gmac, username, password) {
    gdev =  devicelist.find(dev => dev.mac === gmac );
   let myip = gdev.ipv4 
 try{
  let res = await cookieFetch(`http://${myip}/cgi-bin/luci/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `luci_username=${encodeURIComponent(username)}&luci_password=${encodeURIComponent(password)}`
  });
   res.msg = await res.text();
  if (!res.ok) {    
    if(res.status==403){
    if(res.msg.includes("Invalid username and/or password!"))
    {
               let title="Authorization Required"
                 consolelog("OPWRT  UnAuthorization!! mac:", gmac ,"ip:", gdev.ipv4,"ipservice err"  ) 
      
                      editError.innerHTML=  "Unauthorized.";
                     showEditMenu(gmac,"getpower",title)
                     return false;
           } 
    }
    else{
    consolelog("Luci res login❌ ", res.status);  return false; }}
  consolelog("login ok!",myip);
   parseOPWRTio(res.msg,gmac);
  let res1 = await cookieFetch(`http://${myip}/cgi-bin/luci/admin/services/ipservice`);
  if (!res1.ok) { consolelog("Luci res1 ips ❌ ", res1.status);  return false; }
  res1.msg = await res1.text();
    consolelog("read ipservice ok!",myip);
    parseOPWRTcnt(res1.msg,gmac)

  let res2 = await cookieFetch(`http://${myip}/cgi-bin/luci/admin/powercontrol/Scheduler`);
  if (!res2.ok) { consolelog("Luci res2 sch ❌ ", res2.status);  return; false}
  res2.msg = await res2.text();
    consolelog("read schedule ok!",myip);
   parseOPWRTsch(res2.msg,gmac)
   
  let res3 = await cookieFetch(`http://${myip}/cgi-bin/luci/admin/powercontrol/Ping`);
  if (!res3.ok) { consolelog("Luci res3 ping❌ ", res3.status);  return; false}
  res3.msg = await res3.text();
    consolelog("read ping OK!",myip);
  parseOPWRTping(res3.msg,gmac)
 return true

}
catch(err){ 
    consolelog("Luci err",err )
    return false }
}
async function parseEspmail(payload,gmac)
{

 gdev =  devicelist.find(dev => dev.mac === gmac );
     
 gdev.smtp = payload.split("var vFrom = '")[1].split("';")[0]+ "#"+
 payload.split("var vTo = '")[1].split("';")[0]+ "#"+
 payload.split("var vServer = '")[1].split("';")[0]+ "#"+
 payload.split("var vPort = '")[1].split("';")[0]+ "#"+
 payload.split("var vUser = '")[1].split("';")[0]+ "##"+
 payload.split("var vTls = '")[1].split("';")[0]+ "#"+
 payload.split("var vTo = '")[1].split("';")[0]+ "##"+
 
 consolelog("parse mail ", gdev.mac );
 
}
async function parseEspping(payload,gmac)
{
     gdev =  devicelist.find(dev => dev.mac === gmac );
     var pingadd = ""
     var pingconfg = ""
for(i=0;i<4;i++){
     pingadd = pingadd +  payload.split(`ping_address[${i}]='`)[1].split("';")[0]+"#"
     pingconfg = pingconfg +  payload.split(`ping_config[${i}]= '`)[1].split("';")[0]+"#"
    }
gdev.ping_address = pingadd;
gdev.ping_config = pingconfg;
gdev.ping_timeX =  payload.split(`var ping_timeX='`)[1].split("';")[0];
  consolelog("parse ping ", gdev.mac );
}
async function parseEspsch(payload,gmac )
{
     gdev =  devicelist.find(dev => dev.mac === gmac );
    gdev.schedules =  payload.split(`var power_schList=new Array(`)[1].split(");")[0];
    consolelog("parse sch ", gdev.mac );
}
async function parseEspcnt(payload,gmac)
{
 gdev =  devicelist.find(dev => dev.mac === gmac );
 
 gdev.cntenable =  payload.split(`var vMQTTEn = `)[1].split(";")[0];
 gdev.country =  payload.split(`var vIPSCountry = '`)[1].split("';")[0];
 gdev.city =  payload.split(`var vIPSCity = '`)[1].split("';")[0];
 gdev.ipsenable =  payload.split(`var vIPServiceEn = `)[1].split(";")[0];
 gdev.ipsstatus =  payload.split(`var vIPSStatus = '`)[1].split("';")[0];
 gdev.cntstatus=  payload.split(`var vIPSStatus = '`)[1].split("';")[0];
consolelog("parse ips ", gdev.mac);
}

async function parseEspio(payload,gmac)
{
 gdev =  devicelist.find(dev => dev.mac === gmac );
 
gdev.arPName = payload.split(`var arPName = [`)[1].split("];")[0].replaceAll("'","").replaceAll(",",";"); 
gdev.arPDef = payload.split(`var arPDef = [`)[1].split("];")[0]
gdev.arMail = payload.split(`var arMail = [`)[1].split("];")[0]
gdev.arBeep = payload.split(`var arBeep = [`)[1].split("];")[0]
gdev.arWol = payload.split(`var arWol = [`)[1].split("];")[0]
gdev.arSol = payload.split(`var arSol = [`)[1].split("];")[0]
gdev.arPVal =  payload.split(`var arPVal = [`)[1].split("];")[0]
gdev.devicename = payload.split(`var vDeviceName = '`)[1].split("';")[0]
gdev.fw = payload.split(`var vVer ='Version: `)[1].split(" [")[0]
consolelog("parse ips ", gdev.mac);
}




async function parseOPWRTping(wpage,gmac){
   gdev =  devicelist.find(dev => dev.mac === gmac );
//    consolelog("wpage",wpage)
if(!wpage.includes("sessionid")) { consolelog("Session Error read"); return;}
var pingadd=""; 
var pingconfig="";
var pinlanrule ="";
const tot =  devicepic(gdev.mac)[1]+1;
for(i=1;i< tot ;i++) {
    pingadd = pingadd+ wpage.split(`ping_address[${i}]=('`)[1].split("')")[0]+"#";
    pingconfig = pingconfig +  wpage.split(`ping_config[${i}]= '`)[1].split("'")[0]+"#";
                                            
   if(gdev.fw.substring(1,5) > 1.9){
  pinlanrule = pinlanrule + wpage.split(`lan_rule_pingList[${i}]= '`)[1].split("';")[0]+"#";}
}

gdev.ping_address = pingadd;
gdev.ping_config = pingconfig;
gdev.ping_lanrule = pinlanrule;
gdev.ping_timeX =  wpage.split("var ping_timeX='")[1].split("';")[0];
consolelog("parse ping", gdev);

}
async function parseOPWRTsch(wpage,gmac){
 gdev =  devicelist.find(dev => dev.mac === gmac );
 
 gdev.schedules  = wpage.split("var power_schList=new Array(")[1].split(");")[0].replaceAll("'","").replaceAll("\n","");
 gdev.schedulesT = wpage.split("var power_delay_schList=new Array(")[1].split(");")[0].replaceAll("'","").replaceAll("\n","");
consolelog("parse schedule",gdev)
}
async function parseOPWRTcnt(wpage,gmac){
 
 gdev =  devicelist.find(dev => dev.mac === gmac );
     gdev.cntenable = wpage.split("var mqtt_enable='")[1].split("';")[0];
     gdev.ipsenable = wpage.split("var en_ipservice = '")[1].split("';")[0];
     gdev.ipservice =  wpage.split("var tcpserver = '")[1].split("';")[0];
     gdev.country =  wpage.split("var country = '")[1].split("';")[0];
     gdev.city =  wpage.split("var city = '")[1].split("';")[0];
     gdev.devicename =  wpage.split("var o_name = '")[1].split("';")[0]
     gdev.mqttprotocol =  `${wpage.split("var mqtt_server='")[1].split("';")[0]}#${wpage.split("var mqtt_port='")[1].split("';")[0]}#${wpage.split("var mqtt_username='")[1].split("';")[0]}#${wpage.split("var mqtt_password='")[1].split("';")[0]}##}`
     consolelog("parse cnt", gdev);
}



async function parseOPWRTio(wpage,gmac){
   gdev =  devicelist.find(dev => dev.mac === gmac );
//    consolelog("wpage",wpage)
if(!wpage.includes("sessionid")) { consolelog("Session Error read"); return;}
   gdev.arPName = wpage.split("var p6_pname='")[1].split("'.split")[0];
   gdev.arBeep =  wpage.split("var p6_beep_alarm = '")[1].split("'.split")[0];
   gdev.arPDef =  wpage.split("var p6_defualt_status = '")[1].split("'.split")[0];
   gdev.arMail =  wpage.split("var p6_email_alarm = '")[1].split("'.split")[0];
   gdev.PowerDelayPX =  wpage.split("p6_OFFDelay = '")[1].split("'.split")[0];
   gdev.disablebtn = wpage.split("var p6_disable_btn='")[1].split("'.split")[0];
   gdev.disablepcy = wpage.split("var p6_disable_pcy = '")[1].split("'.split")[0];
   gdev.arWol = wpage.split("var p6_WakeOnLan = ")[1].split(".split")[0].replaceAll("'","");
   gdev.PowerDelayPX= wpage.split("var p6_defualt_delay='")[1].split("'.split")[0];
   gdev.templimitPx=  wpage.split("var temperature_limit='")[1].split("'.split")[0];
   gdev.tempactPx=  wpage.split("var p6_Temperature_act='")[1].split("'.split")[0];
   gdev.currentlimitPx=  wpage.split("var p6_current_limit=")[1].split("'.split")[0];
   gdev.currentenPx=  wpage.split("var p6_current_enable=")[1].split("'.split")[0];
   gdev.voltlimitPx=  wpage.split("var p6_defualt_delay=")[1].split("'.split")[0];
   gdev.voltactPx=  wpage.split("var p6_Voltage_act='")[1].split("'.split")[0];
   gdev.voltlimitPx = wpage.split("var Voltage_limit='")[1].split("'.split")[0];
   gdev.p6_cycletime =  wpage.split("var p6_cycletime='")[1].split("'.split")[0];
   consolelog(gdev.mac,"parseOpenwrtIO", gdev)
}

async function parse98nvram( nvram,gmac){  
     if(!nvram.includes("WebInit=1")) return false
     gdev =  devicelist.find(dev => dev.mac === gmac );
     gdev.ipsenable = nvram.split("IPServiceEnable=")[1].split("\n")[0]
     gdev.ipservice =  nvram.split("tcpServer=")[1].split("\n")[0]
     gdev.devicename =  nvram.split("HostName=")[1].split("\n")[0]
     gdev.country =  nvram.split("remark1=")[1].split("\n")[0]
     gdev.city =  nvram.split("remark2=")[1].split("\n")[0] 
     gdev.cntenable =  nvram.split("mqtt_enable=")[1].split("\n")[0]
     gdev.mqttprotocol =  `${nvram.split("mqtt_server=")[1].split("\n")[0]}#${nvram.split("mqtt_port=")[1].split("\n")[0]}#${nvram.split("mqtt_username=")[1].split("\n")[0]}#${nvram.split("mqtt_password=")[1].split("\n")[0]}#${nvram.split("mqtt_rootfile=")[1].split("\n")[0]}`
     gdev.wanip =  nvram.split("IPservice_wanip=")[1].split("\n")[0]
     
     gdev.fw = nvram.split("Firmware_Version=")[1].split("\n")[0]
     gdev.username = nvram.split("Login=")[1].split("\n")[0]
     gdev.password = nvram.split("Password=")[1].split("\n")[0]
     gdev.TZ = nvram.split("TZ=")[1].split("\n")[0]
     gdev.ub= nvram.split("Uboot_Version=")[1].split("\n")[0]
     schedule30= ""; schedule30T = "";


     for(i=0;i<30;i++) { schedule30 = schedule30 + nvram.split(`schedule${i}=`)[1].split("\n")[0] +"#" 
                schedule30T = schedule30T +  nvram.split(`schedule${i}t=`)[1].split("\n")[0] +"#" 
    }
     gdev.schedules = schedule30;
     gdev.schedulesT= schedule30T;
     ping_address= "";ping_config= "";
     for(i=1;i<9;i++) { ping_address = ping_address+  nvram.split(`ping${i}_address=`)[1].split("\n")[0] +"#";
                        ping_config= ping_config + nvram.split(`ping${i}_config=`)[1].split("\n")[0] +"#";
       }
     gdev.ping_address = ping_address;
     gdev.ping_timeX = nvram.split("ping_time=")[1].split("\n")[0];
     gdev.arWol = nvram.split("WakeOnLan_PX")[1].split("\n")[0];
     gdev.arPName= nvram.split("pname_PX=")[1].split("\n")[0];

     gdev.arBeep = nvram.split("beep_alarm_PX=")[1].split("\n")[0];
     gdev.arMail = nvram.split("email_alarm_PX=")[1].split("\n")[0];
     gdev.arPDef = nvram.split("default_status_PX=")[1].split("\n")[0]; 

     gdev.templimitPx= nvram.split("Temperature_limit_PX=")[1].split("\n")[0];
     gdev.tempactPx=nvram.split("Temperature_act_PX=")[1].split("\n")[0];
     gdev.currentlimitPx= nvram.split("Current_limit_PX=")[1].split("\n")[0];
     gdev.currentenPx=  nvram.split("Current_enable_PX")[1].split("\n")[0];
     gdev.voltlimitPx= nvram.split("Voltage_limit_PX=")[1].split("\n")[0];
     gdev.voltactPx= nvram.split("Voltage_act_PX=")[1].split("\n")[0];
     gdev.PowerDelayPX= nvram.split("PowerDelay_PX=")[1].split("\n")[0];
    gdev.cntstatus =  nvram.split("mqtt_connect=")[1].split("\n")[0];  
    gdev.interopEn = nvram.split("interop_enable=")[1].split("\n")[0];
    interop="";
    for(i=1;i<9;i++)  { interop = interop + nvram.split(`interop${1}=`)[1].split("\n")[0]+"#"}
    gdev.interopPx = interop;
     gdev.protocols = 
            nvram.split("snmp_enable=")[1].split("\n")[0]+ "#"+
            nvram.split("telnet_enable=")[1].split("\n")[0]+ "#"+
            nvram.split("ModbusEn=")[1].split("\n")[0]+ "#"+
            nvram.split("RtuModbusEn=")[1].split("\n")[0]+ "#"+
            nvram.split("UPNPEnabled=")[1].split("\n")[0]+ "#"+ 
            nvram.split("POP3_EN=")[1].split("\n")[0]+ "#"+
            nvram.split("ssh_enable=")[1].split("\n")[0]+ "#"


 gdev.smtp=  nvram.split("email_from=")[1].split("\n")[0]+ "#"+
    nvram.split("email_to=")[1].split("\n")[0]+ "#"+
    nvram.split("email_smtp=")[1].split("\n")[0]+ "#"+
    nvram.split("email_port=")[1].split("\n")[0]+ "#"+
    nvram.split("email_user=")[1].split("\n")[0]+ "#"+
    nvram.split("email_pwd=")[1].split("\n")[0]+ "#"+
    nvram.split("email_tls=")[1].split("\n")[0]+ "#"+
    nvram.split("email_to_PX=")[1].split("\n")[0]+ "#"+
    nvram.split("email_pic=")[1].split("\n")[0]+ "#"
          
 gdev.snmp = 
    nvram.split("snmp_model_type=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_community_type=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_community_name=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_trap_dest_type=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_trap_dest_host=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_trap_dest_community=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_enable=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_auth_prot=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_auth=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_priv_prot=")[1].split("\n")[0]+ "#"+
    nvram.split("snmp_priv=")[1].split("\n")[0]+ "#"                 
 consolelog("parse NVRAM ", gdev.mac ); 
 }

 
 
async function  enableCNT(gmac,cenable)
{   
     var res1,res2;
    var ipsenable= cenable; // set ipvservice  & mqtt at the same time
    gdev =  devicelist.find(dev => dev.mac === gmac );
    // Gateway check: if LAN gateway is missing or obviously invalid, prompt user to set LAN settings first
    if (!gdev.gateway || gdev.gateway === "" || gdev.gateway === "0.0.0.0") {
      console.log("enableCNT: gateway missing for", gmac, "— opening LAN settings");
      editError.innerHTML = "⚠️ Gateway not set — please configure LAN settings first.";
      showEditMenu(gmac, "set.cmd?cmd=getpower", "LAN Settings Required");
      return false;
    }
    let cntbody = `mqttid_ch=0&mqttn_en=${ipsenable}&mqttid_server=www.myipedit.com&mqttid_port=8883&mqttid_user=dev7688_user&mqttid_password=fd4be53f1c0dad084c6cdb1c2e191345130eae9aa8ee4432e2d6e16adf598693&azureid_server=&azureid_user=&azureid_password=&azureid_clientid=&mqttid_project=&mqttid_region=us-central1&mqttid_registry=&mqttid_device=&mqttid_algorithm=RS256&mqttn_tls=1&mqttn_auth=1`
      if(gdev.mac.substring(0,8) == "00-76-55" || gdev.mac.substring(0,8) == "00-76-56" || gdev.mac.substring(0,7) == "00-76-A") {      
         res1= await httpPost(`http://${gdev.ipv4}/cgi-bin/luci/admin/services/set_cnt`,gdev.username,gdev.password,cntbody);
         res2= await httpPost(`http://${gdev.ipv4}/cgi-bin/luci/admin/services/set_ips`,gdev.username,gdev.password,`ipservice_cb=${ipsenable}&ipserver_ch=www.myipedit.com&cntserver_ch=&de_name=${gdev.devicename}&de_country=${gdev.country}&de_city=${gdev.city}&de_group=remark5&ips_sumbit=`)
       } else{ if(gdev.mac.substring(0,6) === '00-76-')  {
          res1= await httpPost(`http://${gdev.ipv4}/cgi-bin/adm.cgi`,gdev.username,gdev.password,`page=mqtt&${cntbody}`); 
          res2= await httpGet(`http://${gdev.ipv4}/goform/setipservice?ipservice=${ipsenable}&tcpserver=www.myipedit.com&udpserver=www.myipedit.com&dename=${gdev.devicename}&country=${gdev.country}&city=${gdev.city}&group=`,gdev.username,gdev.password)
        } else {if(gdev.mac.substring(0,6) === '00-32-') {
          //res1= await httpPost(`http://${gdev.ipv4}/postvary.cgi`,gdev.username,gdev.password,`vartype=ipservice&varval=idMMqtt=${ipsenable}`);
          //vartype=ipservice&varval=idMenable=1;idMcountry=Country;idMcity=City;                                                  
          //vartype=ipservice&varval=idMMqtt=1;idMch=0;idMurl=mqtts://test.mosquitto.org:8883;idMuser=;idMpw=;idMtls=1;idMca=1
          // mqtt add url 2026-6
          res1= await httpPost(`http://${gdev.ipv4}/postvary.cgi`,gdev.username,gdev.password,`vartype=ipservice&varval=idMMqtt=${ipsenable};idMch=0;idMurl=mqtts://test.mosquitto.org:8883;idMuser=;idMpw=;idMtls=1;idMca=1`);                                                
          res2= await httpPost(`http://${gdev.ipv4}/postvary.cgi`,gdev.username,gdev.password,`vartype=ipservice&varval=1idMenable=${ipsenable};idMcountry=${gdev.country};idMcity=${gdev.city}`)
        }}}
 if (res2.status == 200) {gdev.cntenable = cenable;  gdev.ipsenable = ipsenable;  
      gdev.cmode = "Internet";
      db.data.devices =   devicelist;
      db.write();
      editError.innerHTML= "Set CNT enable ok!"
      if(selmode=="ipc"){ drawState(gdev);}
    
    consolelog("OK! cntenable",gmac) 
    return true
  } else {  
      editError.innerHTML= "Set CNT enable failure!"
    consolelog("error cntenable",gmac );
    return false
  }

}

function DevAnimation(targetId) {
  const el = document.getElementById(targetId);
  if (!el) return;
  el.classList.add("saving");
} 

function stopDevAnimation(targetId) {
  const el = document.getElementById(targetId);
  if (!el) return;
  el.classList.remove("saving");
}



function startAnimationS() {
   document.getElementById("aniOo").classList.add("Opulse");
   document.getElementById("aniText").classList.add("textpulse")
   document.getElementById("aniText").innerHTML= ""
  //  document.getElementById("aniText").style.visibility = "visible";
   document.getElementsByClassName("aniframe")[0].style.visibility = "visible";
}

function stopAnimationS() {
  aniOo.classList.remove("Opulse");
  aniText.classList.remove("textpulse")
  // aniText.style.visibility = "hidden"
   document.getElementById("aniText").innerHTML= "";
  document.getElementsByClassName("aniframe")[0].style.visibility = "hidden"
}

// document.getElementById("updateBtn").addEventListener("click", () => {
//   const targetId = "device_123"; // dynamic ID from your code

//   // Start animation
//   startAnimation(targetId);

//   let timeoutId = setTimeout(() => {
//     consolelog("Timeout — stop animation");
//     stopAnimation(targetId);
//   }, 5000); // 5s timeout

//   // Simulate receiving "ok" message after random delay
//   setTimeout(() => {
//     const message = "ok"; // from fetch/MQTT/etc.
//     if (message === "ok") {
//       consolelog("OK received — stop animation");
//       clearTimeout(timeoutId);
//       stopAnimation(targetId);
//     }
//   }, Math.random() * 4000);
// });


function getLocalIPs() {
  const nets = os.networkInterfaces();
  const results = [];
  var pubip=""
 document.getElementById("localIP").innerHTML = "no IP ?" 
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      // Skip internal (i.e. 127.0.0.1) and non-IPv4
      if (net.family === "IPv4" && !net.internal) {
        results.push(net.address);
      }
    }
  }
      document.getElementById("localIP").innerHTML = "Lan IP:"+results;
      if (results.length < 1) { consolelog("Can not read your local IP!") }
}
 
/**
 * Check if an IP address is public or in the same local network.
 * @param {string} ip - The IP address to check (IPv4).
 * @returns {string} - "public", "same-network", or "private-other"
 */
function checkIP(ip) {  
  // Private IP ranges
  const privateRanges = [
    /^10\./,                          // 10.0.0.0 – 10.255.255.255
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./, // 172.16.0.0 – 172.31.255.255
    /^192\.168\./,                    // 192.168.0.0 – 192.168.255.255
    /^127\./                          // Loopback
  ];

  // Check if IP is private
  if (!privateRanges.some(r => r.test(ip))) {
   return "dev_url"    // return "public";
  }
  // Get local IPs and subnet masks
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        const localIP = net.address;
        const subnet = net.netmask;

        if (inSameSubnet(ip, localIP, subnet)) {
          return "dev_url"      // return "same-network";
        }
      }
    }
  }
  return "dev_Eurl";  //return "private-other";
}

/**
 * Check if two IPs are in the same subnet.
 * @param {string} ip1
 * @param {string} ip2
 * @param {string} netmask
 * @returns {boolean}
 */
function inSameSubnet(ip1, ip2, netmask) {
  const ipToInt = (ip) =>
    ip.split(".").reduce((acc, oct) => (acc << 8) + parseInt(oct, 10), 0);

  const mask = ipToInt(netmask);
  return (ipToInt(ip1) & mask) === (ipToInt(ip2) & mask);
}

function showMsg(){
          onmsg= document.getElementById("onMsg")
          mesgResponse = document.getElementById("mesgResponse")
          if( onmsg.innerHTML == ' □ ') { onmsg.innerHTML =  ' ■ '; 
                                          //    mesgResponse.style.visibility = "visible";
                                            mesgResponse.className= "mesgResponse"
                                            
                                            }
                                      else { onmsg.innerHTML = ' □ '
                                           //  mesgResponse.style.visibility = "hidden";
                                                mesgResponse.className= "mesgResponseEXP"
                                        
                                          }
           if(selmode=="selmode"){  ipc()   }   
           if(selmode=="search"){ refresh_search_table();}
           } 

function smdns(mac,port){
 if(mac.substring(0,9).includes("00-32-58-")) {  return `ip9658${mac.substring(15,17)}.local:${port}` }
 if(mac.substring(0,9).includes("00-32-55-")) {  return `ip9655${mac.substring(15,17)}.local:${port}` }
 if(mac.substring(0,6).includes("00-76-")) {  return `ippower${mac.substring(15,17)}.local:${port}` }
 return ""
}




function update_network() {
    const util = require('util');
    var sendMac = edmac.innerHTML;
    var dhcpON = (editDhcp.value==1)? "ON":"OFF";
    const edit_device = devicelist.find(dev => dev.mac == sendMac.toUpperCase());
    if(editName.value == "" || editIP.value == "" || editNetmask.value == "" ||editGateway.value == "" || editPort.value == "" || editUser.value == "") { editError.innerHTML= "Illigal Port" ; return false;}
    if(editPort.value!=80 &&  ( editPort < 1024  || editPort.value > 65535)) { editError.innerHTML= "Illigal Port" ; return false;}
    if(editPort.value)
    if(typeof edit_device.bWifi === 'undefined'){  edit_device.bWifi = fasle;}
    var sendPassword = convertPassword(editPass.value)      
    var cmdHead = (edit_device.bWifi) ? "IPQUERYW" : "IPQUERY";
     if(sendMac.includes("00-76-")) {	editcmd = util.format("%s,8,%s,%s,%s,%s,%s,%s,%s,%s,%s", cmdHead, sendMac.toLowerCase(), editName.value, editIP.value, editNetmask.value,editGateway.value, editPort.value,dhcpON, editUser.value, sendPassword);}
      else { // esp32
      if(edit_device.devicename != editName.value) { editcmd = util.format("%s,3,%s,%s,%s,%s", cmdHead, sendMac, editName.value, editUser.value, sendPassword); }  //only update name
      else if(edit_device.lanPort != editPort.value) {  editcmd = util.format("%s,4,%s,%s,%s,%s", cmdHead, sendMac, editPort.value, editUser.value, sendPassword); }  //only update port
      else if(edit_device.dhcp != dhcpON) {  editcmd = util.format("%s,5,%s,%s,%s,%s", cmdHead, sendMac, editDhcp.value, editUser.value, sendPassword); }    //only update dhcp
      else if((edit_device.ipv4 != editIP.value ||  edit_device.netmask != editNetmask.value || edit_device.gateway !=editGateway.value) &&  editDhcp.value == 0) {
        editcmd = util.format("%s,1,%s,%s,%s,%s,%s,%s", cmdHead, sendMac, editIP.value, editNetmask.value,editGateway.value, editUser.value, sendPassword);  }  //only update ip/netmask/gateway
      } 
     if(editcmd != "") {
     console.log("send broadcast editcmd",editcmd);
     send_brocast(editcmd) 

     edittimeoutId = setTimeout(() => {
     
      clearTimeout(timeoutId);
     editError.innerHTML= "Response timeout!"
     //console.log("Search Timeout — stop seach! ");
     },60000); // 4s timeout     
    } else{
     EditMenu.style.display = "none" 
     xbody.style.opacity="1";
    }
}

function convertPasswordToBytesSimple(password) {
  const NSDindx = [0x05, 0x07, 0x82, 0x8e, 0x01, 0x91, 0x8a, 0x80];
  // Use Array.from to iterate code points more safely for surrogate pairs,
  // but for strict ASCII this behaves like Swift's asciiValue.
  const bytes = Array.from(password).map((ch, i) => {
    const code = ch.codePointAt(0) & 0xff; // keep low 8 bits similar to UInt8
    return code ^ NSDindx[i % 8];
  });
  return new Uint8Array(bytes); // "Data" equivalent in JS (browser)
}

function convertPassword(password) {
  const NSDindx = [0x05, 0x07, 0x82, 0x8e, 0x01, 0x91, 0x8a, 0x80];

  let result = "";
  for (let i = 0; i < password.length; i++) {
    const code = password.charCodeAt(i) & 0xff; // similar to asciiValue (UInt8)
    const xorValue = code ^ NSDindx[i % 8];
    result += String.fromCharCode(xorValue);
  }

  return result;
}


function udpEditResponse(msgudp,oldaddress){
  consolelog("[udpEditResponse] raw:", msgudp.substring(0, 100));
  clearTimeout(edittimeoutId);
  const msgA      = msgudp.split(",");
  const replyType = msgA[0];
  const cmd       = msgA[1];
  const mac       = msgA[2] ? msgA[2].toUpperCase() : "";
  const status    = msgA[7];
  consolelog("[udpEditResponse] replyType=" + replyType + " cmd=" + cmd + " mac=" + mac + " status=" + status);
  if (status !== "SUCCESS") {
    consolelog("[udpEditResponse] ❌ not SUCCESS — ignored");
    return;
  }
  const index = devicelist.findIndex(dev => dev.mac === mac);
  consolelog("[udpEditResponse] devicelist index=" + index);
  if (index === -1) {
    consolelog("[udpEditResponse] ❌ MAC not found in devicelist. editcmd was:", editcmd);
    return;
  }
  const dev = devicelist[index];
  // New IP comes from editcmd (what we sent), NOT from reply (which echoes old IP)
  const cmdParts = editcmd ? editcmd.split(",") : [];
  const replyIpRaw = msgA[3] || "";
  const replyPort  = replyIpRaw.split(":")[1] || dev.lanPort;
  const netmask    = msgA[4] || "";
  const gateway    = msgA[5] || "";
  const name       = msgA[6] || "";
  const dhcp       = msgA[8] || "";
  const fw         = msgA[9] ? msgA[9].substring(0, 5) : dev.fw;
  let newIp   = "";
  let newPort = replyPort;
  if (cmd === "1" && cmdParts.length >= 5)      { newIp = cmdParts[3] || ""; }
  else if (cmd === "8" && cmdParts.length >= 5) { newIp = cmdParts[4] || ""; newPort = cmdParts[7] || replyPort; } // [3]=name,[4]=IP,[7]=port
  consolelog("[udpEditResponse] newIp from editcmd:", newIp || "(sub-cmd, no IP change)");
  const successMsg = `${dev.devicename||mac} IP/Netmask/Gateway update successfully.`;
  if (replyType === "IPREPLYS") {
    if (newIp)    { dev.ipv4s    = newIp; dev.lanPorts = newPort; }
    if (netmask)  { dev.netmasks = netmask; }
    if (gateway)  { dev.gateways = gateway; }
    if (dhcp)     { dev.dhcps    = dhcp; }
  } else if (replyType === "IPREPLYW") {
    if (newIp)    { dev.ipv4w    = newIp; }
    if (netmask)  { dev.netmaskw = netmask; }
    if (gateway)  { dev.gatewayw = gateway; }
    if (dhcp)     { dev.dhcpw    = dhcp; }
  } else {
    if (newIp)    { dev.ipv4    = newIp; dev.lanPort = newPort; }
    if (netmask)  { dev.netmask = netmask; }
    if (gateway)  { dev.gateway = gateway; }
    if (dhcp)     { dev.dhcp    = dhcp; }
    if (name)     { dev.devicename = name; }
    if (fw)       { dev.fw = fw; }
  }
  db.data.devices = devicelist;
  db.write();
  consolelog("[udpEditResponse] db.write() done — ipv4 now:", dev.ipv4);
  // Cancel overlay countdown — reply arrived
  const udpOv = window._udpEditOverlay;
  if (udpOv && udpOv._devMac === mac) {
    clearInterval(udpOv._countdownTick);
    udpOv._countdownTick = null;
    const arc     = udpOv.querySelector('#udpArc');
    const secSpan = udpOv.querySelector('#udpCountSec');
    if (arc)     { arc.style.stroke = '#89b4fa'; arc.style.strokeDashoffset = '0'; }
    if (secSpan) { secSpan.textContent = '✓'; }
    const waitLabel = udpOv.querySelector('#udpEditMsg div > div:last-child');
    if (waitLabel) waitLabel.textContent = '✅ Reply received — applying…';
    const is32close = mac.startsWith('00-32-');
    const closeDelay = is32close ? 12000 : 105000;
    setTimeout(() => {
      if (udpOv && udpOv.parentNode) { udpOv.remove(); window._udpEditOverlay = null; }
    }, closeDelay);
  }
  // Sub-cmd path: redraw card (paused) then re-poll after reboot
  if (typeof editError !== 'undefined') { editError.innerHTML = successMsg; }
  if (selmode === "ipc") {
    const savedInuse = dev.inuse;
    dev.inuse = 0;
    drawEach(dev);
    dev.inuse = savedInuse;
    const stateEl = document.getElementById('operate' + mac + 'state');
    if (stateEl) stateEl.innerHTML = '🔄 rebooting…';
  }
  const liIdx2 = ippower_list.findIndex(d => d.mac === mac);
  if (liIdx2 >= 0) {
    const merge = { devicename: dev.devicename, fw: dev.fw };
    if (replyType === 'IPREPLYS') Object.assign(merge, { ipv4s: dev.ipv4s, netmasks: dev.netmasks, gateways: dev.gateways, dhcps: dev.dhcps, lanPorts: dev.lanPorts });
    else if (replyType === 'IPREPLYW') Object.assign(merge, { ipv4w: dev.ipv4w, netmaskw: dev.netmaskw, gatewayw: dev.gatewayw, dhcpw: dev.dhcpw });
    else Object.assign(merge, { ipv4: dev.ipv4, netmask: dev.netmask, gateway: dev.gateway, dhcp: dev.dhcp, lanPort: dev.lanPort });
    Object.assign(ippower_list[liIdx2], merge);
    if (selmode === "search") refresh_search_table();
  }
  editcmd = "";
  const isDevRe32 = mac.startsWith('00-32-');
  const baseWait  = isDevRe32 ? 10000 : 100000;
  const waittime  = (cmd === "1" || cmd === "8") ? baseWait : Math.round(baseWait / 4);
  consolelog('[udpEditResponse] device rebooting, re-poll in', waittime/1000 + 's');
  edittimeoutId = setTimeout(() => {
    clearTimeout(edittimeoutId);
    if (selmode === "ipc") {
      dev.inuse = 1;
      if (typeof ipFallbackRequest === 'function') ipFallbackRequest(mac, 'getpower');
      else drawEach(dev);
    } else {
      listenpmsg = 1;
      send_brocast('IPQUERY,0');
    }
  }, waittime);
}
// ════════════════════════════════════════════════════════════════════════
// UDP Network Edit Modal  (showUdpEditModal + sendUdpNetworkEdit)
// ════════════════════════════════════════════════════════════════════════

function sendUdpNetworkEdit(dev, f) {
  const mac    = dev.mac;
  const macUC  = mac.toUpperCase();
  const macUC9 = macUC.substring(0, 9);
  const is7688   = macUC.substring(0,6) === '00-76-';
  const isESP32W = macUC9 === '00-32-58-F' || macUC9 === '00-32-55-F';
  const is32     = macUC.substring(0,6) === '00-32-';
  const cmdHead  = (f.iface === 'wifi') ? 'IPQUERYW'
                 : (f.iface === 'lan2') ? 'IPQUERYS'
                 : 'IPQUERY';
  const dhcpBit  = (f.dhcp.toUpperCase() === 'ON') ? '1' : '0';
  const encPass  = convertPassword(f.pass);

  consolelog('[sendUDP] mac:', mac, 'iface:', f.iface, 'is7688:', is7688, 'isESP32W:', isESP32W, 'is32:', is32);
  consolelog('[sendUDP] cur dev.ipv4:', dev.ipv4, 'f.ip:', f.ip, 'f.nm:', f.netmask, 'f.gw:', f.gateway);

  let cmd = '';
  // IPQUERY,8 correct field order (per device protocol spec):
  // head,8,MAC(lc),name,IP,netmask,gateway,port,ON|OFF,user,encPass
  const dhcpStr  = (f.dhcp.toUpperCase() === 'ON') ? 'ON' : 'OFF';
  const buildCmd8 = () => [cmdHead, '8', mac.toLowerCase(),
    f.name, f.ip, f.netmask, f.gateway, f.port, dhcpStr, f.user, encPass].join(',');

  if (is7688) {
    cmd = buildCmd8();
  } else if (isESP32W && (f.iface === 'lan2' || f.iface === 'wifi')) {
    cmd = buildCmd8();
  } else if (is32) {
    const cur = {
      ip:   dev.ipv4       || '',
      nm:   dev.netmask    || '',
      gw:   dev.gateway    || '',
      dhcp: (dev.dhcp||'').toUpperCase().includes('ON') ? '1' : '0',
      port: String(dev.lanPort || '80'),
      name: dev.devicename || '',
    };
    consolelog('[sendUDP 32] cur.ip:', cur.ip, '→ f.ip:', f.ip,
      'cur.nm:', cur.nm, '→ f.netmask:', f.netmask,
      'cur.gw:', cur.gw, '→ f.gateway:', f.gateway,
      'cur.port:', cur.port, '→ f.port:', String(f.port),
      'cur.dhcp:', cur.dhcp, '→ dhcpBit:', dhcpBit,
      'cur.name:', cur.name, '→ f.name:', f.name);
    if (cur.name !== f.name) {
      cmd = [cmdHead, '3', mac, f.name, f.user, encPass].join(',');
    } else if (cur.port !== String(f.port)) {
      cmd = [cmdHead, '4', mac, f.port, f.user, encPass].join(',');
    } else if (cur.dhcp !== dhcpBit) {
      cmd = [cmdHead, '5', mac, dhcpBit, f.user, encPass].join(',');
    } else if (dhcpBit === '0' &&
               (cur.ip !== f.ip || cur.nm !== f.netmask || cur.gw !== f.gateway)) {
      cmd = [cmdHead, '1', mac, f.ip, f.netmask, f.gateway, f.user, encPass].join(',');
    } else {
      consolelog('[sendUDP 32] ⚠ no change detected — nothing to send');
    }
  }

  if (!cmd) return '';
  if (f.iface === 'lan2' && !f.ip.trim()) return '';

  consolelog('[UDPSEND] ►', cmd);
  editcmd = cmd;
  consolelog('[sendUdpNetworkEdit] editcmd set, selmode=' + selmode + ' listenpmsg=' + listenpmsg);
  send_brocast(cmd);
  clearTimeout(edittimeoutId);
  edittimeoutId = setTimeout(() => { editcmd = ''; }, 60000);
  return cmd;
}

function showUdpEditModal(dev) {
  if (!dev) return;
  const prev = document.getElementById('udpEditOverlay');
  if (prev) prev.remove();

  const macUC9  = dev.mac.toUpperCase().substring(0, 9);
  const isATS   = dev.mac.toUpperCase().substring(0,7) === '00-76-A';
  const isESP32W = macUC9 === '00-32-58-F' || macUC9 === '00-32-55-F';
  const hasLAN2 = isATS || isESP32W;
  const showWifi = !!dev.ipv4w || isESP32W;

  function ifaceFields(sel) {
    if (sel === 'lan2') return {
      ip: dev.ipv4s||'', nm: dev.netmasks||dev.netmask||'255.255.255.0',
      gw: dev.gateways||dev.gateway||'', dhcp: dev.dhcps||'OFF',
      port: dev.lanPorts||dev.lanPort||'80',
    };
    if (sel === 'wifi') return { ip: dev.ipv4w||'', nm: dev.netmaskw||'', gw: dev.gatewayw||'', dhcp: dev.dhcpw||'', port: dev.lanPort||'80' };
    return { ip: dev.ipv4||'', nm: dev.netmask||'', gw: dev.gateway||'', dhcp: dev.dhcp||'', port: dev.lanPort||'80' };
  }

  function getHostNets() {
    const nets = os.networkInterfaces();
    const result = [];
    for (const iface of Object.values(nets))
      for (const n of iface)
        if (n.family === 'IPv4' && !n.internal) result.push({ ip: n.address, nm: n.netmask });
    return result;
  }

  function detectMismatch(devIP, devNM, devGW) {
    const hostNets = getHostNets();
    if (!hostNets.length || !devIP) return { gwMismatch: false, nmMismatch: false, diffSubnet: false };
    const same = hostNets.find(h => { try { return inSameSubnet(devIP, h.ip, devNM); } catch(e) { return false; } });
    if (!same) return { gwMismatch: false, nmMismatch: false, diffSubnet: true };
    const nmMismatch = same.nm !== devNM;
    let gwMismatch = false;
    if (devGW) { try { gwMismatch = !inSameSubnet(devGW, devIP, devNM); } catch(e) {} }
    return { gwMismatch, nmMismatch, diffSubnet: false };
  }

  const ov = document.createElement('div');
  ov.id = 'udpEditOverlay';
  ov.style.cssText = 'position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;';
  document.body.appendChild(ov);

  ov.innerHTML = `
    <div style="background:#1e1e2e;color:#cdd6f4;border-radius:10px;padding:30px 26px;
      width:min(480px,95vw);box-shadow:0 8px 40px #000a;font-family:'Segoe UI',sans-serif;
      font-size:13px;text-align:center;">
      <div style="font-size:14px;font-weight:600;margin-bottom:12px;">📡 Querying device…</div>
      <div style="font-size:11px;color:#a6adc8;">${dev.mac} — ${dev.ipv4||'?'}</div>
    </div>`;

  const PRE_TIMEOUT_MS = 5000;
  let preQueryDone = false;
  let preQueryTimer = null;
  window._udpPreQuery = true;

  function onPreQueryReply(msg) {
    const raw = msg.toString();
    const parts = raw.split(',');
    // Capture IPREPLY_IPV6 to populate dev.ipv6 / dev.ipv6gw in the modal
    if (parts[0]==='IPREPLY_IPV6' && parts[2] &&
        parts[2].toUpperCase()===dev.mac.toUpperCase()) {
      const _raw6 = (parts[3]||'').trim();
      dev.ipv6 = _raw6.startsWith('[')
        ? _raw6.substring(1, _raw6.indexOf(']')!==-1?_raw6.indexOf(']'):_raw6.length)
        : _raw6;
      const _rawgw = (parts[5]||'').trim();
      const _gw6 = _rawgw.startsWith('[')
        ? _rawgw.substring(1, _rawgw.indexOf(']')!==-1?_rawgw.indexOf(']'):_rawgw.length)
        : _rawgw;
      dev.ipv6gw = _gw6 ? '['+_gw6+']' : '';
      consolelog('[udpEdit pre-query] IPv6:', dev.ipv6, 'gw:', dev.ipv6gw);
      // Update the IPv6 display in the modal if already open
      const v6el = document.getElementById('udpIPv6val');
      const v6gwel = document.getElementById('udpIPv6gwval');
      if (v6el)   v6el.textContent   = dev.ipv6   || '—';
      if (v6gwel) v6gwel.textContent = dev.ipv6gw || '—';
      return;  // don't trigger buildEditModal — wait for the main IPREPLY
    }
    if ((parts[0]==='IPREPLY'||parts[0]==='IPREPLYS'||parts[0]==='IPREPLYW') &&
        parts[1]==='0' && parts[2] && parts[2].toUpperCase()===dev.mac.toUpperCase()) {
      if (preQueryDone) return;
      preQueryDone = true;
      clearTimeout(preQueryTimer);
      if (Socketserver) Socketserver.off('message', onPreQueryReply);
      const freshIP   = (parts[3]||'').split(':')[0];
      const freshPort = (parts[3]||'').split(':')[1] || dev.lanPort;
      const freshNM   = parts[4] || dev.netmask;
      const freshGW   = parts[5] || dev.gateway;
      const freshName = parts[6] || dev.devicename;
      const freshDHCP = parts[8] || dev.dhcp;
      const freshFW   = parts[9] ? parts[9].substring(0,5) : dev.fw;
      if (freshIP)   { dev.ipv4 = freshIP; dev.lanPort = freshPort; }
      if (freshNM)   dev.netmask    = freshNM;
      if (freshGW)   dev.gateway    = freshGW;
      if (freshName) dev.devicename = freshName;
      if (freshDHCP) dev.dhcp       = freshDHCP;
      if (freshFW)   dev.fw         = freshFW;
      const wi = devicelist.findIndex(d => d.mac === dev.mac);
      if (wi !== -1) { Object.assign(devicelist[wi], dev); db.data.devices = devicelist; db.write(); }
      consolelog('[udpEdit pre-query] fresh values:', freshIP, freshNM, freshGW);
      window._udpPreQuery = false;
      buildEditModal(detectMismatch(dev.ipv4, dev.netmask, dev.gateway));
    }
  }

  function onPreQueryTimeout() {
    if (preQueryDone) return;
    preQueryDone = true;
    if (Socketserver) Socketserver.off('message', onPreQueryReply);
    consolelog('[udpEdit pre-query] timeout');
    window._udpPreQuery = false;
    ov.innerHTML = `
      <div style="background:#1e1e2e;color:#cdd6f4;border-radius:10px;padding:26px;
        width:min(420px,95vw);box-shadow:0 8px 40px #000a;font-family:'Segoe UI',sans-serif;font-size:13px;">
        <div style="font-size:15px;font-weight:700;color:#f38ba8;margin-bottom:8px;">📡 UDP Unreachable</div>
        <div style="font-size:12px;color:#a6adc8;margin-bottom:16px;line-height:1.6;">
          No response from <b style="color:#cdd6f4;">${dev.mac}</b> (${dev.ipv4||'?'}).<br>
          Device may be off, on a different subnet, or broadcast blocked.
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;">
          <button id="udpNoRespDismiss" style="padding:7px 16px;border-radius:7px;border:none;cursor:pointer;background:#45475a;color:#cdd6f4;font-size:13px;font-weight:600;">Dismiss</button>
          <button id="udpNoRespProceed" style="padding:7px 16px;border-radius:7px;border:none;cursor:pointer;background:#f9e2af;color:#1e1e2e;font-size:13px;font-weight:600;">Edit Anyway</button>
        </div>
      </div>`;
    const autoDismiss = setTimeout(() => { if (ov.parentNode) ov.remove(); }, 8000);
    ov.querySelector('#udpNoRespDismiss').onclick = () => { clearTimeout(autoDismiss); ov.remove(); };
    ov.querySelector('#udpNoRespProceed').onclick = () => {
      clearTimeout(autoDismiss);
      buildEditModal({ gwMismatch: false, nmMismatch: false, diffSubnet: true });
    };
  }

  mtk_server();
  if (Socketserver) {
    Socketserver.on('message', onPreQueryReply);
  } else {
    consolelog('[udpEdit] Socketserver not available — skipping pre-query');
    window._udpPreQuery = false;
    buildEditModal(detectMismatch(dev.ipv4, dev.netmask, dev.gateway));
    return;
  }
  preQueryTimer = setTimeout(onPreQueryTimeout, PRE_TIMEOUT_MS);
  send_brocast_by_ip(dev.ipv4, 9999, 'IPQUERY,0');
  send_brocast_mtk('IPQUERY,0');

  function buildEditModal(mismatch) {
    const { gwMismatch, nmMismatch, diffSubnet } = mismatch;
    const init2   = ifaceFields('lan1');
    const isDHCP2 = init2.dhcp.toUpperCase().includes('ON');
    const diffBadge = diffSubnet
      ? `<span style="background:#3a2d1f;color:#f9e2af;border-radius:5px;padding:2px 7px;font-size:10px;margin-left:6px;">⚠️ Different subnet — UDP only</span>` : '';

    const lan2Label = `LAN2${dev.ipv4s?' ('+dev.ipv4s+')':' — not configured'}`;
    const wifiLabel = `WiFi${dev.ipv4w?' ('+dev.ipv4w+')':' — not configured'}`;
    const ifaceOpts = hasLAN2
      ? `<option value="lan1">LAN1 (${dev.ipv4||'?'})</option>
         <option value="lan2">${lan2Label}</option>
         ${showWifi?`<option value="wifi">${wifiLabel}</option>`:''}` 
      : `<option value="lan1">LAN (${dev.ipv4||'?'})</option>
         ${showWifi?`<option value="wifi">${wifiLabel}</option>`:''}`;
    const showIfaceSel = hasLAN2 || showWifi;

    ov.innerHTML = `
      <div style="background:#1e1e2e;color:#cdd6f4;border-radius:10px;padding:22px 26px;
        width:min(500px,96vw);max-height:90vh;overflow-y:auto;
        box-shadow:0 8px 40px #000a;font-family:'Segoe UI',sans-serif;font-size:13px;">
        <div style="font-size:15px;font-weight:700;margin-bottom:4px;">🖧 Network — UDP Edit${diffBadge}</div>
        <div style="font-size:11px;color:#a6adc8;margin-bottom:8px;">${dev.mac} | ${dev.devicename||''}</div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;
          padding:7px 10px;border-radius:7px;background:#11111b;border:1px solid #313244;flex-wrap:wrap;">
          <span style="font-size:11px;color:#6c7086;">Firmware</span>
          <span style="font-size:12px;font-weight:600;color:#cdd6f4;font-family:monospace;">${dev.fw||'unknown'}</span>
          <span id="fwStatus" style="font-size:10px;padding:2px 7px;border-radius:99px;background:#313244;color:#a6adc8;">⏳ checking…</span>
          <a id="fwLink" href="#" style="font-size:11px;color:#89b4fa;display:none;margin-left:auto;">Download ↗</a>
        </div>
        ${showIfaceSel?`
        <div style="margin-bottom:12px;">
          <label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:4px;">Interface</label>
          <select id="udpIfaceSel" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;">${ifaceOpts}</select>
        </div>`:''}

        ${(dev.ipv6||dev.ipv6gw)?`
        <div style="margin-bottom:10px;padding:6px 10px;border-radius:7px;
          background:#11111b;border:1px solid #313244;">
          <div style="font-size:10px;color:#6c7086;margin-bottom:4px;
            text-transform:uppercase;letter-spacing:.05em;">IPv6 — read only</div>
          <div style="display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;margin-bottom:3px;">
            <span style="font-size:10px;color:#6c7086;white-space:nowrap;min-width:40px;">Addr</span>
            <span id="udpIPv6val" style="font-size:10px;color:#89dceb;
              font-family:monospace;word-break:break-all;">${dev.ipv6||'—'}</span>
          </div>
          <div style="display:flex;gap:6px;align-items:baseline;flex-wrap:wrap;">
            <span style="font-size:10px;color:#6c7086;white-space:nowrap;min-width:40px;">GW</span>
            <span id="udpIPv6gwval" style="font-size:10px;color:#89b4fa;
              font-family:monospace;word-break:break-all;">${dev.ipv6gw||'—'}</span>
          </div>
        </div>`:''}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div><label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:3px;">Device Name</label>
          <input id="udpName" value="${dev.devicename||''}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
          <div><label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:3px;">Port</label>
          <input id="udpPort" type="number" value="${init2.port}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
        </div>
        <div style="margin-bottom:10px;"><label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:3px;">DHCP</label>
          <select id="udpDhcp" style="background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:5px 8px;font-size:13px;outline:none;">
            <option value="OFF" ${!isDHCP2?'selected':''}>Static</option>
            <option value="ON" ${isDHCP2?'selected':''}>DHCP</option>
          </select>
        </div>
        <div id="udpStaticFields">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
            <div><label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:3px;">IP Address</label>
            <input id="udpIP" value="${init2.ip}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
            <div><label style="font-size:11px;color:${nmMismatch?'#f9e2af':'#89b4fa'};display:block;margin-bottom:3px;">${nmMismatch?'<s>Netmask</s> ⚠️':'Netmask'}</label>
            <input id="udpNetmask" value="${init2.nm}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid ${nmMismatch?'#f9e2af':'#45475a'};border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
          </div>
          <div style="margin-bottom:12px;"><label style="font-size:11px;color:${gwMismatch?'#f38ba8':'#89b4fa'};display:block;margin-bottom:3px;">${gwMismatch?'<s>Gateway</s> ⚠️ outside subnet':'Gateway'}</label>
          <input id="udpGateway" value="${init2.gw}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid ${gwMismatch?'#f38ba8':'#45475a'};border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">
          <div><label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:3px;">Username</label>
          <input id="udpUser" value="${dev.username||'admin'}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
          <div><label style="font-size:11px;color:#89b4fa;display:block;margin-bottom:3px;">Password</label>
          <input id="udpPass" type="text" value="${dev.password||'12345678'}" style="width:100%;box-sizing:border-box;background:#11111b;border:1.5px solid #45475a;border-radius:6px;color:#cdd6f4;padding:6px 8px;font-size:13px;outline:none;"></div>
        </div>
        <div id="udpEditMsg" style="font-size:12px;min-height:18px;margin-bottom:10px;color:#a6e3a1;"></div>
        <div style="display:flex;gap:10px;justify-content:flex-end;">
          <button id="udpEditCancel" style="padding:7px 18px;border-radius:7px;border:none;cursor:pointer;background:#45475a;color:#cdd6f4;font-size:13px;font-weight:600;">Cancel</button>
          <button id="udpEditApply" style="padding:7px 18px;border-radius:7px;border:none;cursor:pointer;background:#89b4fa;color:#1e1e2e;font-size:13px;font-weight:600;">📡 Apply via UDP</button>
        </div>
      </div>`;

    if (isDHCP2) ov.querySelector('#udpStaticFields').style.display = 'none';
    ov.querySelector('#udpDhcp').addEventListener('change', function() {
      ov.querySelector('#udpStaticFields').style.display = this.value === 'ON' ? 'none' : '';
    });

    const ifaceSel = ov.querySelector('#udpIfaceSel');
    if (ifaceSel) {
      ifaceSel.addEventListener('change', function() {
        const f = ifaceFields(this.value);
        ov.querySelector('#udpIP').value      = f.ip;
        ov.querySelector('#udpNetmask').value = f.nm;
        ov.querySelector('#udpGateway').value = f.gw;
        ov.querySelector('#udpPort').value    = f.port;
        const dhcpOn = f.dhcp.toUpperCase().includes('ON');
        ov.querySelector('#udpDhcp').value = dhcpOn ? 'ON' : 'OFF';
        ov.querySelector('#udpStaticFields').style.display = dhcpOn ? 'none' : '';
        const msgEl = ov.querySelector('#udpEditMsg');
        if (this.value === 'lan2' && !dev.ipv4s) {
          msgEl.style.color = '#f9e2af';
          msgEl.textContent = '⚠️ LAN2 not yet configured — enter a new IP';
        } else { msgEl.textContent = ''; }
      });
    }

    ov.querySelector('#udpEditCancel').addEventListener('click', () => ov.remove());

    ov.querySelector('#udpEditApply').addEventListener('click', () => {
      const msgEl = ov.querySelector('#udpEditMsg');
      const iface = ifaceSel ? ifaceSel.value : 'lan1';
      const fields = {
        iface,
        name:    ov.querySelector('#udpName').value.trim(),
        ip:      ov.querySelector('#udpIP').value.trim(),
        netmask: ov.querySelector('#udpNetmask').value.trim(),
        gateway: ov.querySelector('#udpGateway').value.trim(),
        port:    ov.querySelector('#udpPort').value.trim(),
        dhcp:    ov.querySelector('#udpDhcp').value,
        user:    ov.querySelector('#udpUser').value.trim(),
        pass:    ov.querySelector('#udpPass').value,
      };
      if (!fields.user) { msgEl.style.color='#f38ba8'; msgEl.textContent='Username required'; return; }
      if (!fields.pass) { msgEl.style.color='#f38ba8'; msgEl.textContent='Password required'; return; }

      consolelog('[Apply] iface:', fields.iface, 'ip:', fields.ip, 'nm:', fields.netmask, 'gw:', fields.gateway);
      consolelog('[Apply] dev.ipv4:', dev.ipv4, 'dev.nm:', dev.netmask, 'dev.gw:', dev.gateway, 'dev.port:', dev.lanPort);
      consolelog('[Apply] dev.name:', dev.devicename, 'mac:', dev.mac);

      msgEl.style.color = '#a6adc8';
      msgEl.textContent = '📡 Sending…';

      const sentCmd = sendUdpNetworkEdit(dev, fields);
      consolelog('[Apply] sentCmd:', sentCmd || '(empty — nothing changed or no match)');

      if (sentCmd) {
        ov._devMac = dev.mac;
        ov._iface  = iface;
        window._udpEditOverlay = ov;
        const is32      = dev.mac.toUpperCase().startsWith('00-32-');
        const rebootSec = is32 ? 10 : 100;
        ov.querySelector('#udpEditApply').disabled = true;
        msgEl.innerHTML = `
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <svg width="48" height="48" viewBox="0 0 48 48" style="flex-shrink:0;transform:rotate(-90deg);">
              <circle cx="24" cy="24" r="20" fill="none" stroke="#313244" stroke-width="5"/>
              <circle id="udpArc" cx="24" cy="24" r="20" fill="none" stroke="#a6e3a1" stroke-width="5"
                stroke-dasharray="125.66" stroke-dashoffset="0" stroke-linecap="round"
                style="transition:stroke-dashoffset .9s linear,stroke .5s;"/>
            </svg>
            <div>
              <div style="color:#a6e3a1;font-weight:600;font-size:13px;">📡 Sent</div>
              <div style="color:#89b4fa;font-size:10px;margin-top:2px;font-family:monospace;word-break:break-all;">${sentCmd}</div>
              <div style="color:#a6adc8;font-size:11px;margin-top:4px;">Waiting <span id="udpCountSec">${rebootSec}</span>s…</div>
            </div>
          </div>`;
        const arc = ov.querySelector('#udpArc');
        const secSpan = ov.querySelector('#udpCountSec');
        const CIRCUM = 125.66;
        let remaining = rebootSec;
        const tick = setInterval(() => {
          remaining--;
          const pct = remaining / rebootSec;
          if (arc)     { arc.style.strokeDashoffset = String(CIRCUM * (1 - pct)); arc.style.stroke = pct > 0.3 ? '#a6e3a1' : '#f9e2af'; }
          if (secSpan) secSpan.textContent = remaining;
          if (remaining <= 0) {
            clearInterval(tick);
            if (arc) arc.style.stroke = '#89b4fa';
            const statusDiv = ov.querySelector('#udpEditMsg div > div:last-child');
            consolelog('[udpEdit] reboot timer done, selmode=' + selmode);
            if (selmode === 'ipc') {
              if (statusDiv) statusDiv.textContent = '🔄 Re-polling…';
              const devEntry = devicelist.find(d => d.mac === ov._devMac);
              if (devEntry && typeof ipFallbackRequest === 'function') ipFallbackRequest(ov._devMac, 'getpower');
              setTimeout(() => { if (ov.parentNode) { ov.remove(); window._udpEditOverlay = null; } }, 3000);
            } else {
              if (statusDiv) statusDiv.textContent = '🔍 Rescanning…';
              listenpmsg = 1;
              send_brocast('IPQUERY,0');
              setTimeout(() => { if (ov.parentNode) { ov.remove(); window._udpEditOverlay = null; } }, 4000);
            }
          }
        }, 1000);
        ov._countdownTick = tick;
        ov.querySelector('#udpEditCancel').onclick = () => {
          clearInterval(tick); ov.remove(); window._udpEditOverlay = null;
        };
      } else {
        msgEl.style.color = '#f9e2af';
        msgEl.textContent = '⚠️ Nothing changed — modify a field and try again';
      }
    });

    // Firmware check
    (async function() {
      const fwEl = ov.querySelector('#fwStatus');
      const fwLink = ov.querySelector('#fwLink');
      if (!fwEl) return;
      try {
        const macClean = dev.mac.replaceAll('-','');
        const resp = await fetch(`https://myipedit.com/test/ip_find.asp?mac=${macClean}`,
          { method:'GET', headers:{'Content-Type':'application/x-www-form-urlencoded'} });
        const txt = await resp.text();
        const parts = txt.split('#');
        let latestFW='', productURL='';
        for (let i=1;i<parts.length;i++) {
          const fields=parts[i].split('|');
          if (fields.length>=3 && fields[2].toUpperCase()===macClean.toUpperCase()) {
            latestFW=(fields[0]||'').substring(0,14).trim();
            productURL=(fields[9]||'').trim();
            break;
          }
        }
        if (!latestFW) { fwEl.textContent='— not found'; return; }
        const parse=fw=>{const m=fw.match(/v?(\d+[\.\d]+)/i);return m?m[1]:fw;};
        const cur=parse(dev.fw||''), lat=parse(latestFW);
        consolelog('[fw check] current:', cur, 'latest:', lat);
        if (cur===lat) { fwEl.style.background='#1f3a26'; fwEl.style.color='#a6e3a1'; fwEl.textContent='✅ Up to date'; }
        else if (cur<lat) {
          fwEl.style.background='#3a2d1f'; fwEl.style.color='#f9e2af'; fwEl.textContent='⬆ Update: '+latestFW;
          if (productURL&&fwLink) { fwLink.href=productURL.startsWith('http')?productURL:'https://'+productURL; fwLink.style.display='block'; }
        } else { fwEl.style.background='#1c2a3a'; fwEl.style.color='#89b4fa'; fwEl.textContent='✓ Newer than server'; }
      } catch(e) { if(fwEl){fwEl.style.color='#6c7086';fwEl.textContent='— check failed';} }
    })();
  }
}
