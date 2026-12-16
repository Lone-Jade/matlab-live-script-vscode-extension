export interface Page {
    kind:string; row:number; col:number; rows:number; cols:number;
    headers:string[]; types:string[]; labels:string[]; values:string[][];
    truncated:boolean; summary?:false;
}
export type Preview = Page | {kind:string;size:string;summary:true};
export const position = (value:unknown):value is number=>Number.isSafeInteger(value) && Number(value)>0;

export function tsv(page:Page, selection:unknown) {
    const values = page.values;
    if (!Array.isArray(selection) || selection.length!==4 || !selection.every(Number.isSafeInteger)) return;
    const [top,left,bottom,right] = selection;
    if (top<0 || left<0 || bottom<top || right<left || bottom>=values.length || right>=values[0].length) return;
    const escape = (value:string)=>/[\n\r\t"]/.test(value)?'"'+value.replace(/"/g,'""')+'"':value;
    return values.slice(top,bottom+1).map(row=>row.slice(left,right+1).map(escape).join('\t')).join('\r\n');
}
