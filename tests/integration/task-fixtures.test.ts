import {expect,it} from 'vitest';
import {zipSync,unzipSync,strToU8} from 'fflate';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {blankPackage} from '../../src/mlx/package/Blank';
import {xml,cdata} from '../../shared/model/Markdown';
import {applyEdit} from '../../shared/model/Editing';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {Writer} from '../../src/mlx/codec/Writer';

const folder=process.env.MLX_NATIVE_DIR;
const paragraph=(s:string,style='code')=>'<w:p><w:pPr><w:pStyle w:val="'+style+'"/></w:pPr><w:r><w:t>'+cdata(s)+'</w:t></w:r></w:p>';
const cases=[
    ['dataSmoother','SmoothData','movmedian'],
    ['NormalizeDataTask','NormalizeData','range'],
    ['trendRemover','RemoveTrends','remove'],
    ['missingDataCleaner','CleanMissingData','fill']
] as const;
for(const release of ['R2024b','R2025a'] as const)it.skipIf(!folder)(release+' builds a local task fixture from captureTasks.m',async()=>{
    const parts=unzipSync(blankPackage(release));
    const version=release.slice(1);
    let text=paragraph("x=(1:8)'; T=table(x,x*2,'VariableNames',{'A','B'});");
    for(const [cls,id] of cases)for(const col of [0,1]){
        const {code,state,outputs}=JSON.parse(readFileSync(join(folder!,'state'+version+cls+col+'.json'),'utf8'));
        const statement=code.replaceAll('`','').trim();
        const fields={taskID:'matlab/'+id,appIdentifier:'matlab.internal.dataui.'+(cls==='trendRemover'?'FindTrendsTask':cls),
            appVariables:outputs.join(','),appVariablesUserMap:'{}',appState:String(state),
            numOfCodeLines:String(statement.split('\n').length),lineOffsetForUpdate:'-1',view:'1',autorun:'0',executionModel:'Section',collapsed:'0'};
        text+=paragraph(id+' '+(col?'Table':'Vector'),'text')+
            '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'+
            '<mc:Choice Requires="R2019b"><w:p><w:pPr><w:pStyle w:val="LiveAppLine"/></w:pPr>'+
            '<w:customXml w:element="LiveAppIntegratedInline"><w:customXmlPr>'+
            Object.entries(fields).map(([k,v])=>'<w:attr w:name="'+k+'" w:val="'+xml(v)+'"/>').join('')+
            '</w:customXmlPr></w:customXml></w:p></mc:Choice><mc:Fallback>'+paragraph('','text')+
            '</mc:Fallback></mc:AlternateContent>'+paragraph(statement);
    }
    const key='matlab/document.xml';
    parts[key]=strToU8(Buffer.from(parts[key]).toString().replace(/<w:body>.*<\/w:body>/,()=>'<w:body>'+text+'</w:body>'));
    const bytes=zipSync(parts);
    const doc=await new TypeScriptMlxCodec().readPackage(bytes);
    expect(doc.blocks.filter(b=>b.task).map(b=>b.task!.kind)).toEqual(cases.flatMap(c=>[c[1],c[1]]));
    const writer=await Writer.open(bytes,doc);
    let blocks=doc.blocks;
    for(const {id,task} of doc.blocks){
        if(!task)continue;
        const method=cases.find(c=>c[1]===task.kind)![2];
        blocks=applyEdit(blocks,{op:'task',id,change:{...task,method,column:task.column?'B':'',
            amount:task.kind==='RemoveTrends'?2:task.kind==='SmoothData'?5:1}},100);
    }
    writeFileSync(join(folder!,'edited013'+version+'.mlx'),await writer.encode(blocks),{flag:'wx'});
});
