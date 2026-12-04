const NOTES=[261.63,329.63,392,523.25,392,329.63];

/** Local preview only. Separate from, and lower priority than, the DMS alert controller. */
export class DemoAudioPlayer {
  constructor({createContext=()=>new (window.AudioContext || window.webkitAudioContext)(),timers=globalThis,onState=()=>{}}={}) {
    Object.assign(this,{createContext,timers,onState});this.context=null;this.generation=0;
    this.oscillator=null;this.gain=null;this.timer=null;this.disposed=false;
  }
  clearNodes(){
    if(this.timer!==null)this.timers.clearInterval(this.timer);this.timer=null;
    try{this.oscillator?.stop();}catch{/* already stopped */}
    this.oscillator?.disconnect();this.gain?.disconnect();this.oscillator=null;this.gain=null;
  }
  async play(volume=.08){
    if(this.disposed)return false;
    const generation=++this.generation;this.clearNodes();
    try{
      this.context ||= this.createContext();await this.context.resume();
      if(this.disposed || generation!==this.generation)return false;
      if(this.context.state!=="running"){this.onState("AUDIO_BLOCKED");return false;}
      const ctx=this.context;
      this.oscillator=ctx.createOscillator();this.gain=ctx.createGain();
      this.oscillator.type="sine";this.oscillator.frequency.setValueAtTime(NOTES[0],ctx.currentTime);
      this.oscillator.connect(this.gain);this.gain.connect(ctx.destination);this.setVolume(volume);
      this.oscillator.start();let index=0;
      this.timer=this.timers.setInterval(()=>{
        if(generation!==this.generation || !this.oscillator)return;
        index=(index+1)%NOTES.length;
        this.oscillator.frequency.setTargetAtTime(NOTES[index],ctx.currentTime,.025);
      },450);
      this.onState("PLAYING");return true;
    }catch{
      if(!this.disposed && generation===this.generation){this.clearNodes();this.onState("UNAVAILABLE");}
      return false;
    }
  }
  setVolume(value){
    const volume=Number.isFinite(value)?Math.max(0,Math.min(.15,value)):.08;
    if(this.gain)this.gain.gain.setValueAtTime(volume,this.context.currentTime);
  }
  pause(){if(this.disposed)return;this.generation++;this.clearNodes();this.onState("PAUSED");}
  dispose(){
    if(this.disposed)return;this.disposed=true;this.generation++;this.clearNodes();
    const ctx=this.context;this.context=null;void ctx?.close?.().catch?.(()=>{});
  }
}
