export const PREFERENCE_KEY='dms_product_preferences_v1';
export const DEFAULT_PREFERENCES=Object.freeze({locale:'vi',mode:'engineering',hidePreview:false,lowPower:false,reducedMotion:false,textScale:1,
  volume:.5,muted:false,voice:false,overlayMode:'full',phoneBoxes:true,showIris:true,showHands:true,showHead:true,
  showFaceBox:true,showHandBoxes:true,showVirtualPointer:true});
export function sanitizePreferences(value={}){
  const result={...DEFAULT_PREFERENCES};
  if(!value || typeof value!=='object')return result;
  for(const key of ['hidePreview','lowPower','reducedMotion','muted','voice','phoneBoxes','showIris','showHands','showHead','showFaceBox','showHandBoxes','showVirtualPointer'])
    if(typeof value[key]==='boolean')result[key]=value[key];
  for(const [key,allowed] of Object.entries({locale:['vi','en','ko'],mode:['driving','engineering','privacy'],overlayMode:['full','eyes','mouth','pose','hide']}))
    if(allowed.includes(value[key]))result[key]=value[key];
  if(Number.isFinite(value.volume))result.volume=Math.max(0,Math.min(1,value.volume));
  if([1,1.15,1.3].includes(value.textScale))result.textScale=value.textScale;
  return result;
}
export function loadPreferences(storage){try{return sanitizePreferences(JSON.parse(storage?.getItem(PREFERENCE_KEY) || '{}'));}catch{return {...DEFAULT_PREFERENCES};}}
export function savePreferences(storage,prefs){try{storage?.setItem(PREFERENCE_KEY,JSON.stringify(sanitizePreferences(prefs)));return true;}catch{return false;}}
export function demoControlsAllowed(prefs,stationaryDemo){return prefs.mode==='engineering' && stationaryDemo===true;}
