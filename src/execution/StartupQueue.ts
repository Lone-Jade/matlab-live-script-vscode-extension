// A lease covers only startup. Computation and existing sessions never take a lease.
export class StartupQueue {
    private active=false;
    private waiting=new Set<()=>void>();

    acquire(signal:AbortSignal):Promise<(()=>void)|undefined> {
        return new Promise(resolve=>{
            const cancel=()=>{
                this.waiting.delete(grant);
                resolve(undefined);
            };
            const grant=()=>{
                signal.removeEventListener('abort',cancel);
                this.waiting.delete(grant);
                this.active=true;
                let released=false;
                resolve(()=>{
                    if(released)return;
                    released=true;
                    this.active=false;
                    this.waiting.values().next().value?.();
                });
            };
            if(signal.aborted)return cancel();
            if(!this.active)return grant();
            this.waiting.add(grant);
            signal.addEventListener('abort',cancel,{once:true});
        });
    }
}
