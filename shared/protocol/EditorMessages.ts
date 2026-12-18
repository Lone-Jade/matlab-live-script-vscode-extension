import type {LanguageRequest,LanguageResponse} from './Language';
import type { Edit } from '../model/Editing';
import type { RuntimeState } from './Runtime';
import type { ReaderView } from '../model/Document';

export type Request = LanguageRequest
    | { type:'saveResults';revision:number } | { type:'convert';revision:number }
    | { type: 'ready' | 'refresh' | 'saveCopy' }
    | { type: 'edit'; revision:number; edit:Edit; sequence:number; parent?:number }
    | { type: 'image' | 'copy'; id: number; revision: number };
export interface DocumentPatch {
    type:'patch';
    base:number;
    revision:number;
    origin:string;
    ack:number;
    edit:Extract<Edit,{op:'change'}>;
}
export function patchAction(p:DocumentPatch,confirmed:number,current:number,panel:string,pending?:number){
    if(p.base!==confirmed||p.revision!==confirmed+1)return 'reload';
    if(p.origin!==panel)return current===confirmed && pending===undefined?'apply':'reload';
    return pending!==undefined && p.ack===pending-(current-p.revision) && current>=p.revision?'ack':'reload';
}
export type Response = LanguageResponse | DocumentPatch
    | { type:'plot'; id:string; uri:string }
    | { type:'runtime'; state:RuntimeState }
    | { type: 'document'; view: ReaderView; revision: number; nextId:number; ack?:number; origin?:string }
    | { type: 'image'; id: number; uri: string; revision: number }
    | { type: 'copied'; id: number; revision: number }
    | { type: 'notice' | 'error'; text: string };

export function isRequest(value: unknown): value is Exclude<Request,LanguageRequest> {
    if (!value || typeof value !== 'object') return false;
    const { type, id, revision } = value as Record<string, unknown>;
    if(type==='saveResults'||type==='convert') return Number.isSafeInteger(revision);
    if (type === 'ready' || type === 'refresh' || type === 'saveCopy') return true;
    if (type === 'edit' && Number.isSafeInteger(revision)) {
        const { edit,sequence } = value as Record<string,unknown>;
        return Number.isSafeInteger(sequence) && !!edit && typeof edit === 'object' && 'id' in edit &&
            Number.isSafeInteger(edit.id) && 'op' in edit && typeof edit.op === 'string';
    }
    return (type === 'copy' || type === 'image') && typeof id === 'number' &&
        Number.isSafeInteger(id) && id >= 0 && Number.isSafeInteger(revision);
}
