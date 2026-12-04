import {useCallback,useEffect,useMemo,useState} from 'react';
import {ProductContext} from './ProductContext.js';
import {loadPreferences,savePreferences,sanitizePreferences} from './productPreferences.js';
export default function ProductProvider({children}){
  const [prefs,setPrefs]=useState(()=>{try{return loadPreferences(window.localStorage);}catch{return sanitizePreferences();}});
  const [stationaryDemo,setStationaryDemo]=useState(false),[storageAvailable,setStorageAvailable]=useState(true);
  const update=useCallback(patch=>setPrefs(current=>sanitizePreferences({...current,...patch})),[]);
  useEffect(()=>{setStationaryDemo(false);},[prefs.mode]);
  useEffect(()=>{try{setStorageAvailable(savePreferences(window.localStorage,prefs));}catch{setStorageAvailable(false);}},[prefs]);
  const value=useMemo(()=>({prefs,update,stationaryDemo,setStationaryDemo,storageAvailable}),[prefs,update,stationaryDemo,storageAvailable]);
  return <ProductContext.Provider value={value}>{children}</ProductContext.Provider>;
}
