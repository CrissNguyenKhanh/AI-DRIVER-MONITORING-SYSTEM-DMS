import test from "node:test";
import assert from "node:assert/strict";
import { VirtualHandController } from "../src/dms/virtualHand.js";

const hand=(time,{pinch=false,handedness="Right",count=1}={})=>({state:"HAND_DETECTED",context:"camera",
  timestampMs:time,hands:Array.from({length:count},()=>({handedness,landmarks:Array.from({length:21},(_,i)=>({
    x:i===4 ? pinch ? .49 : .2 : i===8 ? .5 : i===5 ? .3 : i===17 ? .5 : .4,
    y:.5,z:0,
  }))}))});
const update=(controller,time,options={})=>controller.update({observation:hand(time,options),context:"camera",now:time,
  enabled:true,open:true,qualified:true,dwellMs:600,cooldownMs:1500});

test("one fresh hand hovers, dwells and pinches once without a classifier label on pinch frames",()=>{
  const controller=new VirtualHandController();
  assert.equal(update(controller,0).hover,"music");
  assert.equal(update(controller,300).progress,.5);
  assert.equal(update(controller,600).progress,1);
  assert.equal(update(controller,750,{pinch:true}).action,null);
  const chosen=update(controller,900,{pinch:true});
  assert.equal(chosen.action,"music");
  assert.equal(chosen.state,"ACTION COMPLETED");
  for(const time of [1050,1200,1500]) assert.equal(update(controller,time,{pinch:true}).action,null);
  update(controller,1650,{pinch:false});
  assert.equal(update(controller,1800,{pinch:true}).action,null);
});

test("two hands, camera context change and hand loss close the demo menu safely",()=>{
  const controller=new VirtualHandController();
  update(controller,0);
  assert.equal(update(controller,100,{count:2}).state,"TWO HANDS · CONTROL PAUSED");
  assert.equal(controller.update({observation:hand(100),context:"other",now:2000,enabled:true,open:true}).action,"close_menu");
  const newController=new VirtualHandController();
  update(newController,0);
  const lost=newController.update({observation:null,context:"camera",now:1300,enabled:true,open:true});
  assert.equal(lost.action,"close_menu");
});
