import test from "node:test";
import assert from "node:assert/strict";
import { AudioAlertController } from "../src/dms/audioAlerts.js";
test("audio unlock reflects real context state; one held warning owns one timer and stop clears all",async()=>{
  const intervals=new Map(),delays=new Map(),states=[];let next=1,beeps=0;
  const ctx={state:"suspended",currentTime:0,destination:{},resume:async()=>{ctx.state="running";},
    createOscillator:()=>({connect(){},frequency:{setValueAtTime(){}},start(){beeps++;},stop(){}}),
    createGain:()=>({connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}}),close:async()=>{ctx.state="closed";}};
  const timers={setInterval:fn=>{const id=next++;intervals.set(id,fn);return id;},clearInterval:id=>intervals.delete(id),
    setTimeout:fn=>{const id=next++;delays.set(id,fn);return id;},clearTimeout:id=>delays.delete(id)};
  const audio=new AudioAlertController({createContext:()=>ctx,onState:v=>states.push(v),timers});
  audio.sync("drowsy");assert.equal(beeps,0);
  await audio.unlock();assert.equal(states.at(-1),"RUNNING");
  audio.sync("drowsy");audio.sync("drowsy");assert.equal(intervals.size,1);assert.equal(beeps,1);
  audio.sync(null);assert.equal(intervals.size,0);assert.equal(delays.size,0);audio.dispose();
});
test("autoplay rejection remains suspended and unavailable audio is explicit",async()=>{
  const audio=new AudioAlertController({createContext:()=>({state:"suspended",resume:async()=>{throw Error("blocked");}})});
  assert.equal(await audio.unlock(),"SUSPENDED");
  const absent=new AudioAlertController({createContext:()=>{throw Error("missing");}});
  assert.equal(await absent.unlock(),"UNAVAILABLE");
});
test("stop() never triggers navigator.vibrate before user activation or when idle (BUG-011)",async()=>{
  const calls=[];
  const vibration={userActivation:{hasBeenActive:false},vibrate:(p)=>calls.push(p)};
  const timers={setInterval:()=>1,clearInterval(){},setTimeout:()=>1,clearTimeout(){}};
  const ctx={state:"running",currentTime:0,destination:{},resume:async()=>{},
    createOscillator:()=>({connect(){},frequency:{setValueAtTime(){}},start(){},stop(){}}),
    createGain:()=>({connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}}),close:async()=>{}};
  const audio=new AudioAlertController({createContext:()=>ctx,vibration,timers});
  await audio.unlock();
  audio.stop();
  audio.sync(null);
  audio.sync("drowsy");
  audio.stop();
  assert.deepEqual(calls,[]);
  vibration.userActivation.hasBeenActive=true;
  audio.sync("drowsy");
  audio.stop();
  assert.deepEqual(calls,[[300,150,300],0]);
  audio.stop();
  assert.equal(calls.length,2);
  audio.dispose();
});
