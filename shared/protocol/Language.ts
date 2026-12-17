export type LanguageRequest =
    | {type:'check';revision:number}
    | {type:'complete'|'definition';revision:number;id:number;line:number;column:number;request:number};
export type Suggestion={label:string;type:'keyword'|'variable'|'function'|'snippet';detail?:string;template?:string};
export type Target={id:number;offset:number;length:number};
export type Issue=Target & {ordinal:number;line:number;column:number;severity:'error'|'warning'|'info';message:string;code:string;source:'MATLAB'|'MLX'};
export type LanguageResponse =
    | {type:'suggest';revision:number;request:number;from:number;options:Suggestion[]}
    | {type:'jump';revision:number;target:Target}
    | {type:'issues';revision:number;items:Issue[];status:string};

export function languageRequest(m:unknown):m is LanguageRequest {
    if(!m || typeof m!=='object') return false;
    const v=m as Record<string,unknown>;
    return Number.isSafeInteger(v.revision) && (v.type==='check' ||
        ((v.type==='complete'||v.type==='definition') &&
        [v.id,v.line,v.column,v.request].every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)));
}
