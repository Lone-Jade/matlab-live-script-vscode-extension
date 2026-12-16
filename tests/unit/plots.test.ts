import '../environment.mjs';
import { resolve } from 'node:path';
import { it,expect } from 'vitest';
import { detect } from '../../src/bridge/Environment';
import { PythonBridge } from '../../src/bridge/PythonBridge';
import { readPng } from '../../src/mlx/validation/PackageValidator';

it.skipIf(!process.env.MLX_ENGINE_CHECK)('isolated MATLAB · capture, update, close and reuse',async()=>{
    const env = detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const bridge = new PythonBridge(resolve('python/bridge'),env,console.error);
    const run = async(source:string)=>{
        const result = await bridge.call<any>('execute',{executionId:'plots',source});
        console.log(source,result.status,result.figures?.length,result.issues,result.error);
        expect(result.status).toEqual('success');
        expect(result.issues).toEqual([]);
        for (const plot of result.figures) {
            const bytes = await bridge.takeImage(plot.id);
            expect(readPng('data:image/png;base64,'+bytes.toString('base64'))?.width).toBeGreaterThan(100);
        }
        return result;
    };
    try {
        await bridge.call('connect',{directory:resolve('test-results'),root:env.matlabRoot});
        const first = await run("figure(1); plot(1:10); assert(strcmp(get(gcf,'Visible'),'off')); figure(2); surf(peaks);");
        expect(first.figures).toHaveLength(2);
        expect((await run('a=1; assert(gcf==findobj(groot,\'Type\',\'figure\',\'Number\',2));')).figures).toHaveLength(0);
        const updated = await run('figure(1); hold on; scatter(1:10,10:-1:1);');
        expect(updated.figures).toHaveLength(1);
        const key = updated.figures[0].key;
        expect(first.openFigures).toContain(key);
        const next = await run('close(1); figure(1); tiledlayout(1,2); nexttile; bar(1:4); nexttile; mesh(peaks);');
        expect(next.openFigures).not.toContain(key);
        expect(next.figures).toHaveLength(1);
        await expect(bridge.call('showFigure',{key})).rejects.toThrow();
        expect(await bridge.call('showFigure',{key:next.figures[0].key})).toBe(true);
        expect((await run("assert(strcmp(get(gcf,'Visible'),'on')); close all;")).openFigures).toEqual([]);
        expect((await run('subplot(121); imshow(eye(32)); subplot(122); plot(2:6);')).figures).toHaveLength(1);
        await expect(bridge.takeImage('../invalid')).rejects.toThrow();
    } finally { await bridge.shutdown(); }
},420000);
