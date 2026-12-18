import {readdir,readFile,realpath,stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {delimiter,dirname,join,isAbsolute,posix,win32,resolve} from 'node:path';
import type {Environment} from './Environment';

export type Installation=Environment & {release:string;engine:string;id:string};
export type Settings=Partial<Environment> & {interpreters?:string[];roots?:string[];defaultRelease?:string};
export const supported=(release:string)=>release==='R2024b'||release==='R2025a';
export function standardLocations(platform:NodeJS.Platform,programFiles?:string) {
    if(platform==='win32')return [win32.join(programFiles||'C:\\Program Files','MATLAB')];
    return platform==='darwin'?['/Applications']:['/usr/local/MATLAB','/opt/MATLAB'];
}
export function environmentPython(platform:NodeJS.Platform,dir:string) {
    return platform==='win32'?[win32.join(dir,'python.exe'),win32.join(dir,'Scripts','python.exe')]:
        [posix.join(dir,'bin/python'),posix.join(dir,'bin/python3')];
}
const windows=process.platform==='win32';
const key=(path:string)=>windows?path.toLowerCase():path;
const absolute=(v:unknown):v is string=>typeof v==='string'&&isAbsolute(v);
async function list(dir:string) {try{return await readdir(dir);}catch{return [];}}
async function file(path:string) {try{return (await stat(path)).isFile();}catch{return false;}}
async function read(path:string) {try{return await readFile(path,'utf8');}catch{return '';}}
async function canonical(path:string) {try{return await realpath(path);}catch{return resolve(path);}}

// Locate Engine metadata without importing packages or executing discovered interpreters.
async function binding(python:string) {
    if(!await file(python))return;
    const dir=dirname(python);
    const prefix=windows&&!/[/\\]Scripts$/i.test(dir)?dir:dirname(dir);
    const lib=join(prefix,'lib');
    const sites=windows?[join(lib,'site-packages')]:(await list(lib)).filter(n=>/^python3\.\d+$/.test(n))
        .map(n=>join(lib,n,'site-packages'));
    for(const site of sites){
        const lines=(await read(join(site,'matlab/engine/_arch.txt'))).split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
        if(!absolute(lines[1]))continue;
        const root=await canonical(resolve(lines[1],'../..'));
        return {root,python};
    }
}

export async function discover(settings:Settings,system=true) {
    const roots=new Set([settings.matlabRoot,...settings.roots??[]].filter(absolute));
    const interpreters=new Set([settings.pythonPath,...settings.interpreters??[]].filter(absolute));
    const matlab=windows?'matlab.exe':'matlab';
    if(system){
        for(const parent of standardLocations(process.platform,process.env.ProgramFiles)){
            for(const name of await list(parent))if(/^(?:MATLAB_)?R\d{4}[ab](?:\.app)?$/i.test(name))roots.add(join(parent,name));
        }
        const home=homedir();
        const dirs=new Set((await read(join(home,'.conda/environments.txt'))).split(/\r?\n/).map(s=>s.trim()).filter(absolute));
        for(const base of ['miniconda3','anaconda3','miniforge3','.conda'])dirs.add(join(home,base,'envs','matlab-mlx'));
        for(const dir of (process.env.PATH??'').split(delimiter).map(s=>s.replace(/^"(.*)"$/,'$1')).filter(absolute)){
            const binary=join(dir,matlab);
            if(await file(binary))roots.add(dirname(dirname(await canonical(binary))));
            if(await file(join(dir,windows?'conda.exe':'conda')))dirs.add(resolve(dir,'../envs/matlab-mlx'));
            if(!/[/\\]WindowsApps$/i.test(dir))interpreters.add(join(dir,windows?'python.exe':'python3'));
        }
        for(const dir of dirs)for(const python of environmentPython(process.platform,dir))interpreters.add(python);
    }
    const pairs=new Map<string,string>();
    for(const match of await Promise.all([...interpreters].map(binding)))if(match){
        roots.add(match.root);
        if(!pairs.has(key(match.root)))pairs.set(key(match.root),match.python);
    }
    const items=new Map<string,Installation>();
    for(const dir of roots){
        const root=await canonical(dir);
        if(!await file(join(root,'bin',matlab)))continue;
        const xml=await read(join(root,'VersionInfo.xml'));
        const release=/<release>\s*(R\d{4}[ab])\s*<\/release>/.exec(xml)?.[1];
        const engine=/<version>\s*(\d+\.\d+)\./.exec(xml)?.[1];
        if(!release||!engine)continue;
        const id=release+'|'+key(root);
        items.set(id,{release,engine,id,matlabRoot:root,pythonPath:pairs.get(key(root))??''});
    }
    return [...items.values()].sort((a,b)=>b.release.localeCompare(a.release));
}

export function choose(items:Installation[],preferred?:string) {
    const available=items.filter(i=>i.pythonPath);
    if(preferred){
        const matches=available.filter(i=>i.id===preferred||i.release===preferred);
        return matches.length===1?matches[0]:undefined;
    }
    return available.length===1?available[0]:undefined;
}
