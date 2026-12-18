import type {Picture} from './Document';
export function validPicture(p:Picture){
    if(!p||![p.width,p.height].every(x=>Number.isInteger(x)&&x>0&&x<=8192)||
        typeof p.uri!=='string'||p.uri.length>8388640||!/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(p.uri))return false;
    let bin:string;
    try{bin=atob(p.uri.split(',')[1]);}catch{return false;}
    const u16=(i:number)=>bin.charCodeAt(i)*256+bin.charCodeAt(i+1);
    const u32=(i:number)=>u16(i)*65536+u16(i+2);
    const safe=(w:number,h:number)=>w>0&&h>0&&w*h<=16000000;
    if(p.uri.startsWith('data:image/png;'))return bin.startsWith('\x89PNG\r\n\x1a\n')&&bin.slice(12,16)==='IHDR'&&
        bin.slice(-8,-4)==='IEND'&&safe(u32(16),u32(20));
    if(u16(0)!==0xffd8||u16(bin.length-2)!==0xffd9)return false;
    for(let i=2;i+9<bin.length;){
        const marker=u16(i),len=u16(i+2);
        if(marker===0xffc0||marker===0xffc2)return safe(u16(i+5),u16(i+7));
        if(marker<0xff00||len<2)break;
        i+=len+2;
    }
    return false;
}
export function validGrid(grid:string[][]){
    return Array.isArray(grid)&&grid.length>0&&grid.length<=100&&grid.every(row=>Array.isArray(row)&&
        row.length===grid[0].length&&row.length>0&&row.length<=30&&row.every(s=>typeof s==='string'&&s.length<=2048&&!/[\x00-\x1f]/.test(s)));
}
