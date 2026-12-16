export type Phase = 'Not Started'|'Starting'|'Ready'|'Running'|'Stopping'|'Disconnected'|'Error';
export type Scope = 'cell'|'section'|'all';
export interface Variable {
    name:string; kind:string; size:string; bytes:number; value:string;
}
export interface Snapshot { id:string; key:string; label:string }
export const validImage = (id:unknown):id is string=>
    typeof id==='string' && /^[a-f0-9]{32}-\d+\.png$/.test(id);
export interface CellResult {
    figures?:Snapshot[];
    issues?:('export'|'ui'|'limit')[];
    openFigures?:string[];
    status:'success'|'failed'|'cancelled'|'running';
    truncated?:boolean;
    stdout:string; stderr:string; error?:string; elapsed:number; stale?:boolean;
}
export interface RuntimeState {
    phase:Phase;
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
export const busy = (phase:Phase)=>phase==='Starting'||phase==='Running'||phase==='Stopping';
export type RuntimeRequest =
    | {type:'run';scope:Scope;id:number;revision:number}
    | {type:'plot';action:'load'|'save'|'show';id:string}
    | {type:'stop'|'showRuntime'};

export function runtimeRequest(input:unknown):input is RuntimeRequest {
    if (!input || typeof input!=='object') return false;
    const {type,id,revision,scope,action} = input as Record<string,unknown>;
    if (type==='plot') return validImage(id) && (action==='load'||action==='save'||action==='show');
    return type==='stop'||type==='showRuntime'||(type==='run' && Number.isSafeInteger(id) &&
        Number.isSafeInteger(revision) && (scope==='all'||scope==='section'||scope==='cell'));
}
