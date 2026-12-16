import zh from '../l10n/bundle.l10n.zh-cn.json';
import { locale } from '../shared/i18n';

type Key = keyof typeof zh;
type Translator = (key:Key,...args:string[])=>string;
let translate:Translator|undefined;
let chinese = false;

// Host and isolated unit tests share these diagnostics. VS Code reloads on language change.
export function configure(language:string,translator?:Translator) {
    chinese = locale(language)==='zh-cn';
    translate = translator;
}

export function tr(key:Key,...args:string[]) {
    const native = translate?.(key,...args);
    const format = (text:string)=>text.replace(/\{(\d+)\}/g,(match,n)=>args[Number(n)]??match);
    if (native && native!==key && (!chinese || native!==format(key))) return native;
    return format(chinese ? zh[key]??key : key);
}
