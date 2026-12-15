import {LocalAlertSpeech} from './alertSpeech.js';
/** Browser audio permission is explicit; context running is not proof of audible output. */
export class AudioAlertController {
  constructor({onState=()=>{},createContext=()=>new (window.AudioContext||window.webkitAudioContext)(),
    timers=globalThis,vibration=globalThis.navigator,speech=new LocalAlertSpeech()}={}) {
    Object.assign(this,{onState,createContext,timers,vibration});this.context=null;this.kind=null;
    this.interval=null;this.vibrateInterval=null;this.delays=new Set();this.state="UNINITIALIZED";this.vibrating=false;
    this.track=()=>this.setState(this.context?.state?.toUpperCase()||"UNAVAILABLE");
    this.speech=speech;this.preferences={volume:.5,muted:false,voice:false,locale:'vi'};
  }
  configure({volume=.5,muted=false,voice=false,locale='vi'}={}){
    const next={volume:Number.isFinite(volume)?Math.min(1,Math.max(0,volume)):.5,muted:muted===true,voice:voice===true,locale:['vi','en','ko'].includes(locale)?locale:'vi'};
    if(JSON.stringify(next)===JSON.stringify(this.preferences))return;
    this.stop();this.preferences=next;
  }
  setState(value){if(value!==this.state){this.state=value;this.onState(value);}}
  async unlock(testTone=false){
    try{
      if(!this.context || this.context.state==="closed"){
        this.context=this.createContext();this.context.addEventListener?.("statechange",this.track);
      }
      await this.context.resume();this.track();
      if(testTone && this.context.state==="running")this.beep(660,.12,.12);
    }catch{this.setState(this.context ? "SUSPENDED" : "UNAVAILABLE");}
    return this.state;
  }
  beep(frequency,duration,volume){
    const ctx=this.context;if(this.preferences.muted || this.preferences.volume===0)return;
    if(ctx?.state!=="running"){this.track();return;}
    try{
      const oscillator=ctx.createOscillator(),gain=ctx.createGain();oscillator.connect(gain);gain.connect(ctx.destination);
      oscillator.type="square";oscillator.frequency.setValueAtTime(frequency,ctx.currentTime);
      gain.gain.setValueAtTime(Math.max(.001,volume*this.preferences.volume),ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+duration);
      oscillator.start(ctx.currentTime);oscillator.stop(ctx.currentTime+duration);
    }catch{this.setState("UNAVAILABLE");}
  }
  pair(first,second){
    this.beep(first,.18,.7);const kind=this.kind;
    const id=this.timers.setTimeout(()=>{this.delays.delete(id);if(this.kind===kind)this.beep(second,.18,.7);},200);
    this.delays.add(id);
  }
  sync(kind){
    if(!kind){this.stop();return;}
    if(this.preferences.muted || this.preferences.volume===0){this.stop();return;}
    if(this.kind===kind && this.interval!==null)return;
    this.stop();this.kind=kind;
    if(this.context?.state!=="running"){this.track();return;}
    if(this.preferences.voice)this.speech.speak(kind,this.preferences);
    const high=["high_risk","drowsy"].includes(kind),first=high?1040:820,second=high?760:620;
    this.pair(first,second);this.interval=this.timers.setInterval(()=>this.pair(first,second),high?720:1050);
    try{if(this.canVibrate()){this.vibration.vibrate([300,150,300]);this.vibrating=true;}}catch{/* optional browser capability */}
  }
  canVibrate(){
    if(typeof this.vibration?.vibrate!=="function")return false;
    if(this.vibration.userActivation)return this.vibration.userActivation.hasBeenActive===true;
    return true;
  }
  stop(){
    this.speech.cancel();
    this.kind=null;
    if(this.interval!==null)this.timers.clearInterval(this.interval);this.interval=null;
    for(const id of this.delays)this.timers.clearTimeout(id);this.delays.clear();
    if(this.vibrating){
      this.vibrating=false;
      try{if(this.canVibrate())this.vibration.vibrate(0);}catch{/* optional browser capability */}
    }
  }
  dispose(){this.stop();const ctx=this.context;this.context=null;ctx?.removeEventListener?.("statechange",this.track);void ctx?.close?.().catch?.(()=>{});}
}
