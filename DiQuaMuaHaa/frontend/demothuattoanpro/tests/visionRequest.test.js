import test from "node:test";
import assert from "node:assert/strict";
import { createVisionRequest } from "../src/dms/visionRequest.js";
function setup(){
  let time=1000,context="a",pending,scheduled,stamp=1000,calls=0,signal;
  const results=[],errors=[];
  const channel=createVisionRequest({sample:()=>({timestampMs:stamp}),context:()=>context,now:()=>time,
    request:(_value,options)=>{calls++;signal=options.signal;return new Promise(resolve=>{pending=resolve;});},
    schedule:callback=>{scheduled=callback;return 1;},cancel:()=>{},onResult:v=>results.push(v),onError:e=>errors.push(e)});
  return {channel,results,errors,get calls(){return calls;},get signal(){return signal;},resolve:(data={})=>pending({ok:true,data}),
    tick:()=>scheduled(),time:v=>{time=v;stamp=v;},context:v=>{context=v;}};
}
test("vision request never queues old frames and refuses duplicate timestamp",async()=>{
  const s=setup(),running=s.channel.start();assert.equal(s.calls,1);s.time(1100);s.resolve();await running;assert.equal(s.results.length,1);
  const second=s.tick();assert.equal(s.calls,2);s.resolve();await second;await s.tick();assert.equal(s.calls,2);s.channel.dispose();
});
test("vision request rejects late old camera/session and stale results",async()=>{
  for(const change of [s=>s.context("b"),s=>s.time(2000)]){const s=setup(),running=s.channel.start();change(s);s.resolve();await running;assert.equal(s.results.length,0);s.channel.dispose();}
});
test("vision disposal aborts in-flight and cannot deliver result or restart",async()=>{
  const s=setup(),running=s.channel.start();s.channel.dispose();assert.equal(s.signal.aborted,true);s.resolve();await running;
  assert.equal(s.results.length,0);await s.channel.start();assert.equal(s.calls,1);
});
test("requested rate includes latency without backlog, double start or parallel inference",async()=>{
  for(const latency of [0,300,800]){
    let time=1000,delay,resolve,calls=0;
    const channel=createVisionRequest({interval:500,now:()=>time,context:()=>"same",
      sample:()=>({timestampMs:time}),request:()=>{calls++;return new Promise(r=>{resolve=r;});},
      onResult:()=>{},onError:()=>{},schedule:(_fn,ms)=>{delay=ms;return 1;},cancel:()=>{}});
    const running=channel.start();await channel.start();assert.equal(calls,1);
    time+=latency;resolve({ok:true,data:{}});await running;
    assert.equal(delay,Math.max(0,500-latency));channel.dispose();
  }
});
