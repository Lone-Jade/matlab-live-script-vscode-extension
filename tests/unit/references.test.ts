import {it,expect} from 'vitest';
import {definitions,references,rewritten,type Source} from '../../src/language/References';
export function file(path:string,content:string):Source{
    return {path,hash:'',dirty:false,blocks:[{id:0,kind:'code',style:'code',content,runs:[],outputIds:[]}]};
}
const f=file('gain.m','function y=gain(x)\ny=x;\nend');
it('plans calls across text, MLX and package paths while masking literals',()=>{
    const files=[f,file('a.m',"a=gain(1); % gain(3)"),file('b.mlx',"gain(2); s='gain';"),file('c.mlx','gain(gain(4))')];
    const plan=references(files,definitions(files,'gain')[0],'boost');
    expect(plan.issues).toEqual([]);
    expect(plan.references.length).toBe(5);
    expect(rewritten(files[3],plan)[0].content).toBe('boost(boost(4))');
    const pkg=[{...f,path:'+pkg/gain.m'},file('x.m','pkg.gain(2)')];
    expect(references(pkg,definitions(pkg,'gain')[0],'boost').references).toHaveLength(2);
});
it('blocks conflicts, incomplete scans and dynamic calls',()=>{
    const plan=references([f,file('x.m',"eval('gain'); boost=1;")],definitions([f],'gain')[0],'boost',['unreadable']);
    expect(plan.issues).toHaveLength(3);
    expect(()=>rewritten(f,plan)).toThrow();
});
it('restricts variables to the selected scope',()=>{
    const a=file('x.mlx','v=1; disp(v)\nfunction y=local(v)\ny=v;\nend');
    const plan=references([a],definitions([a],'v')[0],'speed');
    expect(plan.references.length).toBe(2);
    expect(rewritten(a,plan)[0].content).toContain('local(v)');
});
