import '../environment.mjs';
import { resolve } from 'node:path';
import { it,expect } from 'vitest';
import { detect } from '../../src/bridge/Environment';
import { PythonBridge } from '../../src/bridge/PythonBridge';

it.skipIf(!process.env.MLX_ENGINE_CHECK)('real MATLAB · read-only paging and original column types',async()=>{
    const env = detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const bridge = new PythonBridge(resolve('python/bridge'),env,console.error);
    const page = (name:string,row=1,col=1)=>bridge.call<any>('page',{name,row,col});
    try {
        await bridge.call('connect',{directory:resolve('test-results'),root:env.matlabRoot});
        const result = await bridge.call<any>('execute',{executionId:'data',source:`
A=reshape(1:4040,101,40); B=[1+2i,3-4i]; C={true,'文本',pi,[],rand(2)};
T=table([NaN;Inf],["甲";"乙"],[true;false],'VariableNames',{'Gain','Label','Pass'},'RowNames',{'r1','r2'});
D=intmax('uint64'); E=zeros(0,3); F=rand(2,2,3); G=struct('a',1); H='ABC'; I=single(-Inf);
`});
        expect(result.status,result.error).toBe('success');
        const before = await bridge.call('getWorkspace');
        const first = await page('A');
        expect(first.values).toHaveLength(100);
        expect(first.headers).toHaveLength(20);
        expect((await page('A',101,21)).values[0][19]).toBe('4040');
        expect((await page('B')).values).toEqual([['1+2i','3-4i']]);
        expect((await page('C')).values[0]).toEqual(['true','文本',expect.stringMatching(/^3.14/),'[]','<2×2 double>']);
        expect(await page('T')).toMatchObject({headers:['Gain','Label','Pass'],labels:['r1','r2'],
            types:['double','string','logical'],values:[['NaN','甲','true'],['Inf','乙','false']]});
        expect((await page('D')).values).toEqual([['18446744073709551615']]);
        expect((await page('E')).values).toEqual([]);
        expect((await page('F')).summary).toBe(true);
        expect((await page('G')).summary).toBe(true);
        expect((await page('H')).values).toEqual([['A','B','C']]);
        expect((await page('I')).values).toEqual([['-Inf']]);
        await expect(page('A;clear')).rejects.toThrow();
        await expect(page('A',0)).rejects.toThrow();
        await expect(page('missingVar')).rejects.toThrow();
        expect(await bridge.call('getWorkspace')).toEqual(before);
    } finally { await bridge.shutdown(); }
},240000);
