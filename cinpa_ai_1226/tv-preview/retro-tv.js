(()=>{
  const root=document.querySelector('#retro-tv');
  if(!root) return;
  const buttons=[...root.querySelectorAll('.retro-tv-knob')];
  const start=0, video='NQhK2FGOVM0';
  let player=null, ready=false, playerError=false, active=false, generation=0;
  let context, source, timer, endTimer, pendingStart=false, loadTimer;
  const audioFiles=['clicking.mp3','tv-static-01.mp3'].map(name=>fetch(new URL((root.dataset.assets||'assets/')+name,document.baseURI)).then(r=>{if(!r.ok) throw Error(name);return r.arrayBuffer()}).catch(()=>null));
  let audioBuffers;
  const fallbackMs=[1032,1080];
  function state(value){
    root.dataset.state=value;
    const status=document.querySelector('#preview-status');
    if(status)status.hidden=value!=='error';
    if(status)status.textContent=({off:'Click either tuning knob to turn on the television.',click:'Tuning…',static:'Receiving signal…',broadcast:'Playing from the beginning. If playback does not start, press Play inside the screen.',hold:'Broadcast finished. Turn either knob to switch off.',error:'Video unavailable. Use the YouTube link inside the screen.'})[value];
    buttons.forEach(b=>{b.setAttribute('aria-pressed',String(value!=='off'));b.setAttribute('aria-label',value==='off'?'Turn television on':'Turn television off')});
  }
  function cancelAudio(){
    if(source){source.onended=null;try{source.stop()}catch{};source=null}
    clearTimeout(timer);
  }
  function initAudio(){
    try {
      context ||= new (window.AudioContext||window.webkitAudioContext)();
      context.resume().catch(()=>{});
      audioBuffers ||= Promise.all(audioFiles.map(async p=>{try{const bytes=await p;return bytes?await context.decodeAudioData(bytes.slice(0)):null}catch{return null}}));
    } catch {}
  }
  async function sound(i,token,done){
    const b=audioBuffers?(await audioBuffers)[i]:null;
    if(token!==generation) return;
    if(b&&context.state==='running'){
      source=context.createBufferSource();source.buffer=b;source.connect(context.destination);
      source.onended=()=>{source=null;if(token===generation)done?.()};
      source.start();
    } else { document.querySelector('#preview-status').hidden=false; document.querySelector('#preview-status').textContent='Audio unavailable. Continuing the television sequence.'; timer=setTimeout(()=>{if(token===generation)done?.()},fallbackMs[i]); }
  }
  function hold(recover=false){
    if(root.dataset.state!=='broadcast')return;
    clearInterval(endTimer);
    try{if(recover)player.seekTo(Math.max(start,player.getDuration()-.65),true);player.pauseVideo()}catch{}
    state('hold');
  }
  function startBroadcast(){
    if(!active||root.dataset.state!=='static')return;
    pendingStart=false;
    if(playerError){state('error');return}
    clearTimeout(loadTimer);
    state('broadcast');
    if(ready){
      player.seekTo(start,true);
      player.playVideo();
      watchEnd();
    }else{
      pendingStart=true;
      loadTimer=setTimeout(()=>{if(pendingStart&&root.dataset.state==='broadcast'){pendingStart=false;state('error')}},12000);
    }
  }
  function watchEnd(){
    clearInterval(endTimer);
    endTimer=setInterval(()=>{
      if(root.dataset.state!=='broadcast'||!ready)return;
      try {const duration=player.getDuration(), time=player.getCurrentTime();if(duration>start&&time>=duration-.65)hold()}catch{}
    },50);
  }
  function off(click=false){
    const token=++generation; pendingStart=false;clearTimeout(loadTimer);cancelAudio();clearInterval(endTimer);
    try{if(ready){player.pauseVideo();player.cueVideoById({videoId:video,startSeconds:start})}}catch{}
    state('off');
    if(click){initAudio();sound(0,token)}
  }
  function toggle(){
    if(!active)return;
    if(root.dataset.state!=='off'){off(true);return}
    const token=++generation;
    initAudio();cancelAudio();state('click');
    sound(0,token,()=>{
      if(!active||token!==generation)return;
      state('static');sound(1,token,startBroadcast);
    });
  }
  function createPlayer(){
    if(player||!window.YT?.Player||!active)return;
    player=new YT.Player('retro-tv-player',{
      width:640,height:360,videoId:video,
      playerVars:{autoplay:0,start,playsinline:1,rel:0,enablejsapi:1,origin:location.origin},
      events:{
        onReady:e=>{
          ready=true;player=e.target;clearTimeout(loadTimer);
          if(active&&pendingStart&&root.dataset.state==='broadcast'){
            pendingStart=false;player.seekTo(start,true);player.playVideo();watchEnd();
          }else player.cueVideoById({videoId:video,startSeconds:start});
        },
        onStateChange:e=>{
          if(e.data===0&&root.dataset.state==='broadcast')hold(true);
          if(e.data===1&&(!active||!['broadcast','hold'].includes(root.dataset.state)))e.target.pauseVideo();
          if(e.data===1&&root.dataset.state==='hold')e.target.pauseVideo();
        },
        onError:()=>{playerError=true;pendingStart=false;clearTimeout(loadTimer);if(root.dataset.state==='broadcast')state('error')},
        onAutoplayBlocked:()=>{if(active&&root.dataset.state==='broadcast'){document.querySelector('#preview-status').hidden=false;document.querySelector('#preview-status').textContent='Your browser needs another click: press Play inside the TV screen.'}}
      }
    });
  }
  buttons.forEach(b=>b.addEventListener('click',toggle));
  window.retroTVSlideChanged=visible=>{active=visible;if(!visible)off();else createPlayer()};
  window.addEventListener('pagehide',()=>off());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)off()});
  new MutationObserver(()=>window.retroTVSlideChanged(root.closest('.slide').classList.contains('active'))).observe(root.closest('.slide'),{attributes:true,attributeFilter:['class']});

  const prev=window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady=()=>{prev?.();createPlayer()};
  if(!window.YT?.Player){
    const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
    script.onerror=()=>{playerError=true;if(root.dataset.state==='broadcast')state('error')};
    document.head.append(script);
  }
  window.retroTVSlideChanged(root.closest('.slide').classList.contains('active'));
})();
