const {execFileSync}=require('node:child_process');
function processTable(){
    return process.platform==='win32'
            ?execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
                "$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId,$_.ParentProcessId,$_.Name }"],
                {windowsHide:true,encoding:'utf8',timeout:10000})
            :execFileSync('ps',['-axo','pid=,ppid=,comm='],{encoding:'utf8'});
}
// Keep tracking an observed child after its parent exits, including orphaned Engines.
exports.runtimeProcesses=(root,read=processTable)=>{
    const owned=new Set([root]);
    return ()=>{
        const processes=read().split(/\r?\n/).flatMap(line=>{
            const match=/^\s*(\d+)\s+(\d+)\s+(?:.*\/)?([^/]+)$/.exec(line);
            return match?[match.slice(1)]:[];
        });
        if(!processes.length)throw Error('Process list unavailable');
        const parents=new Map(processes.map(([pid,ppid])=>[Number(pid),Number(ppid)]));
        const belongsToApp=(pid)=>{
            const visited=new Set();
            while (!owned.has(pid)) {
                if (!parents.has(pid)||visited.has(pid)) return false;
                visited.add(pid);
                pid=parents.get(pid);
            }
            return true;
        };
        const ids=[];
        for (const [pid,,name] of processes) {
            if (/^(matlab|python[\d.]*)(\.exe)?$/i.test(name) && belongsToApp(Number(pid))) {
                owned.add(Number(pid));
                ids.push(Number(pid));
            }
        }
        return ids;
    };
};

exports.processes=()=>{
    if(process.platform==='win32')return execFileSync('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true}).toString()
        .split('\n').filter(line=>/^"(matlab|python)\.exe"/i.test(line)).map(line=>line.split(',')[1]);
    return execFileSync('ps',['-axo','pid=,comm='],{encoding:'utf8'}).split('\n')
        .map(line=>/^\s*(\d+)\s+(?:.*\/)?(?:matlab|python[\d.]*)$/i.exec(line)?.[1]).filter(Boolean);
};
