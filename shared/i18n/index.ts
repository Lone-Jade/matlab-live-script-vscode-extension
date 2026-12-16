import en from './en.json';
import zh from './zh-cn.json';

export const locale = (language:string)=>/^zh-(cn|hans)(-|$)/i.test(language)?'zh-cn':'en';
export function messages(language:string):typeof en {
    return locale(language)==='zh-cn'?{...en,...zh}:en;
}

// The extension host and each Webview have separate module instances.
export let ui = en;
export function setLanguage(language:string) {
    ui = messages(language);
    return ui;
}
