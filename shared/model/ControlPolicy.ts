import type { Control } from './Document';
import type { Scope } from '../protocol/Runtime';

export type ControlScope = Scope|'none';
export type ControlTrigger = 'commit'|'debounced'|'click';
export interface ControlPolicy { scope:ControlScope; trigger:ControlTrigger }
export const validScope = (value:unknown):value is ControlScope=>
    value==='none' || value==='cell' || value==='section' || value==='all';
export const keyOf = (id:number,index:number)=>id+':'+index;

export function nativePolicy(c:Control):ControlPolicy {
    return {
        scope:c.data.executionModel==='Section'?'section':'none',
        trigger:c.type==='button'?'click':
            c.type==='slider' && c.data.executionOn==='ValueChanging'?'debounced':'commit'
    };
}

export function persistentScope(scope:ControlScope) {
    return scope==='section'||scope==='none';
}

export function validPolicy(c:Control,policy:ControlPolicy) {
    return !!policy && validScope(policy.scope) && (c.type==='button'?policy.trigger==='click':
        policy.trigger==='commit' || c.type==='slider' && policy.trigger==='debounced');
}
