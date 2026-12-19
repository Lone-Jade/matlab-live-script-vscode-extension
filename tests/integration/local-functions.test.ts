import '../environment.mjs';
import {expect,it} from 'vitest';
import {resolve,dirname} from 'node:path';
import {PythonBridge} from '../../src/bridge/PythonBridge';
import {detect} from '../../src/bridge/Environment';
import {plan,Runtime} from '../../src/execution/Runtime';
import type {Block} from '../../shared/model/Document';

it.skipIf(!process.env.MLX_ENGINE_CHECK)('local functions follow unsaved edits and preserve workspace, document path and cleanup',async()=>{
    const root=resolve('test-results');
    const doc=resolve(root,"实验 ' A","01-测试.mlx");
    const env=detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const runtime=new Runtime(root,exit=>({root:env.matlabRoot,
        bridge:new PythonBridge(resolve('python/bridge'),env,exit)}),()=>{},doc);
    const blocks:Block[]=[
        'x=20;',
        'y=localCalc(x); disp(y); disp(whereAmI());',
        'function y=localCalc(x)\ny=2*x;\nend\nfunction d=whereAmI()\nd=fileparts(mfilename(\'fullpath\'));\nend'
    ].map((content,id)=>({id,content,runs:[],outputIds:[],kind:'code',style:''}));
    try{
        await runtime.start([{id:5,ordinal:1,source:'beforePath=path;'}]);
        await runtime.start(plan(blocks,'all',-1));
        expect(runtime.state.phase,runtime.state.message).toBe('Ready');
        expect(runtime.state.results[1]?.stdout).toContain('40');
        expect(runtime.state.results[1]?.stdout).toContain(dirname(doc));
        expect(runtime.state.directory).toBe(root);
        blocks[2].content=blocks[2].content.replace('2*x','3*x');
        await runtime.start(plan(blocks,'cell',1));
        expect(runtime.state.results[1].stdout).toContain('60');
        blocks[2].content=`marker=99;
function [y,z]=localCalc(x)
arguments
    x (1,1) double {mustBePositive}
end
y=inner(2);
z=rec(4);
    function out=inner(n)
        out=x*n;
    end
end
function y=rec(n)
if n==1, y=1; else, y=n*rec(n-1); end
end
marker=marker+1;`;
        blocks[1].content="[a,b]=localCalc(x); assert(a==40 && b==24 && ~exist('marker','var'));";
        await runtime.start(plan(blocks,'cell',1));
        expect(runtime.state.results[1].status,runtime.state.results[1].error).toBe('success');
        await runtime.start(plan(blocks,'cell',2));
        await runtime.start([{id:3,ordinal:4,source:'assert(marker==100)'}]);
        expect(runtime.state.results[3].status).toBe('success');
        blocks[1].content='localCalc(-1);';
        await runtime.start(plan(blocks,'cell',1));
        expect(runtime.state.results[1].status).toBe('failed');
        blocks[1].content="error('deliberate failure')";
        await runtime.start(plan(blocks,'cell',1));
        expect(runtime.state.results[1].status).toBe('failed');
        // An ordinary evaluation must not see a previous script's local helpers.
        await runtime.start([{id:3,ordinal:4,source:"assert(exist('localCalc','file')==0); assert(x==20); assert(strcmp(beforePath,path));"}]);
        expect(runtime.state.results[3].status).toBe('success');
        blocks[1].content='pause(30);';
        const work=runtime.start(plan(blocks,'cell',1));
        await new Promise(resolve=>setTimeout(resolve,1000));
        await runtime.stop();
        await work;
        expect(runtime.state.results[1].status).toBe('cancelled');
        await runtime.start([{id:3,ordinal:4,source:"assert(strcmp(beforePath,path));"}]);
        expect(runtime.state.results[3].status).toBe('success');
    }finally{await runtime.close();}
},180000);
