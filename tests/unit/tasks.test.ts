import {it,expect} from 'vitest';
import {zipSync,unzipSync} from 'fflate';
import {blankPackage,type Release} from '../../src/mlx/package/Blank';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {Writer} from '../../src/mlx/codec/Writer';
import {applyEdit} from '../../shared/model/Editing';
import {xml} from '../../shared/model/Markdown';
import {affected} from '../../src/language/Dependencies';
import {plan} from '../../src/execution/Runtime';

function sample(release:Release,code='out = smoothdata(x,"movmean",3);',id='SmoothData'){
    const parts=unzipSync(blankPackage(release));
    const state={VersionSavedFrom:6,MinCompatibleVersion:1,InputDataDropDownValue:'x',
        InputDataTableVarDropDownVisible:false,SamplePointsDropDownValue:'default value',
        WindowOrSmoothingFactorDropdownValue:'window',WindowTypeDropDownValue:'full',
        WindowSizeSpinner1Value:3,SmoothMethodDropDownValue:'movmean',custom:'<retained>'};
    const fields={taskID:'matlab/'+id,appIdentifier:'matlab.internal.dataui.dataSmoother',appState:JSON.stringify(state),
        appVariables:'out',appVariablesUserMap:'{}',numOfCodeLines:'1',autorun:'0'};
    const tag='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'+
        '<mc:Choice Requires="R2019b"><w:p><w:pPr><w:pStyle w:val="LiveAppLine"/></w:pPr>'+
        '<w:customXml w:element="LiveAppIntegratedInline"><w:customXmlPr>'+
        Object.entries(fields).map(([k,v])=>'<w:attr w:name="'+k+'" w:val="'+xml(v)+'"/>').join('')+
        '</w:customXmlPr></w:customXml></w:p></mc:Choice><mc:Fallback/></mc:AlternateContent>';
    const key='matlab/document.xml';
    parts[key]=Buffer.from(Buffer.from(parts[key]).toString().replace('<w:body>','<w:body>'+tag).replace('<![CDATA[]]>','<![CDATA['+code+']]>'));
    return zipSync(parts);
}

for(const release of ['R2024b','R2025a'] as const)it(release+' round trips native state and generated code together',async()=>{
    const bytes=sample(release),codec=new TypeScriptMlxCodec();
    const doc=await codec.readPackage(bytes);
    const writer=await Writer.open(bytes,doc);
    const task=doc.blocks[1].task!;
    expect(task.kind).toBe('SmoothData');
    const [step]=plan(doc.blocks,'all',-1);
    expect(step.source).toContain("exist('x','var')");
    expect(step.source).toContain('smoothdata(x,"movmean",3)');
    expect(plan(doc.blocks,'cell',1)).toEqual([step]);
    const change={...task,amount:5};
    const next=applyEdit(doc.blocks,{op:'task',id:1,change},2);
    const saved=await writer.encode(next,true);
    expect(Buffer.from(unzipSync(saved)['matlab/document.xml']).toString()).toContain('retained');
    const copy=await codec.readPackage(saved);
    expect(copy.blocks[1].task?.amount).toBe(5);
    expect(copy.blocks[1].content).toContain(',5)');
    expect(await writer.encode(doc.blocks)).toBe(bytes);
    for(const input of ['end','x);delete(1)','a.b','a\nb',null]){
        expect(()=>applyEdit(doc.blocks,{op:'task',id:1,change:{...change,input} as any},2)).toThrow();
    }
    expect(()=>applyEdit(doc.blocks,{op:'insert',id:0,kind:'code'},2)).toThrow();
    expect(()=>applyEdit(doc.blocks,{op:'change',id:1,text:'disp(1)'},2)).toThrow();
});

it('protects unsupported and inconsistent generated statements even in single-cell execution',async()=>{
    for(const bytes of [sample('R2025a','disp(1);'),sample('R2024b',undefined,'Unknown')]){
        const doc=await new TypeScriptMlxCodec().readPackage(bytes);
        expect(doc.blocks[1].locked).toBeTruthy();
        expect(()=>plan(doc.blocks,'cell',1)).toThrow();
    }
});

it('invalidates downstream outputs, limits unverified saves and rejects detached task pairs',async()=>{
    const bytes=sample('R2025a'),doc=await new TypeScriptMlxCodec().readPackage(bytes);
    const writer=await Writer.open(bytes,doc);
    const next=applyEdit(doc.blocks,{op:'task',id:1,change:{...doc.blocks[1].task!,input:'z'}},2);
    const extras=['disp(out)','disp(other)'].map((content,i)=>({...doc.blocks[1],task:undefined,id:2+i,content}));
    expect(affected([...doc.blocks,...extras],[...next,...extras])).toEqual(new Set([1,2]));
    await expect(writer.encode(next)).rejects.toThrow();
    await expect(writer.encode([next[1]],true)).rejects.toThrow();
    const copy=await new TypeScriptMlxCodec().readPackage(await writer.encode(next,true));
    expect(copy.blocks[1].task?.input).toBe('z');
    expect(doc.blocks[1].task?.input).toBe('x');
});
