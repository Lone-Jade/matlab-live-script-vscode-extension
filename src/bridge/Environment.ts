import {tr} from '../l10n';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {posix,win32} from 'node:path';

export interface Environment {pythonPath:string;matlabRoot:string}
interface Host {
    platform:NodeJS.Platform;
    home:string;
    path:string;
    programFiles?:string;
    conda:string[];
    file:(path:string)=>boolean;
    real:(path:string)=>string;
}

function host():Host {
    let conda:string[]=[];
    try {
        conda=readFileSync(homedir()+'/.conda/environments.txt','utf8').split(/\r?\n/);
    } catch { /* optional */ }
    return {platform:process.platform,home:homedir(),path:process.env.PATH??'',
        programFiles:process.env.ProgramFiles,conda,real:realpathSync,
        file(path){try{return statSync(path).isFile();}catch{return false;}}};
}

// Discovery only. Preserve venv interpreter links and never probe a workspace-relative PATH.
export function detect(settings:Partial<Environment>={},h:Host=host()):Environment {
    const win=h.platform==='win32',p=win?win32:posix;
    const matlab=win?'matlab.exe':'matlab';
    const folders=h.path.split(p.delimiter).map(s=>s.replace(/^"(.*)"$/,'$1')).filter(s=>p.isAbsolute(s));
    const find=(name:string)=>folders.map(dir=>p.join(dir,name)).find(h.file);
    const conda=find(win?'conda.exe':'conda');
    const envs=[...h.conda.map(dir=>dir.trim()),...['miniconda3','anaconda3','miniforge3','.conda'].map(
        name=>p.join(h.home,name,'envs','matlab-mlx'))];
    if(conda)envs.push(p.resolve(p.dirname(conda),'..','envs','matlab-mlx'));
    const pythonPath=settings.pythonPath?.trim()||envs.filter(dir=>p.isAbsolute(dir)&&
        (win?p.basename(dir).toLowerCase():p.basename(dir))==='matlab-mlx')
        .map(dir=>p.join(dir,win?'python.exe':'bin/python')).find(h.file)||find(win?'python.exe':'python3');
    if(!pythonPath||!p.isAbsolute(pythonPath)||!h.file(pythonPath))
        throw Error(tr('Python was not found. Set matlabLiveScript.pythonPath to the absolute interpreter path.'));
    const bin=find(matlab);
    const roots=win?[p.join(h.programFiles||'C:\\Program Files','MATLAB','R2025a')]:
        h.platform==='darwin'?['/Applications/MATLAB_R2025a.app']:['/usr/local/MATLAB/R2025a','/opt/MATLAB/R2025a'];
    if(bin)roots.unshift(p.dirname(p.dirname(h.real(bin))));
    const valid=(root:string)=>p.isAbsolute(root)&&h.file(p.join(root,'bin',matlab));
    const matlabRoot=settings.matlabRoot?.trim()||roots.find(valid)||'';
    if(matlabRoot&&!valid(matlabRoot))throw Error(tr('Set matlabLiveScript.matlabRoot to the MATLAB installation folder.'));
    return {pythonPath,matlabRoot};
}

// Whitelist version tokens. Neither exception strings nor interpreter paths belong in reports.
export function diagnosticReport(info?:{release:string;engine:string;version:string}){
    const version=(v?:string)=>v&&/^\d+(?:\.\d+){1,3}$/.test(v)?v:'?';
    const release=info&&/^R\d{4}[ab]$/.test(info.release)?info.release:'?';
    return [process.platform+' '+process.arch,'MATLAB '+release,'Engine '+version(info?.engine),
        'Python '+version(info?.version)].join(' · ');
}
