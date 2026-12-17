import type { Block } from '../../shared/model/Document';

export type Point={id:number;line:number;column:number;offset:number;ordinal:number};
export type Row={text:string;segment:number;point?:Point};

// UTF-16 throughout, zero based. Synthetic section lines are never navigation targets.
export class VirtualDocument {
    readonly rows:Row[]=[];
    readonly starts=new Map<number,number>();
    readonly source:string;
    readonly incomplete:boolean;
    constructor(readonly blocks:Block[]) {
        let ordinal=0,segment=0;
        for (const b of blocks) {
            if (b.kind==='code') ordinal++;
            if (b.kind==='unknown'||(b.kind==='code' && b.locked)) {
                this.rows.push({text:'% unsupported object',segment:++segment});
            } else if (b.kind==='break') this.rows.push({text:'%%',segment});
            else if (b.kind==='code') {
                this.starts.set(b.id,this.rows.length);
                let offset=0,line=0;
                for (const text of b.content.split(/\r\n?|\n/)) {
                    this.rows.push({text,segment,point:{id:b.id,ordinal,line:line++,column:0,offset}});
                    offset+=text.length+1;
                }
            }
        }
        this.incomplete=segment>0;
        this.source=this.rows.map(r=>r.text).join('\n');
    }
    point(row:number,column:number):Point|undefined {
        const r=this.rows[row];
        if (!r?.point||!Number.isInteger(column)||column<0||column>r.text.length) return;
        return {...r.point,column,offset:r.point.offset+column};
    }
    row(id:number,line:number) {
        const row=(this.starts.get(id)??NaN)+line;
        return this.rows[row]?.point?.id===id ? row:undefined;
    }
}

export type Mark={row:number;column:number;length:number;code:string};
export interface Lexed { text:string; blocked:[number,number][]; continued:boolean; comment:boolean; string?:number }

// Mask literals without shifting columns, including surrogate pairs.
export function lex(line:string,comment=false):Lexed {
    const blocked:[number,number][]=[];
    const chars=line.split('');
    const mask=(start:number,end:number)=>{
        chars.fill(' ',start,end);
        blocked.push([start,end]);
    };
    let continued=false,string:number|undefined;
    if (comment || /^\s*%\{\s*$/.test(line)) {
        mask(0,line.length+1);
        comment=!/^\s*%\}\s*$/.test(line);
    } else for(let i=0;i<line.length;i++){
        const ch=line[i];
        if (ch==='%' || line.startsWith('...',i)) {
            continued=ch==='.';
            mask(i,line.length+1);
            break;
        }
        if(ch!=="'"&&ch!=='"') continue;
        if(ch==="'" && i>0 && /[\w)\]}.'"]/.test(line[i-1])) {
            chars[i]=' ';
            continue;
        }
        const start=i;
        while(++i<line.length) {
            if (line[i]!==ch) continue;
            if (line[i+1]===ch) {i++;continue;}
            break;
        }
        mask(start,i+1);
        chars[start]='0'; // a literal is a valid right hand side
        if (i===line.length) string=start;
    }
    return {text:chars.join(''),blocked,continued,comment,string};
}
