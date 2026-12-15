import test from "node:test";
import assert from "node:assert/strict";
import {DemoAudioPlayer} from "../src/cockpit/demoAudio.js";

function fixture(){
  const events=[],intervals=new Set();
  const oscillator={type:"sine",frequency:{setValueAtTime:()=>{},setTargetAtTime:()=>{}},connect:()=>{},start:()=>events.push("start"),stop:()=>events.push("stop"),disconnect:()=>events.push("disconnect")};
  const gain={gain:{setValueAtTime:value=>events.push(["volume",value])},connect:()=>{},disconnect:()=>{}};
  const ctx={state:"running",currentTime:0,destination:{},resume:async()=>{},close:async()=>events.push("close"),createOscillator:()=>oscillator,createGain:()=>gain};
  const audio=new DemoAudioPlayer({createContext:()=>ctx,onState:state=>events.push(state),timers:{setInterval:fn=>{intervals.add(fn);return fn;},clearInterval:id=>intervals.delete(id)}});
  return {audio,ctx,events,intervals};
}

test("local demo audio starts only on play, pauses and releases its timer/nodes",async()=>{
  const f=fixture();assert.deepEqual(f.events,[]);
  assert.equal(await f.audio.play(.08),true);assert.equal(f.intervals.size,1);
  f.audio.pause();assert.equal(f.intervals.size,0);assert.ok(f.events.includes("stop"));
  f.audio.dispose();assert.ok(f.events.includes("close"));
});
test("duplicate plays keep only one oscillator interval and clamp volume",async()=>{
  const f=fixture();await f.audio.play(50);await f.audio.play(.1);
  assert.equal(f.intervals.size,1);assert.ok(f.events.some(value=>Array.isArray(value)&&value[1]===.15));
  f.audio.dispose();assert.equal(f.intervals.size,0);
});
test("late resume after switching app or session cannot start audio",async()=>{
  for(const action of ["pause","dispose"]){
    const f=fixture();let resolve;f.ctx.resume=()=>new Promise(done=>{resolve=done;});
    const pending=f.audio.play();f.audio[action]();resolve();
    assert.equal(await pending,false);assert.ok(!f.events.includes("start"));assert.equal(f.intervals.size,0);
  }
});
test("autoplay refusal and unsupported audio report unavailable rather than playing",async()=>{
  const f=fixture();f.ctx.state="suspended";assert.equal(await f.audio.play(),false);
  assert.ok(f.events.includes("AUDIO_BLOCKED"));f.audio.dispose();
  const errors=[];const missing=new DemoAudioPlayer({createContext:()=>{throw Error("unavailable");},onState:s=>errors.push(s)});
  assert.equal(await missing.play(),false);assert.deepEqual(errors,["UNAVAILABLE"]);missing.dispose();
});
