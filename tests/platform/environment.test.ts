import {expect,it} from 'vitest';
import {detect,diagnosticReport} from '../../src/bridge/Environment';

for(const [platform,root] of [['linux','/usr/local/MATLAB/R2025a'],['darwin','/Applications/MATLAB_R2025a.app'],
    ['win32','C:\\Program Files\\MATLAB\\R2025a']] as const){
    it('discovers '+platform+' roots, skips relative PATH and honors overrides',()=>{
        const win=platform==='win32',home=win?'D:\\实验 文件':'/实验 文件';
        const env=home+(win?'\\MATLAB-MLX':'/matlab-mlx');
        const py=env+(win?'\\python.exe':'/bin/python');
        const manual=home+(win?'\\py.exe':'/other');
        const files=[py,manual,root+(win?'\\bin\\matlab.exe':'/bin/matlab')];
        const host={platform,home,path:'.',file:(x:string)=>files.includes(x),real:(x:string)=>x,conda:[env]};
        expect(detect({},host)).toEqual({pythonPath:py,matlabRoot:root});
        expect(detect({pythonPath:manual},host).pythonPath).toBe(manual);
        expect(()=>detect({pythonPath:'./python'},host)).toThrow();
        expect(()=>detect({matlabRoot:'./MATLAB'},host)).toThrow();
        if(!win){
            const actual='/opt/实验 R2025a/bin/matlab';
            files.push('/bin/matlab',actual);
            expect(detect({},{...host,path:'/bin',real:()=>actual}).matlabRoot).toBe('/opt/实验 R2025a');
        }
    });
}
it('only includes allowlisted diagnostic data',()=>{
    expect(diagnosticReport({release:'R2025a',engine:'25.1.2',version:'/secret'})).toMatch(/R2025a · Engine 25.1.2 · Python \?$/);
});
