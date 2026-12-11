import { spawn } from 'node:child_process';

// Used only by the explicit --open CLI flag, after listen succeeds.
// No URL, executable or shell command comes from an HTTP/WebSocket request.
export function openLocalBrowser(port){
  if(!Number.isInteger(port)||port<1||port>65535)throw new TypeError('Invalid listening port');
  const url=`http://localhost:${port}/`;
  const [command,args]=process.platform==='win32'
    ?['cmd.exe',['/d','/c','start','',url]]
    :process.platform==='darwin'?['open',[url]]:['xdg-open',[url]];
  let warned=false;
  const fallback=()=>{
    if(warned)return;warned=true;
    console.warn(`Не удалось открыть браузер автоматически. Откройте ${url}`);
  };
  try{
    const child=spawn(command,args,{stdio:'ignore',windowsHide:true,detached:true});
    child.once('error',fallback);
    child.once('exit',code=>{if(code!==0)fallback();});
    child.unref();
  }catch{fallback();}
}
