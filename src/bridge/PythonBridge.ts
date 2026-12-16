import { bridgeError } from './Errors';
import { tr } from '../l10n';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync } from 'node:fs';
import { lstat, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { limits, readPng } from '../mlx/validation/PackageValidator';
import { validImage } from '../../shared/protocol/Runtime';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Environment } from './Environment';

const flags = ['-I','-B','-u','-X','utf8'];
export async function diagnose(folder:string, env:Environment) {
    const {stdout} = await promisify(execFile)(env.pythonPath,
        [...flags,join(folder,'environment.py'),env.matlabRoot],{cwd:folder,windowsHide:true,timeout:10000});
    const response = JSON.parse(stdout);
    if (response.error) throw Error(bridgeError(response.error));
    return response as {release:string;engine:string;python:string;version:string;root:string};
}

export interface Transport {
    call<T>(method:string, params?:object):Promise<T>;
    takeImage?(id:string):Promise<Buffer>;
    shutdown():Promise<void>;
}

export class PythonBridge implements Transport {
    private process:ChildProcessWithoutNullStreams;
    private sequence = 0;
    private pending = new Map<number,{resolve:(result:any)=>void;reject:(e:Error)=>void}>();
    private closed:Promise<void>;
    private closing = false;
    private error?:Error;
    private log = '';

    private readonly cache = mkdtempSync(join(tmpdir(),'mlx-'));

    constructor(folder:string, env:Environment, onExit:(error:Error)=>void, dpi=150) {
        const child = this.process = spawn(env.pythonPath,[...flags,join(folder,'main.py'),this.cache,String(dpi)],
            {cwd:folder,windowsHide:true,stdio:'pipe'});
        this.closed = new Promise(resolve=>child.once('close',()=>{
            void rm(this.cache,{recursive:true,force:true,maxRetries:3}).then(()=>resolve(),()=>resolve());
        }));
        const fail = (e:Error)=>{
            if (this.error) return;
            this.error = e;
            for (const p of this.pending.values()) p.reject(e);
            this.pending.clear();
            if (!this.closing) onExit(e);
        };
        child.on('error',fail);
        child.stdin.on('error',fail);
        child.stderr.setEncoding('utf8').on('data',s=>{this.log=(this.log+s).slice(-1500);});
        child.on('close',()=>fail(Error(this.log || tr('The Python bridge exited.'))));
        createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
            try {
                const message = JSON.parse(line);
                const task = this.pending.get(message.id);
                if (!task || message.jsonrpc!=='2.0') return;
                this.pending.delete(message.id);
                if (message.error) task.reject(Error(bridgeError(message.error)));
                else task.resolve(message.result);
            } catch {
                fail(Error(tr('Could not parse the Python bridge response.')));
                void this.shutdown();
            }
        });
    }

    call<T>(method:string,params:object={}):Promise<T> {
        if (this.error || this.closing) return Promise.reject(this.error ?? Error(tr('The session is closing.')));
        const id = ++this.sequence;
        return new Promise<T>((resolve,reject)=>{
            this.pending.set(id,{resolve,reject});
            this.process.stdin.write(JSON.stringify({jsonrpc:'2.0',method,id,params})+'\n');
        });
    }

    async takeImage(id:string) {
        if (!validImage(id)) throw Error(tr('Invalid image ID.'));
        const file = join(this.cache,id);
        try {
            const info = await lstat(file);
            if (info.isFile() && info.size<=limits.image) {
                const png = await readFile(file);
                if (readPng('data:image/png;base64,'+png.toString('base64'))) return png;
            }
            throw Error(tr('Invalid PNG.'));
        } finally { await rm(file,{force:true}); }
    }

    async shutdown() {
        if (!this.closing) {
            this.closing = true;
            if (this.process.stdin.writable)
                this.process.stdin.end('{"jsonrpc":"2.0","method":"shutdown"}\n');
        }
        await this.closed;
    }
}
