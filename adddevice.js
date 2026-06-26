
var msgid = 0;
const MSG_MAX  = 100;   // rolling window: keep last 100 lines
const LOG_LINES = [];   // internal ring buffer

function consolelog(...args) {
  // Accept any number of arguments (mirrors console.log signature)
  const text = args.map(a => {
    if (a === null) return 'null';
    if (a === undefined) return 'undefined';
    if (typeof a === 'object') { try { return JSON.stringify(a); } catch(e) { return String(a); } }
    return String(a);
  }).join(' ');

  // Increment first so number starts at 01 and increases 01→99→00→01…
  msgid = (msgid + 1) % MSG_MAX;
  const num = String(msgid).padStart(2, '0');
  const line = num + ') ' + text;

  // Ring buffer: always exactly MSG_MAX lines
  LOG_LINES.push(line);
  if (LOG_LINES.length > MSG_MAX) LOG_LINES.shift();

  // Rebuild textarea from ring buffer
  if (typeof mesgResponse !== 'undefined' && mesgResponse) {
    mesgResponse.value = LOG_LINES.join('\n');
    mesgResponse.scrollTop = mesgResponse.scrollHeight;
  }

  // Also mirror to devtools console
  console.log('[ipc]', text);
}

// Clear button — call from HTML: clearLog()
function clearLog() {
  msgid = 0;
  LOG_LINES.length = 0;
  if (typeof mesgResponse !== 'undefined' && mesgResponse) mesgResponse.value = '';
}

function showEditMenu(lmac,lcmd,title) {
 console.log("showEditMenu called lmac=",lmac,"title=",title);
 console.log("EditMenu element=",EditMenu,"current display=",EditMenu.style.display);
 EditMenu.classList.remove("minimized");
 EditMenu.style.top = "";
 EditMenu.style.left = "";
 EditMenu.style.width = "";
 EditMenu.style.height = "";
 if(editMinBtn){ editMinBtn.textContent = "—"; editMinBtn.title = "Minimize"; }
 EditMenu.style.display = "block";
 console.log("EditMenu display SET to block, now=",EditMenu.style.display, "computed=",window.getComputedStyle(EditMenu).display);
 if(lmac.length==17){
 let ldev = devicelist.find(sdev => sdev.mac ===  lmac);
 console.log("ldev found=",!!ldev);
 EditMenu.cmd = lcmd;
 if(ldev){
 editName.value = ldev.devicename;
 editMac.value = lmac;
 editIP.value = ldev.ipv4;
 editPort.value = ldev.lanPort;
 editImage.src =  devicepic(lmac)[0]|| "default.png";
 editUser.value =ldev.username;
 editPass.value= ldev.password;
 editGateway.value= ldev.gateway;
 editNetmask.value=  ldev.netmask;
 editTitle.innerHTML=ldev.devicename;
 edmac.innerHTML= `${ldev.mac}`;
 efw.innerHTML=ldev.fw.substring(0,5);
 edmdns.innerHTML= `<a class="dev_mdns" id='url${smdns(ldev.mac,ldev.lanPort)}' >${smdns(ldev.mac,ldev.lanPort)}</a>`
 edCity.innerHTML= `(${ldev.city},${ldev.country})`
 edIPv6.innerHTML=`<a href="http://[${ldev.ipv6}]:${ldev.lanPort}" target="_blank" rel="noopener">http://[${ldev.ipv6}]:${ldev.lanPort}</a>`
 edIPv4.innerHTML=`http://${ldev.ipv4}:${ldev.lanPort}`
//  edDhcp.innerHTML =`<select class="select" id="editDhcp" > <option value=0 selected>Static</option>
//                 <option value=1 >DHCP</option>`
//  edmod.innerHTML =`<select class="select" id="editcmode" > <option value=0 selected>Local</option>
//                 <option value=1 >internet</option>`

//  EditMenu.value= title;
 if(edCity.innerHTML.length<5){edCity.innerHTML=""}
 if(edIPv6.innerHTML.length<15){edIPv6.innerHTML=""}
 if(edIPv4.innerHTML.length<7){edIPv4.innerHTML=""}
 if(edmdns.innerHTML.length<40){ edmdns.innerHTML=""}
 editcmode.value = (ldev.cmode=="LAN")?0:1
 editDhcp.value=(ldev.dhcp.includes("ON")? 1: 0);
dhcpchange();
 }}
if(title=="Configuration"){ 
  editMac.readOnly = true; 
 editTopic.innerHTML= title;
setmac.style.display="none";
setedit.style.display="block";
  xbody.style.opacity="0.2";
 editDhcp.style.visibility= "visible"
 editcmode.style.visibility= "visible"  
editError.innerHTML= "";
  }

if(title=="Authorization Required")
{
if(lcmd.includes("etpower")){ editTopic.innerHTML= lcmd.substring(0,8)+ " Error"}

editError.innerHTML= title;
setmac.style.display="none";
setedit.style.display="none";
editDhcp.style.visibility= "hidden";
 editcmode.style.visibility="hidden"
  xbody.style.opacity="0.2";
}

if(title=="Add new device")
{
  // edcontent.style.visibility="hidden"
  infobox.style.display= "none"
  editTitle.innerHTML= title;
  setmac.style.display="block";
  editMac.readOnly=false;
  setedit.style.display="block";
  xbody.style.opacity="0";
 editDhcp.style.visibility= "hidden"
 editcmode.style.visibility="hidden"
 edmac.innerHTML = "Add new device"; 
 ldev =devini();
 editName.value = ldev.devicename;
 editMac.value= ""
 editIP.value = "";
 editPort.value = "";
 editImage.src =   "";
 editGateway.value= "";
 editNetmask.value=  "";
 editTitle.innerHTML="";
 efw.innerHTML=""
 edmdns.innerHTML= "";
 edCity.innerHTML= "";
 edIPv6.innerHTML= "";
 edIPv4.innerHTML= "";
 editPass.value= "";
 editUser.value= "";

}  
  // xbody.style.visibility = "hidden";
}

async function  addmyipedit(dev){
      editName.value = dev.devicename;
      editIP.value = dev.ipv4;
      editPort.value = dev.lanPort;
      editImage.src =  devicepic(dev.mac)[0]|| "default.png";
      editUser.value = dev.username;
      editPass.value=  dev.password;
      editGateway.value= dev.gateway;
      editNetmask.value=  dev.netmask;
      editTitle.innerHTML= dev.devicename;
      edmac.innerHTML= dev.mac;
      efw.innerHTML= dev.fw.substring(0,5);
      edmdns.innerHTML= `<a class="dev_mdns" id='url${smdns(dev.mac,dev.lanPort)}' >${smdns(dev.mac,dev.lanPort)}</a>`
      if(edmdns.innerHTML.length<40){ edmdns.innerHTML=""}
      edIPv4.innerHTML=`http://${dev.ipv4}:${dev.lanPort}`   
   try {
           const response = await fetch(`https://myipedit.com/test/ip_find.asp?mac=${dev.mac.replaceAll("-","")}`, {  method: "GET", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
           response.txt = await response.text(); // or .json() if expecting JSON         
           console.log("myipedit response",response.txt);  
           ippower_list_O = ippower_list;
           ippower_list=[];  
           parsemyipedit(response.txt)
           idev=ippower_list[0];
           edCity.innerHTML=   `(${idev.city},${idev.country})`
           edIPv6.innerHTML=`<a href="http://[${idev.ipv6}]:${idev.lanPort}" target="_blank" rel="noopener">http://[${idev.ipv6}]:${idev.lanPort}</a>`
          if(edCity.innerHTML.length<5){edCity.innerHTML=""}
          if(edIPv6.innerHTML.length<15){edIPv6.innerHTML=""}
          if(edIPv4.innerHTML.length<7){edIPv4.innerHTML=""}
           return response;
            } catch (err) {
            console.log("myipedit failed:", err );
            return false
            }
           
    
}

function menuinit(){
  getLocalIPs();
  db.read()
  if (!db.data) {
  db.data = { devices: [] }
  db.write()
  }
  EditMenu.style.display = "none";
  queryMenu.style.display = "none";
  initEditMenuControls();
  
  devicelist = db.data.devices;
  mainmenu.addEventListener("click", async (e) => {
            console.log("mainmenu clicked, hiding EditMenu, target=",e.target.textContent);
            queryMenu.style.display= "none";
            EditMenu.style.display =  "none";  
            
            // xbody.style.visibility="hidden";
              xbody.style.opacity="0";
            getLocalIPs();
        let seltarget= e.target.textContent;
        if(seltarget=='Device List'){
            selmode ='ipc'
               Clean.innerHTML="🗑"
            ipc() 
          }
        if(seltarget=='Lan Search'){
            if(selmode=='ipc'){ refresh_search_table();}
            else {  send_brocast('IPQUERY,0'); }
            selmode='search';
            
          }
      if(seltarget=='Internet Search'){
            if(selmode=='ipc'){ refresh_search_table();}
            else { queryMenu.style.display= "block"; }    
            selmode ="internet"

          }
      if(seltarget=='Manual Add'){
            selmode ='manual'
            
            showEditMenu("", "set.cmd?cmd=getpower","Add new device");
          }
        // if(seltarget=='Search92'){
        //     selmode ='manual'
            
        //     search92();
        //   }
      if(e.target.id=='Clean')
      {
         if(selmode=="ipc" &&  Clean.innerHTML=="🗑")
         {
          Clean.innerHTML="Clean All Data?"
          return;
         }
         if(selmode=="ipc" &&  Clean.innerHTML=="Clean All Data?")
          { 
               db.data.devices=[];
                db.write()
            Clean.innerHTML="🗑"
            ipc();
          }
      }
      })

  onMsg.addEventListener("click", () => {  showMsg()  })
  queryMenu.addEventListener("change",(e) =>{ if(e.target.id=="querysel") {namemac.value = "";   console.log("query click",e.target.id);}})
  queryMenu.addEventListener("input",(e) =>{  console.log("query input",e.target.value, e.target.id); })
  queryMenu.addEventListener("click", async (e) => {

    let tag=["mac","name","country","city"];
          //console.log("query click",e.target.value, e.target.id); 
            if(e.target.id== "queryapply"){  
               if(namemac.value.length<3){
                consolelog("at least 3 characters long!");
                return;
               }
                 ippower_list_O = ippower_list;
                 ippower_list=[];  
              try {
              const response = await fetch(`https://myipedit.com/test/ip_find.asp?${tag[querysel.value]}=${namemac.value.replaceAll("-","")}`, {  method: "GET", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
              response.text = await response.text(); // or .json() if expecting JSON
             // console.log("myipedit response",response.text);
              parsemyipedit(response.text);
              queryMenu.style.display = "none"
              refresh_search_table();
            //  xbody.style.visibility = "visible"
               xbody.style.opacity="1";      
              return response;
              } catch (err) {
              console.log(`https://myipedit.com/test/ip_find.asp?mac=${namemac.value.replaceAll("-","")}`,"httpGET failed:", err );
                return false
              }
                    
            }
            if(e.target.id== "queryCancel"){  
              queryMenu.style.display = "none"
             // xbody.style.visibility = "visible"  
              xbody.style.opacity="1";      
            } 
    })

 EditMenu.addEventListener('input', (e) => {
      if(e.target.id=="editMac"){ 
         inputValue = e.target.value.toUpperCase().replace(/[^0-9A-F-]/gi,''); 
         console.log('Input value changed:', inputValue);
         if(e.inputType==  'insertText' &&  editMac.value.length%3==2 && editMac.value.length<17) { editMac.value = inputValue +"-";}  
         editImage.src = devicepic(inputValue)[0];  
         if(editImage.src!=""){ infobox}
        }
});
 EditMenu.addEventListener("change",(e) =>{ 
  if(e.target.id=="editcmode"){ cmodechange();}
  if(e.target.id=="editDhcp") { dhcpchange(); }   
 
})
EditMenu.addEventListener("click", async (e) => {
   editError.textContent = "";
      let  eid = e.target.id;
      let  ecid= e.currentTarget.id;
      console.log("click eid:",eid," ecid:",ecid, EditMenu.cmd)
       if(eid == "infobox"){
        editcmode.disabled= false
          setedit.disabled = true
       console.log("editcomde", setedit.disabled ,"editcomde", editcmode.disabled)
       return
       }
        if(eid == "setedit"){
        editcmode.disabled= true
        setedit.disabled = false;
        console.log("editcomde", setedit.disabled ,"editcomde", editcmode.disabled)
        return
       }
       if(eid=="btneditChk"){ 
          devicemac= editMac.value;
          send_brocast('IPQUERY,0');
          return;
       }
      if(eid=="btneditCancel"){
      EditMenu.style.display = "none"
      // xbody.style.visibility = "visible"   
      xbody.style.opacity="1";
      return;
      }

    
      if(eid=="btneditApply"){
              let fdev = devicelist.find(adev => adev.mac ===  edmac.innerHTML);
            if( editTopic.innerHTML.includes('etpower Error') || editTopic.innerHTML=="Authorization Required")
              { 
              const success = await  tryAuth(edmac.innerHTML, editUser.value, editPass.value,EditMenu.cmd);
              if (success) {
              //  let fdev = devicelist.find(adev => adev.mac ===  editMac.textContent);
                fdev.username = editUser.value
                fdev.password = editPass.value
                db.data.devices= devicelist;
                db.write()
                editError.textContent = "Login Successful!"

                setTimeout(async () => {
                EditMenu.style.display = "none";
                // xbody.style.visibility =    "visible";
                xbody.style.opacity="1"; 
                if(selmode=="ipc"){
                  drawState(fdev);
                  // Credentials now correct — fetch all device data (ping, schedule, etc.)
                  editError.textContent = "Fetching device info...";
                  const ok = await getinfo(edmac.innerHTML);
                  if(ok) {
                    db.data.devices = devicelist;
                    db.write();
                    drawEach(fdev);
                    editError.textContent = "";
                  } else {
                    editError.textContent = "Info fetch failed.";
                  }
                }
                if(selmode=="search"){ addDeviceInfo(edmac.innerHTML)   }
                
                }, 1000);
              } else {  editError.textContent = "Login failed. Try again!";  }
            } 
  
  
    if(selmode=="manual"){
       editMac.value.replace(/[^0-9A-F-]/gi,'');
       if(editMac.value.length!=17) { editError.innerHTML= "invalid mac!";  return;}
      let fdev = devicelist.find(adev => adev.mac ===  editMac.value);
      if(!fdev) { fdev =  devini();
                  fdev.mac= editMac.value
                  devicelist.push(fdev)       
        }      
        const index = devicelist.findIndex(dev => dev.mac ===  editMac.value);
        devicelist[index].ipv4= editIP.value;
        devicelist[index].username = editUser.value;
        devicelist[index].password = editPass.value;
        devicelist[index].devicename= editName.value;
        devicelist[index].gateway = editGateway.value;
        devicelist[index].lanPort= editPort.value;
        devicelist[index].dhcp= (editDhcp.value==0) ? "OFF":"ON";
        devicelist[index].cmode = (editDhcp.value==0) ? "LAN":"internet";          
        devicelist[index].username = editUser.value
        devicelist[index].password = editPass.value;
        db.data.devices= devicelist;
        db.write()
      const success = await  tryAuth(editMac.value, editUser.value, editPass.value,EditMenu.cmd); 
        if (success) {
      //  let fdev = devicelist.find(adev => adev.mac ===  editMac.textContent);
   
        editError.textContent = "Login Successful!"

        setTimeout(() => {
        EditMenu.style.display = "none";
        // xbody.style.visibility =    "visible"; 
        selmode = "ipc"
        xbody.style.opacity="1";

        }, 1000);
       
      //device.mac = device.mac + "-auth"; // or set to real mac if updated
     // onSuccess(ldev);
      } else {
      editError.textContent = "Login failed. Try again!";
      }}

  if(editTopic.innerHTML=="Configuration"){//UDP set value
    editcmd = "";   

    if(setedit.disabled){
      setTimeout(() => {
        EditMenu.style.display = "none";
        // xbody.style.visibility =    "visible"; 
         xbody.style.opacity="1";
         const index = devicelist.findIndex(dev => dev.mac ===  editMac.value);
         if(selmode=="ipc") { drawEach(devicelist[index])}
        }, 2000);

      }
    update_network()
    //   const success = await  tryAuth(edmac.innerHTML, editUser.value, editPass.value,EditMenu.cmd);
    //     if (success) {
    //   //  let fdev = devicelist.find(adev => adev.mac ===  editMac.textContent);
    //     fdev.username = editUser.value
    //     fdev.password = editPass.value
    //     db.data.devices= devicelist;
    //     db.write()
    //     editError.textContent = "Login Successful!"

    //     setTimeout(() => {
    //     EditMenu.style.display = "none";
    //       xbody.style.opacity="1";
    //     // xbody.style.visibility =    "visible"; 
    //     }, 1000);
       
    //   //device.mac = device.mac + "-auth"; // or set to real mac if updated
    //  // onSuccess(ldev);
    //   } else {
    //   editError.textContent = "Login failed. Try again!";
    //   }
    
     // UDP set value
    
    
    } 

  }
})}


//      if(editIP.value == fdev.ipv4)
        
//       const success = await  tryAuth(edmac.innerHTML, editUser.value, editPass.value,EditMenu.cmd);
//       if (success) {
//       //  let fdev = devicelist.find(adev => adev.mac ===  editMac.textContent);
//         fdev.username = editUser.value
//         fdev.password = editPass.value
//         db.data.devices= devicelist;
//         db.write()
//         editError.textContent = "Login Successful!"

//         setTimeout(() => {
//         EditMenu.style.visibility = "hidden";
//         xbody.style.visibility =    "visible"; 
//         }, 1000);
       
//       //device.mac = device.mac + "-auth"; // or set to real mac if updated
//      // onSuccess(ldev);
//       } else {
//       editError.textContent = "Login failed. Try again!";
//       }} 
// })
async function cmodechange(){
 index = devicelist.findIndex(fdev => fdev.mac ===  editMac.value);
 devicelist[index].cmode= (editcmode.value==0)? "LAN" : "Internet"
 document.getElementById(`cmode${dev.mac}`).innerHTML = devicelist[index].cmode;
  db.data.devices= devicelist;
  db.write()

   
  devicemac= edmac.innerHTML
 if(editcmode.value==1){ 
  console.log(index,"httpstatus", devicelist[index].httpstatus);
  //httpstatus: "",cntenable: "",cntstatus: "",ipsenable: "",ipsstatus: "",snmp: "###########", rule: "#########", interop: "#########",
 
    if(devicelist[index].httpstatus==1){
      let enc =  enableCNT(devicemac,1);
      console.log("enable cnt",enc);
    } else { editError.innerHTML= "HTTP setup unavailable " }
}
else {
  // httprequest(devicemac,"getpower");
  
  //  await setWhenFree();
   // editError.innerHTML= document.getElementById(`state${devicemac}`).innerHTML;
   }
   if( selmode=="ipc")
  {
 
      editcmode.disabled= false;
        setedit.disabled = true;

  }  
}


// function setWhenhttpFree() {
//   return new Promise((resolve) => {
//     const interval = setInterval(() => {
      
//       if(document.getElementById(`state${devicemac}`).innerHTML!="http busy!") {
//         console.log("free to null")
//        console.log("document.getElementById(state",`${devicemac})=`,`document.getElementById("state${devicemac}")`)
//         clearInterval(interval);
//         resolve(true);
//       }
//     }, 500);
//   });
// }



function initEditMenuControls(){
 const modal = EditMenu;
 const minBtn = editMinBtn;
 const dragHandle = editMenuHeader;
 if(!modal || !minBtn || !dragHandle){ console.log("initEditMenuControls: missing element(s)"); return; }

 // ---- Minimize / Restore ----
 minBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const isMin = modal.classList.contains("minimized");
  if(isMin){
   // restore to default size & location
   modal.classList.remove("minimized");
   modal.style.top = "";
   modal.style.left = "";
   modal.style.width = "";
   modal.style.height = "";
   minBtn.textContent = "—";
   minBtn.title = "Minimize";
  } else {
   modal.classList.add("minimized");
   minBtn.textContent = "▢";
   minBtn.title = "Restore";
  }
 });

 // ---- Drag to move ----
 let dragging = false;
 let startX = 0, startY = 0, startTop = 0, startLeft = 0;

 dragHandle.addEventListener("mousedown", (e) => {
  if(e.target === minBtn){ return; }
  dragging = true;
  const rect = modal.getBoundingClientRect();
  // switch from the default %-based position to a pixel-based one so it can move freely
  modal.style.left = rect.left + "px";
  modal.style.top = rect.top + "px";
  startX = e.clientX;
  startY = e.clientY;
  startLeft = rect.left;
  startTop = rect.top;
  dragHandle.style.cursor = "grabbing";
  e.preventDefault();
 });

 document.addEventListener("mousemove", (e) => {
  if(!dragging){ return; }
  const dx = e.clientX - startX;
  const dy = e.clientY - startY;
  let newLeft = startLeft + dx;
  let newTop = startTop + dy;
  // keep the panel from being dragged completely off-screen
  const maxLeft = window.innerWidth - modal.offsetWidth;
  const maxTop = window.innerHeight - modal.offsetHeight;
  newLeft = Math.min(Math.max(0, newLeft), Math.max(0, maxLeft));
  newTop = Math.min(Math.max(0, newTop), Math.max(0, maxTop));
  modal.style.left = newLeft + "px";
  modal.style.top = newTop + "px";
 });

 document.addEventListener("mouseup", () => {
  if(dragging){
   dragging = false;
   dragHandle.style.cursor = "move";
  }
 });
}

function dhcpchange(){

if(editDhcp.value==1)
{
 editIP.disabled = true;
 editNetmask.disabled = true;
 editGateway.disabled = true;
}
else {
 editIP.disabled = false;
 editNetmask.disabled = false;
 editGateway.disabled = false;
}

}

function parsemyipedit(response) {

  
total = response.split("#").length -2 ;
respT = response.split("#");
xbody.innerHTML = ""
for(i=1;i<=total;i++)
{

var dev = devini();  
respI= respT[i].split("|");
if(respI.length!=10){ console.log("error count !=10",respI); continue;}
// console.log(respI)
dev.fw= respI[0].substring(0,5);
dev.devicename =respI[1];
smac= respI[2].toUpperCase(); 
dev.mac=smac.substring(0,2)+"-"+smac.substring(2,4)+"-"+smac.substring(4,6)+"-"+smac.substring(6,8)+"-"+smac.substring(8,10)+"-"+smac.substring(10,12)
dev.wanPort= respI[3];
dev.wanip=respI[4];
if(respI[5]!="Country"){dev.country=respI[5];}
if(respI[6]!="City"){dev.city=respI[6];}
if(respI[7].split(":").length==8){dev.ipv6= respI[7];} else {if(respI[7].includes("remark")) {dev.remark= respI[7];}}
dev.ipv4=respI[8].split(":")[0];
dev.lanPort= respI[8].split(":")[1];
dev.remark=""
if(!respI[9].includes("user:pass")){ dev.remark=respI[9]}
var  index = devicelist.findIndex(fdev => fdev.mac ===  dev.mac);
        if (index !== -1) {  
                devicelist[index].fw= dev.fw;
                devicelist[index].devicename= dev.devicename;
                devicelist[index].wanPort= dev.wanPort;
                devicelist[index].wanip= dev.wanip;
                devicelist[index].country= dev.country;
                devicelist[index].city=dev.city;
                devicelist[index].ipv6=dev.ipv6;
                devicelist[index].ipv4=dev.ipv4;
                devicelist[index].lanPort =dev.lanPort;
                devicelist[index].remark=dev.remark;
                db.data.devices= devicelist;
                db.write()
               
        }
     index = ippower_list_O.findIndex(fdev => fdev.mac ===  dev.mac);
        if (index !== -1) {  
             dev.gateway=  ippower_list_O[index].gateway;
              dev.netmask = ippower_list_O[index].netmask;
            }
         ippower_list.push(dev);
       dev.cmode = "internet"
       
 }
    

}

// 0:"v1.02_20250811"
// 1:"hy9655"
// 2:"003255000104"
// 3:"80"
// 4:"171.105.48.4"
// 5:"Country"
// 6:"City"
// 7:"fe80:0000:0000:0000:0232:55ff:fe00:0104"
// 8:"192.168.31.105"
// 9
// : 
// "remark3"

  // mac: "00-00-00-00-00-00",ipv4: "", netmask: ";;;;",gateway: "", devicename: "", dhcp: "", fw: "",boot: "", ipv6: "", wanip:"", port: "", sport: "",
  //       dns: "", protocols: "########", netsetup: "#####", lan2: "###",type: "", mdns: "", mport: "", textRecord: "",Raddr: "", domain: "", ssid: "",
  //       inuse: "1",mqttprotocol: "#######",username: "admin",password: "12345678",ddns: "",cmode: "",productURL: "",listid: 0,lasttime: "",initdate: "",uptime: "",
  //       httpstatus: "",cntenable: "",cntstatus: "",ipsenable: "",ipsstatus: "",snmp: "###########", rule: "#########", interop: "#########",
  //       smtp: "#########",remark: "#######",arMail: ";;;;;;;;", arBeep: ";;;;;;;;",arPName: ";;;;;;;;", arPVal: ";;;;;;;;",
  //       arPDef: ";;;;;;;;",arWol: ";;;;;;;;", arSol: ";;;;;;;;", schedules: "##############################", schedulesT: "##############################",
  //       ping_address: "########",ping_config: "########", ping_timeX: "########",ping_lanrule: "########",syslog: "",bWifi:"", btnv:[2,2,2,2,2,2,2,2]



