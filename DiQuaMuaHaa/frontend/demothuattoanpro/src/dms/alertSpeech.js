const TEXT={
 vi:{drowsy:'Có dấu hiệu buồn ngủ. Hãy dừng nghỉ ở nơi an toàn.',yawning:'Phát hiện ngáp. Hãy chú ý tình trạng mệt mỏi.',distraction:'Hãy chú ý hướng trước.',phone:'Đã xác nhận mất tập trung do điện thoại.',high_risk:'Có nhiều dấu hiệu mất tập trung. Hãy dừng ở nơi an toàn.'},
 en:{drowsy:'Drowsiness detected. Take a break at a safe place.',yawning:'Yawning detected. Check your fatigue.',distraction:'Please pay attention ahead.',phone:'Confirmed phone distraction.',high_risk:'Multiple attention warnings. Stop at a safe place.'},
 ko:{drowsy:'졸음 징후가 있습니다. 안전한 곳에서 쉬세요.',yawning:'하품이 감지되었습니다. 피로 상태를 확인하세요.',distraction:'전방에 주의를 기울이세요.',phone:'휴대전화 주의 분산이 확인되었습니다.',high_risk:'여러 주의 경고가 있습니다. 안전한 곳에 정차하세요.'},
};
/** Optional speech uses only explicitly local browser voices, with no account/identity text. */
export class LocalAlertSpeech {
  constructor({synth=globalThis.speechSynthesis,utterance=text=>new SpeechSynthesisUtterance(text),now=()=>performance.now()}={}){
    Object.assign(this,{synth,utterance,now});this.last=new Map();this.owned=null;this.state='OFF';
  }
  cancel(){if(this.owned){this.synth?.cancel();this.owned=null;}}
  speak(kind,{locale='vi',volume=.5}={}){
    const text=TEXT[locale]?.[kind];if(!text || !this.synth)return this.state='UNAVAILABLE';
    const voice=this.synth.getVoices().find(v=>v.localService===true && v.lang?.toLowerCase().startsWith(locale));
    if(!voice)return this.state='LOCAL_VOICE_UNAVAILABLE';
    const now=this.now();if(now-(this.last.get(kind) ?? -Infinity)<15000)return this.state='COOLDOWN';
    this.cancel();const value=this.utterance(text);value.voice=voice;value.lang=voice.lang;value.volume=volume;
    this.owned=value;this.last.set(kind,now);this.synth.speak(value);return this.state='LOCAL_VOICE_QUEUED';
  }
}
