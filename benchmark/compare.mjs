import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const [a,b]=process.argv.slice(2).map(file=>JSON.parse(readFileSync(file)));
assert.deepEqual(a.samples,b.samples);
for(const key of ['startup','collect','indexOnly'])assert.equal(!!a[key],!!b[key],'Different workloads');
for(const r of [a,b]){
    assert.match(r.version,/^\d+\.\d+\.\d+$/);
    assert.ok(!r.indexOnly && !r.failures?.length,'Expected a successful startup or full benchmark');
}
const rows=a.startup
    ? ['activation','small.open','small.editors','small.memory','small.heapMiB','cycle.open','cycle.memory','cycle.heapMiB']
    : ['activation','small.open','medium.open','large.open','stress.open','many.open','edit','complete'];
const title=a.startup?'Medians (ms, editors, MiB)':'Median latency (ms)';
let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="760" height="520" viewBox="0 0 760 520"><rect width="760" height="520" fill="#101f31"/><g font-family="sans-serif" font-size="15" fill="#eff5fc"><text x="24" y="32">${title}  ·  independent scale per row</text><text x="520" y="32" fill="#f3bd75">v${a.version}</text><text x="620" y="32" fill="#54dac1">v${b.version}</text>`;
for(const [i,k] of rows.entries()){
    const values=[a,b].map(r=>r.summary[k].median),y=60+i*56;
    svg+='<text x="24" y="'+(y+21)+'">'+k+'</text>';
    values.forEach((v,n)=>{
        const w=Math.max(0,v)*450/Math.max(0.001,...values);
        svg+='<rect x="166" y="'+(y+20*n)+'" width="'+w+'" height="14" fill="'+(n?'#54dac1':'#f3bd75')+'"/><text x="'+(178+w)+'" y="'+(y+13+20*n)+'">'+v.toFixed(1)+'</text>';
    });
}
writeFileSync(a.startup?'test-results/startup.svg':'test-results/latency.svg',svg+'</g></svg>');
for(const [k,x] of Object.entries(a.summary)){
    const y=b.summary[k];
    if(!y) continue;
    const pct=(z)=>x[z]?((y[z]/x[z]-1)*100).toFixed(1)+'%':'—';
    console.log('| '+[k,x.n+'/'+y.n,x.median.toFixed(1),x.p95.toFixed(1),y.median.toFixed(1),y.p95.toFixed(1),pct('median'),pct('p95')].join(' | ')+' |');
}
