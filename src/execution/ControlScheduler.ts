// One replaceable request per document. Store a guarded callback, never Webview code.
export class ControlScheduler {
    private timer?:ReturnType<typeof setTimeout>;
    private next?:()=>void;
    constructor(private available:()=>boolean,private notify:(pending:boolean)=>void) {}

    cancel() {
        clearTimeout(this.timer);
        this.timer=undefined;
        if (!this.next) return;
        this.next=undefined;
        this.notify(false);
    }

    submit(run:()=>void,debounce:boolean) {
        this.cancel();
        this.next=run;
        if (debounce) this.timer=setTimeout(()=>{
            this.timer=undefined;
            this.drain();
        },350);
        if (debounce || !this.available()) this.notify(true);
        else this.drain();
    }

    drain() {
        if (!this.next || this.timer || !this.available()) return;
        const work=this.next;
        this.cancel();
        work();
    }
}
