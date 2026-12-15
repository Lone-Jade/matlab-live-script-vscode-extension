export type Phase = 'Not Started'|'Starting'|'Ready'|'Running'|'Stopping'|'Disconnected'|'Error';
export type Scope = 'cell'|'section'|'all';
export interface Variable {
    name:string; kind:string; size:string; bytes:number; value:string;
}
export interface CellResult {
    status:'success'|'failed'|'cancelled'|'running';
    stdout:string; stderr:string; error?:string; elapsed:number; stale?:boolean;
}
export interface RuntimeState {
    phase:Phase;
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
    | {type:'stop'|'showRuntime'};

export function runtimeRequest(input:unknown):input is RuntimeRequest {
    if (!input || typeof input!=='object') return false;
    const {type,id,revision,scope} = input as Record<string,unknown>;
    return type==='stop'||type==='showRuntime'||(type==='run' && Number.isSafeInteger(id) &&
        Number.isSafeInteger(revision) && (scope==='all'||scope==='section'||scope==='cell'));
}
