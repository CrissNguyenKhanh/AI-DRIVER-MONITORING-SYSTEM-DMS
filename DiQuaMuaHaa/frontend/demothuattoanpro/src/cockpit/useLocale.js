import {useProduct} from './ProductContext.js';
import {translate,LOCALE_TAGS} from './productMessages.js';
export function useLocale(){const {prefs}=useProduct();return {locale:prefs.locale,localeTag:LOCALE_TAGS[prefs.locale],t:(key,values)=>translate(prefs.locale,key,values)};}
