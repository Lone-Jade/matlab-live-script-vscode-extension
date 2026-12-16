import { tr } from '../l10n';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';

export interface Environment {
    pythonPath:string;
    matlabRoot:string;
}

function executable(name:string) {
    for (const folder of (process.env.PATH ?? '').split(delimiter)) {
        if (!isAbsolute(folder)) continue;
        const file = join(folder,name);
        if (existsSync(file)) return file;
    }
}

// Discovery only. Opening a document must not even start a Python probe.
export function detect(settings:Partial<Environment> = {}):Environment {
    const win = process.platform==='win32';
    const python = win ? 'python.exe' : 'bin/python';
    const matlab = win ? 'matlab.exe' : 'matlab';
    let envs:string[] = [];
    try {
        envs = readFileSync(join(homedir(),'.conda','environments.txt'),'utf8').split(/\r?\n/);
    } catch { /* Conda is optional when a Python path is configured. */ }
    const conda = executable(win?'conda.exe':'conda');
    if (conda) envs.push(resolve(dirname(conda),'..','envs','matlab-mlx'));
    const pythonPath = settings.pythonPath?.trim() || envs.filter(p=>isAbsolute(p) && basename(p)==='matlab-mlx')
        .map(p=>join(p,python)).find(p=>existsSync(p)) || executable(win?'python.exe':'python3');
    if (!pythonPath || !isAbsolute(pythonPath) || !existsSync(pythonPath))
        throw Error(tr('Python was not found. Set matlabLiveScript.pythonPath to the absolute interpreter path.'));
    const bin = executable(matlab);
    const matlabRoot = settings.matlabRoot?.trim() || (bin ? dirname(dirname(bin)) : '');
    if (matlabRoot && (!isAbsolute(matlabRoot) || !existsSync(join(matlabRoot,'bin',matlab))))
        throw Error(tr('Set matlabLiveScript.matlabRoot to the MATLAB installation folder.'));
    return {pythonPath,matlabRoot};
}
