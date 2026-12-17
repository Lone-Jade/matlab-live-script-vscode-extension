// Bound both the entry count and the total string storage per webview.
export class RenderCache {
    private items=new Map<string,string>();
    private size=0;
    constructor(private capacity:number,private count:number){}
    get(key:string){
        const value=this.items.get(key);
        if(value!==undefined){this.items.delete(key);this.items.set(key,value);}
        return value;
    }
    set(key:string,value:string){
        const cost=key.length+value.length;
        if(cost>this.capacity)return;
        const old=this.items.get(key);
        if(old!==undefined){this.items.delete(key);this.size-=old.length+key.length;}
        this.items.set(key,value);
        this.size+=cost;
        while(this.size>this.capacity || this.items.size>this.count){
            const [first,v]=this.items.entries().next().value!;
            this.size-=first.length+v.length;
            this.items.delete(first);
        }
    }
}
