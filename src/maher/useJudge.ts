import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import type {Action,Match} from './engine';

export type Command=Action|'resume'|'undo'|'reset'|'sound'|{names:[string,string]};
export type Snapshot={match:Match|null;saved:Pick<Match,'names'|'scores'|'stage'>|null;canUndo:boolean;sound:boolean};
function valid(c:Command){
  if(typeof c==='object'&&c){
    const fields=Object.keys(c).length;
    if('names' in c)return fields===1&&Array.isArray(c.names)&&c.names.length===2&&c.names.every(n=>typeof n==='string'&&n.length<=20);
    if('verse' in c)return fields===1&&typeof c.verse==='string'&&/^\d+:\d+$/.test(c.verse);
    return fields===2&&[0,1].includes(c.player)&&[-1,1].includes(c.delta);
  }
  return [0,1,'resume','undo','reset','sound','start','next','reveal','yes','no','pass','right','left'].includes(c);
}
function randomKey(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
}
function screenKey(){
  try{
    const key=sessionStorage.getItem('maher.room')||randomKey();
    sessionStorage.setItem('maher.room',key);return key;
  }catch{return randomKey()}
}

export function useJudge(remote:string|null,snapshot:Snapshot,apply:(command:Command)=>void){
  const [key,setKey]=useState(()=>remote??screenKey());
  const [qr,setQr]=useState('');
  const [connected,setConnected]=useState(false);
  const [status,setStatus]=useState('جارٍ الاتصال');
  const [state,setState]=useState<Snapshot|null>(null);
  const revision=useRef(0);
  const socket=useRef<WebSocket|null>(null);
  const handler=useRef(apply);
  handler.current=apply;
  useEffect(()=>{
    let stopped=false,retry:number;
    function connect(){
      const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?mode=maher');
      socket.current=ws;
      ws.onopen=()=>ws.send((remote?'judge:':'screen:')+key);
      ws.onmessage=e=>{
        if(stopped)return;
        const msg=JSON.parse(e.data);
        if(msg.type==='link'){
          setConnected(msg.connected);
          setStatus(msg.connected?'الحكم متصل':'بانتظار الاتصال');
          if(!remote&&!msg.connected){
            const url=new URL('/?maher=1',msg.origin||location.origin);
            url.hash='judge='+key;
            QRCode.toDataURL(url.href,{width:300,margin:3,color:{dark:'#071729'}})
              .then(img=>{if(!stopped)setQr(img)});
          }
        }else if(remote&&msg.type==='state'){
          revision.current=msg.revision;
          setState(msg.snapshot);
        }else if(!remote&&msg.type==='command'&&msg.revision===revision.current&&valid(msg.command)){
          handler.current(msg.command);
        }
      };
      ws.onclose=e=>{
        if(stopped)return;
        setConnected(false);setQr('');setState(null);
        if(e.code===4009&&!remote){rotate();return}
        setStatus(e.code===4009?'يوجد حكم متصل. انتظر أو أعد الربط من الشاشة.':'انقطع الاتصال، جارٍ إعادة الربط');
        retry=window.setTimeout(connect,2200);
      };
    }
    connect();
    return ()=>{stopped=true;clearTimeout(retry);socket.current?.close()};
  },[key,remote]);
  useEffect(()=>{
    if(!remote&&connected&&socket.current?.readyState===WebSocket.OPEN){
      socket.current.send(JSON.stringify({type:'state',revision:++revision.current,snapshot}));
    }
  },[connected,remote,snapshot.match,snapshot.saved,snapshot.sound,snapshot.canUndo]);
  function rotate(){
    const id=randomKey();
    try{sessionStorage.setItem('maher.room',id)}catch{}
    setConnected(false);setQr('');setKey(id);
  }
  function send(command:Command){
    if(connected&&socket.current?.readyState===WebSocket.OPEN)
      socket.current.send(JSON.stringify({type:'command',command,revision:revision.current}));
  }
  return {connected,status,qr,state,send,rotate};
}
