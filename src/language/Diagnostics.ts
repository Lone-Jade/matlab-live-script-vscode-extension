import type {Issue} from '../../shared/protocol/Language';
import type {VirtualDocument} from './VirtualDocument';

export interface AnalyzerItem {
    code:string;severity:Issue['severity'];message:string;
    line:number;column:number;lastLine:number;lastColumn:number;
}

// MATLAB uses one-based inclusive columns. Clip multi-line messages to the
// originating line so a diagnostic can never extend into a different cell.
export function merge(doc:VirtualDocument,basic:Issue[],analyzed:AnalyzerItem[]) {
    const records:Issue[]=[];
    const errorLines=new Set<number>();
    for(const d of analyzed){
        const row=d.line-1,col=d.column-1;
        const p=doc.point(row,col);
        if(!p||!['warning','info','error'].includes(d.severity)||!Number.isInteger(d.lastColumn)) continue;
        const end=doc.rows[row].text.length;
        const length=Math.max(0,Math.min(end,d.line===d.lastLine?d.lastColumn:end)-col);
        if(d.severity==='error') errorLines.add(row);
        records.push({...p,source:'MATLAB',severity:d.severity,message:d.message,code:d.code,length});
    }
    return records.concat(basic.filter(i=>i.code==='control'||!errorLines.has(doc.row(i.id,i.line)!)));
}
