//const ipc = require('electron').ipcRenderer;
scanmsg_tf=['PCEdit\x02'];
/*********************************** */

//const buttonCreated = document.getElementById('ipscan'); 
var selmac;
var devlistj_tf={};
var HOST = require("ip").address();
let iputils_tf = {
};
/*************************** */  
// buttonCreated.addEventListener('click', function (event) { 

  function search92(){
  console.log('scan TF now');
  const dgram = require('dgram');
  const server_tf = dgram.createSocket('udp4');
  const client_tf = dgram.createSocket('udp4');
  udpmsg_tf={};
  server_tf.on('close',()=>{ console.log('server_tf.socket  已關閉');});
  server_tf.on('error',(err) => {  console.log(`server error:\n${err.stack}`);
                                server_tf.close();});
  server_tf.on('listening', () => { const address = server_tf.address();
                                console.log(`server listening ${address.address}:${address.port}`);});
  server_tf.bind(4000, HOST);
  server_tf.on('message', (msg, rinfo) => {
        if(`${msg}`.indexOf('IPCam') == 0) {
          var devinfo={};
          var Compare_data=msg;
          var Compare_str="eth1";
          var str_len=Compare_str.length;
          var index=Compare_data.indexOf(Compare_str);
          devinfo.ip=msg[index+str_len]+'.'+msg[index+str_len+1]+'.'+msg[index+str_len+2]+'.'+msg[index+str_len+3];
          //console.log("IP:"+devinfo.ip);

          index+=(str_len+4);
          devinfo.mac=iputils_tf.DecimalToHex(msg[index])+'-'+iputils_tf.DecimalToHex(msg[index+1])+'-'+iputils_tf.DecimalToHex(msg[index+2])+'-'+iputils_tf.DecimalToHex(msg[index+3])+'-'+iputils_tf.DecimalToHex(msg[index+4])+'-'+iputils_tf.DecimalToHex(msg[index+5]);
          //console.log('MAC:'+devinfo.mac);

          index+=6;
          devinfo.nm=msg[index]+'.'+msg[index+1]+'.'+msg[index+2]+'.'+msg[index+3];
          //console.log('Mask:'+devinfo.nm); 
          
          Compare_str="gw";
          str_len=Compare_str.length;
          index=Compare_data.indexOf(Compare_str);
          devinfo.gw=msg[index+str_len]+'.'+msg[index+str_len+1]+'.'+msg[index+str_len+2]+'.'+msg[index+str_len+3];
          //console.log('GatWay:'+devinfo.gw);

          devinfo.name="";
          index+=(str_len+4+1);
          for(i=0;i<18;i++) {        
            if((msg[index+i]==0x00) || (msg[index+i]==0xff)) {
               break; 
            } else {
              devinfo.name+=String.fromCharCode(msg[index+i]);
            }      
          }
          //console.log('Name:'+devinfo.name);   

          index+=18;    
          var tempt=String.fromCharCode(msg[index])+String.fromCharCode(msg[index+1])+String.fromCharCode(msg[index+2])+String.fromCharCode(msg[index+3])+String.fromCharCode(msg[index+4]);
          devinfo.port=parseInt(tempt);
          //console.log('httpPort :'+devinfo.port);

          index+=5;
          devinfo.ver=String.fromCharCode(msg[index])+String.fromCharCode(msg[index+1])+String.fromCharCode(msg[index+2])+String.fromCharCode(msg[index+3])+String.fromCharCode(msg[index+4]);
          //console.log('Ver:'+devinfo.ver);
      
          devinfo.dhcp="";
          index+=6;          
          for(i=0;i<3;i++) {        
              if((msg[index+i]==0x00) || (msg[index+i]==0xff)) {
                  break; 
              } else {
                  devinfo.dhcp+=String.fromCharCode(msg[index+i]);
              } 
          }
          //console.log('dhcp:'+devinfo.dhcp);          
          udpmsg_tf[devinfo.mac]=devinfo; 
          console.log('udpmsg_tf=',udpmsg_tf); 
        }});
  client_tf.on('close',()=>{ console.log('client_tf.socket已關閉');});
  client_tf.on('error',(err)=>{ console.log(err);client_tf.close();});
  client_tf.bind(42325,HOST,function () { client_tf.setBroadcast(true);});
      /********************************************** */
  function sendMsg_tf(msg,destip){
        var message = Buffer.from('PCEdit\x02');
        console.log('send TF message=',message);
        client_tf.send(message, 0, message.length, 4000, destip,
                  function(err, bytes) {  client_tf.close();});} 
  sendMsg_tf(scanmsg_tf[0],'255.255.255.255');
  //checkfile_tf();
  setTimeout(function(){
  server_tf.close();
  dsiplaygroup_tf(udpmsg_tf);},5000 );
  }
//  });
/****************************************************************************************** */
function locs(d,event){
        d.style.position = "absolute";
        d.style.left = (event.clientX) +'px';
        d.style.top = (event.clientY-20)+'px';
        d.style.display="block";
}

devinfo1={};
function dsiplaygroup_tf(arg)
{
  var groupinfo= '<div class="group">';
   function devicehtml(devinfo){
     devinfo1=devinfo;  
     console.log(devinfo1.mac,'-->' , (devinfo1.mac in devlistj_tf) );
    if(devinfo1.mac in devlistj_tf){ findD="fBorder";} else { findD="";}
     return  '<div class="device '+findD+'"  id="'+devinfo.mac+'" > <div class="MAC">'+devinfo.mac+
    '</div>'+ devinfo.name+'<br>'+ devinfo.ip+':'+devinfo.port+'<br> '+'DHCP:'+devinfo.dhcp+'<br>  ver '+devinfo.ver+'</div>';
   }
   console.log('groupmsg event=', arg);
   for (var mac in arg) { groupinfo=groupinfo+devicehtml(arg[mac]);}
   document.getElementById("groupscan_tf").innerHTML=groupinfo+'</div><div id="selscanid" class="selid"></div>';
   for (var mac in arg) {  
     document.getElementById(mac).addEventListener('click', function (event2) {
      selmac=event2.target.id;
      selid=  document.getElementById("selscanid");
      locs(selid,event2);
      selid.innerHTML="<center>"+selmac+"</center>"+
      //"<div id='updatefw1' class='butt1'> ⬇️firmware</div>"+
      //"<div id='config1' class='butt1'> 📝Configure</div>"+
      "<div id='saveip1' class='butt1'> 💾Save </div>"+
      "<div id='clsselid1' class='butt1'>✔️Close</div>";
        //document.getElementById('updatefw1').addEventListener('click', function (event1) {});
        //document.getElementById('config1'  ).addEventListener('click', function (event1) {});
        document.getElementById('saveip1'  ).addEventListener('click', function (event1) {
        var newadd={};
        newadd[selmac]=arg[selmac];        
        addlistbyobj_tf(newadd);
        selid.style.display="none";
    });
    document.getElementById('clsselid1').addEventListener('click', function (event1) {
    selid.style.display="none";

   });
   } )
   }
 }

const file_tf_json='devlisttf.json';
function checkfile_tf() {
  //console.log("TF checkfile");  
  fs.access(file_tf_json,fs.constants.F_OK | fs.constants.W_OK,(err) => {
    if (err) {
      console.error(`${file_tf_json} ${err.code === 'ENOENT' ? '不存在' : '唯读'}`);
      if(err.code === 'ENOENT') {
        newlistj={};        
        devlistj_tf={}; 
        devlistj_tf=Object.assign(devlistj_tf,newlistj);            
        savelist_tf(devlistj_tf);         
      }}
    })     
  fs.access(file_tf_json,fs.constants.F_OK | fs.constants.W_OK,(err) => {
    if(err) {} else {
      fs.readFile(file_tf_json, 'utf-8', (err, data) => {
        if(err){console.log("An error ocurred reading the file :" + err.message); return; }
        devlistj_tf=JSON.parse(data); 
        console.log("devlistj_tf.mac",Object.keys(devlistj_tf));
      })      
    }
  })
}

function addlistbyobj_tf(newlistj) {
  console.log("TF newlistj",newlistj);  
  devlistj_tf=Object.assign(devlistj_tf,newlistj);
  smac=Object.keys(newlistj)[0]; 
  savelist_tf(devlistj_tf);        
  dsiplaygroup_tf(udpmsg_tf); 
} 
  
function savelist_tf(devlistj_tf){
  try { fs.writeFileSync(file_tf_json, JSON.stringify(devlistj_tf), 'utf-8'); }
  catch(e) { alert('Failed to save the file !'); }}

//十進制轉十六進制
iputils_tf.DecimalToHex = function(DecimalNumber){
  var Hexspace=['0','1','2','3','4','5','6','7','8','9','a','b','c','d','e','f'];
  var HexNumber=Hexspace[Math.floor(DecimalNumber/16)]+Hexspace[Math.floor(DecimalNumber%16)];
  return HexNumber;
}    
/*********************************************************************/
