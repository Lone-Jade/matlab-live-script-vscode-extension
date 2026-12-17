export class PerformanceRecorder {
    values={};
    add(key,value) {
        if(!Number.isFinite(value))throw Error('Invalid measurement '+key);
        (this.values[key]??=[]).push(+value.toFixed(3));
    }
    summary(){
        return Object.fromEntries(Object.entries(this.values).map(([k,v])=>{
            const a=[...v].sort((a,b)=>a-b),n=a.length;
            return [k,{n,median:(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2,p95:a[Math.ceil(n*.95)-1],max:a[n-1]}];
        }));
    }
}
