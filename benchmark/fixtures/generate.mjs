import {zipSync} from 'fflate';
import {deflateSync,crc32} from 'node:zlib';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const base=JSON.parse(readFileSync(new URL('../../src/mlx/package/blank.json',import.meta.url)));
function uint(v){const b=Buffer.alloc(4);b.writeUInt32BE(v);return b;}
function chunk(type,body){
    const bytes=Buffer.concat([Buffer.from(type),body]);
    return Buffer.concat([uint(body.length),bytes,uint(crc32(bytes))]);
}
function png(width,height,seed) {
    const data=Buffer.alloc((3*width+1)*height);
    for(let i=0;i<data.length;i++) {
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        if(i%(3*width+1)) data[i]=seed>>>24;
    }
    return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
        chunk('IHDR',Buffer.concat([uint(width),uint(height),Buffer.from([8,2,0,0,0])])),
        chunk('IDAT',deflateSync(data)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
export function generate(folder,functions=5000) {
    mkdirSync(folder,{recursive:true});
    const samples={};
    for(const [name,kb,blocks,images] of [['small',100,8,1],['medium',1024,64,4],['large',10240,240,16],
        ['stress',30720,320,40],['many',0,1000,0]]) {
        const body=[],out=[],regions=[];
        const p=(style,text)=>'<w:p><w:pPr><w:pStyle w:val="'+style+'"/></w:pPr><w:r><w:t><![CDATA['+text+']]></w:t></w:r></w:p>';
        let row=0;
        for(let i=0;i<blocks;i++){
            if(i%10===0){
                const paragraph=p('text','Signal '+i+' · 信号实验');
                const equation='<w:customXml w:element="equation"><w:customXmlPr><w:attr w:name="displayStyle" w:val="false"/></w:customXmlPr><w:r><w:t>x^2</w:t></w:r></w:customXml>';
                body.push(i ? paragraph.replace('</w:p>',equation+'</w:p>') : paragraph);
                row++;
            }
            body.push(p('code','signalTime = 0:0.05:10;\ny'+i+' = sin(signalTime);\ndisp(y'+i+');'));
            if(images && Math.floor(i*images/blocks)===out.length){
                const id=out.length, width=512, height=Math.floor(kb*1024/images/(width*3));
                out.push('<element><type>figure</type><outputData><figureUri>data:image/png;base64,'+png(width,height,i+1)+'</figureUri></outputData></element>');
                regions.push('<element><code><regionString>disp(y'+i+');</regionString><regionNumber>'+id+'</regionNumber></code><startLine>'+row+'</startLine><endLine>'+(row+2)+'</endLine><outputIndexes type="array"><element>'+id+'</element></outputIndexes></element>');
            }
            row+=3;
        }
        const xml={...base};
        xml['matlab/document.xml']=xml['matlab/document.xml'].replace(/<w:body>.*<\/w:body>/s,()=>'<w:body>'+body.join('')+'</w:body>');
        if(images) xml['matlab/output.xml']=xml['matlab/output.xml'].replace('<outputArray type="array"/><regionArray type="array"/>',
            ()=>'<outputArray type="array">'+out.join('')+'</outputArray><regionArray type="array">'+regions.join('')+'</regionArray>');
        const parts=Object.fromEntries(Object.entries(xml).map(([k,v])=>[k,Buffer.from(v.replaceAll('{date}','2026-01-01T00:00:00Z').replace('{uuid}','5305cae4-300c-418b-8729-'+String(blocks).padStart(12,'0')))]));
        const bytes=zipSync(parts,{level:1,mtime:new Date(2020,0,1)});
        writeFileSync(join(folder,name+'.mlx'),bytes);
        samples[name]={blocks,images,bytes:bytes.length,raw:Object.values(parts).reduce((n,b)=>n+b.length,0),sha:createHash('sha256').update(bytes).digest('hex')};
    }
    for(let n=0;n<functions;n++) writeFileSync(join(folder,'probe'+n+'.m'),'function y=probe'+n+'(x)\ny=x;\nend\n');
    return samples;
}
