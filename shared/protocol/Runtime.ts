import type { ControlPolicy } from '../model/ControlPolicy';
export type ExecutionOrigin='manual'|'button'|'control';
export type Phase = 'Not Started'|'Queued'|'Starting'|'Ready'|'Running'|'Stopping'|'Disconnected'|'Error';
export type Scope = 'cell'|'section'|'all';
export interface Variable {
    name:string; kind:string; size:string; bytes:number; value:string;
}
export interface Snapshot { id:string; key:string; label:string }
export const validImage = (id:unknown):id is string=>
    typeof id==='string' && /^[a-f0-9]{32}-\d+\.png$/.test(id);
export interface CellResult {
    release?:string;
    figures?:Snapshot[];
    unchangedFigures?:string[];
    issues?:('export'|'ui'|'limit')[];
    openFigures?:string[];
    status:'success'|'failed'|'cancelled'|'running';
    truncated?:boolean;
    stdout:string; stderr:string; error?:string; elapsed:number; stale?:boolean;
}
export interface RuntimeState {
    phase:Phase;
    autoRun?:boolean;
    pendingControl?:boolean;
    origin?:ExecutionOrigin;
    policies?:Record<string,ControlPolicy>;
    openFigures?:string[];
    release?:string;
    directory?:string;
    variables:Variable[];
    total:number;
    message?:string;
    current?:number;
    since?:number;
    results:Record<number,CellResult>;
}
export const busy = (phase:Phase)=>phase==='Queued'||phase==='Starting'||phase==='Running'||phase==='Stopping';
export const writableResults=(file?:string,session?:string)=>(file==='R2025a'||file==='R2024b') && session===file;
export type RuntimeRequest =
    | {type:'autoRun';enabled:boolean;revision:number}
    | {type:'button';id:number;index:number;revision:number}
    | {type:'policy';id:number;index:number;revision:number;policy:ControlPolicy}
    | {type:'run';scope:Scope;id:number;revision:number}
    | {type:'plot';action:'load'|'save'|'show';id:string}
    | {type:'stop'|'showRuntime'};

export function runtimeRequest(input:unknown):input is RuntimeRequest {
    if (!input || typeof input!=='object') return false;
    const {type,id,revision,scope,action} = input as Record<string,unknown>;
    if (type==='autoRun') return Number.isSafeInteger(revision) && typeof (input as {enabled:unknown}).enabled==='boolean';
    if (type==='button'||type==='policy') return Number.isSafeInteger(id) && Number.isSafeInteger(revision)
        && Number.isSafeInteger((input as {index:unknown}).index);
    if (type==='plot') return validImage(id) && (action==='load'||action==='save'||action==='show');
    return type==='stop'||type==='showRuntime'||(type==='run' && Number.isSafeInteger(id) &&
        Number.isSafeInteger(revision) && (scope==='all'||scope==='section'||scope==='cell'));
}
