import {WebSocket} from 'ws';

// The display owns the match. The relay retains only live connections.
type Channel={screen?:WebSocket;judge?:WebSocket};
const channels=new Map<string,Channel>();
export function maherRelay(ws:WebSocket, origin:string){
  const timeout=setTimeout(()=>ws.terminate(),8000);
  ws.once('close',()=>clearTimeout(timeout));
  ws.on('error',()=>ws.terminate());
  ws.once('message',raw=>{
    clearTimeout(timeout);
    const match=/^(screen|judge):([a-f0-9]{32})$/.exec(raw.toString());
    if(!match)return ws.close(4003);
    const role=match[1] as keyof Channel, id=match[2];
    const other=role==='judge'?'screen':'judge';
    const channel=channels.get(id)??{};
    if(role==='judge'&&!channel.screen)return ws.close(4004);
    if(channel[role])return ws.close(4009);
    channels.set(id,channel);
    channel[role]=ws;
    function update(){
      const msg=JSON.stringify({type:'link',connected:!!(channel.screen&&channel.judge),origin});
      for(const peer of [channel.screen,channel.judge])if(peer?.readyState===WebSocket.OPEN)peer.send(msg);
    }
    update();
    let alive=true;
    const timer=setInterval(()=>{
      if(!alive)return ws.terminate();
      alive=false;ws.ping();
    },15000);
    ws.on('pong',()=>{alive=true});
    ws.on('close',()=>{
      clearInterval(timer);
      delete channel[role];
      if(!channel[other])channels.delete(id);
      else update();
    });
    ws.on('message',data=>{
      const peer=channel[other];
      if(peer?.readyState!==WebSocket.OPEN)return;
      const value=data.toString();
      if(value.length>(role==='judge'?512:64000))return;
      try{
        const packet=JSON.parse(value);
        if(packet?.type===(role==='judge'?'command':'state'))peer.send(value);
      }catch{ws.close(4003)}
    });
  });
}
