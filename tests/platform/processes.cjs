const {execFileSync}=require('node:child_process');
exports.processes=()=>{
    if(process.platform==='win32')return execFileSync('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true}).toString()
        .split('\n').filter(line=>/^"(matlab|python)\.exe"/i.test(line)).map(line=>line.split(',')[1]);
    return execFileSync('ps',['-axo','pid=,comm='],{encoding:'utf8'}).split('\n')
        .map(line=>/^\s*(\d+)\s+(?:.*\/)?(?:matlab|python[\d.]*)$/i.exec(line)?.[1]).filter(Boolean);
};
