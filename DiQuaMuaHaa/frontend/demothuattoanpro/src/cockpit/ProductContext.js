import {createContext,useContext} from 'react';
import {DEFAULT_PREFERENCES} from './productPreferences.js';
export const ProductContext=createContext({prefs:DEFAULT_PREFERENCES,update:()=>{},stationaryDemo:false,setStationaryDemo:()=>{},storageAvailable:false});
export const useProduct=()=>useContext(ProductContext);
