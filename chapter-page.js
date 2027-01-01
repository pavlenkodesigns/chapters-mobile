/* Rozdily: скрипт сторінки розділу (новий вигляд, 2.22.0). Один і той самий у застосунку, за посиланням, у файлі розділу й у програмі на комп’ютері.
   Розділи, складені раніше (надіслані посилання, програма на комп’ютері до 3.21), він сам доводить до нового вигляду.
   window.chapterNeed(el, twin) — дати файл тому, хто його ще не має; twin — це саме відео, відкрите на весь екран: файл потрібен йому.
   window.chapterHost — що вміє вікно навколо сторінки: { close, share, more: [[назва, дія, небезпечна]], home, big(el) — більше фото }
   Між позначками «parts» — спільне зі стрічкою записів (parts.js): правити там, а тоді запустити tests/phone/sync_chapter_page.py */
/*parts>*/
/* Rozdily: спільні частини «Хронології», сторінки розділу й вікна програми на комп’ютері (2.26.0): відео без плеєра браузера (video)
   і довгий текст, що тане (fold). Правити лише тут, а тоді запустити tests/phone/sync_chapter_page.py: він кладе цей самий код на початок
   chapter-page.js (розділ у файлі й за посиланням працює сам, без інших файлів) і в програму на комп’ютері. Вигляд — parts.css */
window.CSParts=(()=>{
const D=document,clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),lerp=(a,b,k)=>a+(b-a)*k,smooth=k=>k*k*(3-2*k),calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const el=(tag,cls,html)=>{const n=D.createElement(tag);if(cls)n.className=cls;if(html)n.innerHTML=html;return n},svg=p=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+p+'</svg>';
const PLAY=svg('<path d="M8 5.140v14l11-7-11-7z"/>'),DOWN=svg('<path d="m5 9 7 7 7-7"/>');
// час дотику беремо в самого дотику: телефон на мить задумався — подвійний дотик однаково визначиться правильно
const when=e=>{const t=performance.now();return e.timeStamp>0&&Math.abs(t-e.timeStamp)<1500?e.timeStamp:t};
const start=v=>{try{const p=v.play();if(p&&p.catch)p.catch(()=>{})}catch(_){}};

/* ---------- риска відео: тягнемо — перемотуємо. m() — саме відео, line() — де риска зараз: [лівий край, довжина] ---------- */
function slide(n,m,line,paint){
 let drag=false;const seek=x=>{const v=m(),du=v&&v.duration;if(!(du>0)||!isFinite(du))return;const[a,w]=line();v.currentTime=clamp((x-a)/(w||1))*du;paint()};
 n.addEventListener('pointerdown',e=>{if(e.button)return;drag=true;try{n.setPointerCapture(e.pointerId)}catch(_){}seek(e.clientX)});n.addEventListener('pointermove',e=>{if(drag)seek(e.clientX)});
 ['pointerup','pointercancel'].forEach(t=>n.addEventListener(t,()=>{drag=false}));n.addEventListener('touchstart',e=>e.stopPropagation(),{passive:true});
}

/* ---------- відео ----------
   Торкнулися — грає, ще раз — пауза. Унизу лише прозора риска: вона з’являється, коли відео заграло, і її можна тягнути.
   Двічі — на весь екран. Росте сам цей плеєр, тож відео не переривається і вдруге не завантажується; свайп угору чи вниз (або знову два дотики)
   повертає його на місце. Мишкою — справжній повний екран комп’ютера, вихід — Esc або подвійне натискання.
   box — рамка рівно за кадром: --r — ширина, поділена на висоту. Фото обкладинки й саме відео лежать у frame.
   o: { go(v) — запустити відео, яке стоїть (v — null, поки файлу немає), play(v) — відео заграло, line, full — false, коли риски чи повного екрана не треба,
        paint(частка), after() — повернулося з повного екрана }. open(true) — на весь екран із меню програми на комп’ютері */
let one=null,wake=[];
function video(box,o={}){
 const f=el('div','vf'),badge=el('span','vb',PLAY),line=o.line===false?null:el('span','vl','<i></i>'),go=o.go||start;
 box.classList.add('vw');box.tabIndex=0;box.setAttribute('role','button');box.setAttribute('aria-label','Відео');box.append(f,badge);if(line)box.append(line);
 let v=null,raf=0,F=null,g=null,mouse=false,last=null,later=0,rest=0;
 const shape=(w,h)=>{if(w>0&&h>0){box.style.setProperty('--r',(w/h).toFixed(4));if(F&&!F.real)resize()}};
 const paint=()=>{const du=v?v.duration:0,p=du>0&&isFinite(du)?Math.min(1,(v.currentTime||0)/du):0;box.style.setProperty('--p',p.toFixed(4));if(o.paint)o.paint(p)};
 const loop=()=>{paint();raf=!v||v.paused?0:requestAnimationFrame(loop)};
 // відео стало на своє місце (у стрічці — коли завантажилося)
 function see(m){
  v=m;if(!m)return;m.controls=false;m.removeAttribute('controls');m.tabIndex=-1;const on=(n,fn)=>m.addEventListener(n,()=>{if(v===m)fn()}),fit=()=>shape(m.videoWidth,m.videoHeight);
  const going=()=>{box.classList.add('on','st');if(!raf)raf=requestAnimationFrame(loop)};
  on('loadedmetadata',fit);if(m.readyState>0)fit();on('play',()=>{if(o.play)o.play(m);going()});on('pause',()=>{box.classList.remove('on');paint()});
  on('ended',()=>{box.classList.remove('on','st');try{m.currentTime=0}catch(_){}paint()});['timeupdate','seeked','durationchange'].forEach(n=>on(n,paint));
  if(!m.paused)going();paint();
 }
 const toggle=()=>{if(v&&!v.paused)v.pause();else go(v)};
 // перший дотик вмикає відео одразу (iPhone дозволяє звук лише в самому дотику), а пауза чекає чверть секунди: раптом це перший із двох
 function press(x,y,t){
  const a=last,two=o.full!==false&&a&&t-a.t<(mouse?430:320)&&Math.hypot(x-a.x,y-a.y)<48;clearTimeout(later);
  if(two){last=null;if(a.was&&v&&v.paused)start(v);if(F)shut();else open();return}
  const was=!!v&&!v.paused;last={t,x,y,was};if(!was)go(v);else if(o.full===false)v.pause();else later=setTimeout(()=>v.pause(),240);
 }
 box.addEventListener('pointerdown',e=>{mouse=e.pointerType==='mouse'},true);
 box.addEventListener('click',e=>{if(e.target.closest('a,button')||line&&line.contains(e.target))return;e.stopPropagation();if(!F||F.real||mouse)press(e.clientX,e.clientY,when(e))});
 box.addEventListener('keydown',e=>{if(e.target===box&&!F&&(e.key==='Enter'||e.key===' ')){e.preventDefault();toggle()}});
 if(line)slide(line,()=>v,()=>{const b=line.getBoundingClientRect(),a=F?20:14;return[b.left+a,b.width-2*a]},paint);

 /* на весь екран. hold — порожнє місце, яке лишається на сторінці. Плеєр стає в найвищий шар браузера (popover), тож його ніщо не обрізає.
    p — де він зараз: зсув від середини екрана x, y, розмір w, h, скруглення r і наскільки темне тло f */
 const P=['x','y','w','h','r','f'],ratio=()=>{const i=f.querySelector('img');return v&&v.videoWidth?v.videoWidth/v.videoHeight:i&&i.naturalWidth?i.naturalWidth/i.naturalHeight:parseFloat(box.style.getPropertyValue('--r'))||16/9};
 const home=()=>{const b=F.hold.getBoundingClientRect(),a=ratio(),w=F.whole?Math.min(b.width,b.height*a):b.width;return{x:b.left+b.width/2-F.W/2,y:b.top+b.height/2-F.H/2,w,h:F.whole?w/a:b.height,r:F.r,f:0}};
 const wide=()=>({x:0,y:0,w:F.w,h:F.h,r:0,f:1});
 function size(){const W=box.clientWidth,H=box.clientHeight,a=ratio(),w=Math.min(W,H*a),h=w/a,s=f.style;Object.assign(F,{W,H,w,h});s.left=(W-w)/2+'px';s.top=(H-h)/2+'px';s.width=w+'px';s.height=h+'px'}
 function put(){
  const p=F.p,k=Math.max(p.w/F.w,p.h/F.h),ix=(F.w-p.w/k)/2,iy=(F.h-p.h/k)/2;f.style.transform='translate3d('+p.x.toFixed(2)+'px,'+p.y.toFixed(2)+'px,0) scale('+k.toFixed(5)+')';
  f.style.clipPath=p.r<.3&&ix<.6&&iy<.6?'':'inset('+iy.toFixed(2)+'px '+ix.toFixed(2)+'px round '+(Math.max(0,p.r)/k).toFixed(2)+'px)';F.back.style.opacity=clamp(p.f).toFixed(3);
 }
 function aim(to,speed,k,c,then){
  for(const q of P)F.v[q]=speed&&speed[q]||0;Object.assign(F,{to,k,c,then,was:0});cancelAnimationFrame(F.raf);clearTimeout(F.late);if(calm()){F.p=to;put();return then()}
  F.raf=requestAnimationFrame(step);F.late=setTimeout(()=>{cancelAnimationFrame(F.raf);F.p=F.to;put();then()},1600);  // застосунок згорнули посеред руху: доходимо до кінця
 }
 function step(now){
  const dt=F.was?Math.min(.034,(now-F.was)/1000):1/60,n=Math.ceil(dt/.004),h=dt/n;let live=false;F.was=now;
  for(const q of P){const to=F.to[q],e=q==='f'?.004:.3;let a=F.p[q],s=F.v[q];for(let i=0;i<n;i++){s+=(F.k*(to-a)-F.c*s)*h;a+=s*h}if(Math.abs(to-a)<e&&Math.abs(s)<e*40){a=to;s=0}else live=true;F.p[q]=a;F.v[q]=s}
  put();if(live)F.raf=requestAnimationFrame(step);else{clearTimeout(F.late);F.then()}
 }
 const still=()=>{box.classList.remove('vmove')};
 // порожнє місце такого самого розміру: поки відео на весь екран, сторінка під ним не зсувається
 function place(){
  const h=el('i','vh'),b=box.getBoundingClientRect(),c=getComputedStyle(box),s=h.style;s.width=b.width+'px';s.height=b.height+'px';s.margin=c.margin;
  if(c.position==='absolute'){s.position='absolute';s.left=box.offsetLeft+'px';s.top=box.offsetTop+'px';s.margin=0}box.before(h);return h;
 }
 function open(pc){
  if(F||o.full===false)return;if((mouse||pc===true)&&box.requestFullscreen&&D.fullscreenEnabled!==false)return real();
  if(!box.showPopover&&v&&v.webkitEnterFullscreen)try{v.webkitEnterFullscreen();return}catch(_){}  // старий iPhone: там є лише його власний повний екран
  const pic=f.querySelector('video,img'),r=parseFloat(getComputedStyle(box).borderTopLeftRadius)||0;if(one)one.quit();
  F={hold:place(),back:el('i','vk'),r,whole:!!pic&&getComputedStyle(pic).objectFit==='contain',v:{},p:{}};box.prepend(F.back);box.classList.add('vfull','vmove');if(box.showPopover)try{box.setAttribute('popover','manual');box.showPopover()}catch(_){}
  one=me;size();F.p=home();put();hear(true);aim(wide(),null,230,28.5,still);
 }
 function shut(speed){
  if(!F||F.out)return;if(F.real){D.exitFullscreen().catch(()=>{});return}
  F.out=true;g=null;clearTimeout(rest);box.classList.add('vmove');const b=F.hold.getBoundingClientRect(),gone=!F.hold.isConnected||!b.width||b.bottom<0||b.top>F.H||b.right<0||b.left>F.W;  // на сторінці його вже не видно
  aim(gone?{x:F.p.x,y:F.p.y<0?-F.H:F.H,w:F.w*.8,h:F.h*.8,r:28,f:0}:home(),speed,250,29,quit);
 }
 function quit(){
  if(!F)return;const{hold,back}=F;cancelAnimationFrame(F.raf);clearTimeout(F.late);clearTimeout(rest);if(F.real){if(D.fullscreenElement===box)D.exitFullscreen().catch(()=>{});hold.remove()}
  else{hear(false);for(const q of['left','top','width','height','transform','clipPath'])f.style[q]='';if(box.hasAttribute('popover')){try{box.hidePopover()}catch(_){}box.removeAttribute('popover')}back.remove();hold.remove()}
  F=null;g=null;box.classList.remove('vfull','vmove','vreal','vrest');if(one===me){one=null;wake.splice(0).forEach(r=>r())}if(o.after)o.after();
 }
 // справжній повний екран комп’ютера; курсор, який не рухається, за дві секунди ховається
 function real(){
  if(one)one.quit();F={real:true,hold:place()};one=me;box.classList.add('vfull','vreal');box.requestFullscreen().then(()=>{if(F&&F.real)stir()},()=>{quit();mouse=false;open();mouse=true});
 }
 const stir=()=>{box.classList.remove('vrest');clearTimeout(rest);if(F&&F.real)rest=setTimeout(()=>box.classList.add('vrest'),2000)};
 box.addEventListener('mousemove',()=>{if(F&&F.real)stir()});
 D.addEventListener('fullscreenchange',()=>{if(F&&F.real&&D.fullscreenElement!==box)quit()});

 /* пальці на весь екран: дотик — пауза, два — назад, свайп угору чи вниз веде відео за пальцем і закриває. До сторінки під ним дотики не доходять */
 const mine=e=>[...e.touches].find(t=>g&&t.identifier===g.id),eat=e=>{e.stopPropagation();if(e.cancelable)e.preventDefault()},onLine=e=>line&&line.contains(e.target);
 const T={
  touchstart(e){if(onLine(e)&&!g)return e.stopPropagation();eat(e);if(!F||F.out)return;if(e.touches.length>1){if(g&&g.m==='wait')g=null;return}const t=e.touches[0],n=when(e);g={id:t.identifier,x:t.clientX,y:t.clientY,t:n,m:'wait',tr:[[t.clientX,t.clientY,n]]}},
  touchmove(e){
   if(onLine(e)&&!g)return e.stopPropagation();eat(e);const t=mine(e);if(!t||!F||F.out)return;let dx=t.clientX-g.x,dy=t.clientY-g.y;g.tr.push([t.clientX,t.clientY,when(e)]);if(g.tr.length>12)g.tr.shift();
   if(g.m==='wait'){if(Math.hypot(dx,dy)<8)return;last=null;g.m=Math.abs(dy)>=Math.abs(dx)?'drop':'side';g.x=t.clientX;g.y=t.clientY;dx=dy=0;if(g.m==='drop'){cancelAnimationFrame(F.raf);clearTimeout(F.late);box.classList.add('vmove')}}
   if(g.m!=='drop')return;const a=Math.abs(dy),s=1-.24*smooth(clamp(a/(F.H*.6)));F.p={x:dx*.6,y:dy,w:F.w*s,h:F.h*s,r:30*clamp(a/60),f:1-.92*clamp(a/(F.H*.42))};put();
  },
  touchend(e){
   if(onLine(e)&&!g)return e.stopPropagation();eat(e);if(!g||mine(e))return;const k=g,n=when(e);g=null;if(!F||F.out)return;if(k.m==='wait'){if(n-k.t<350)press(k.x,k.y,n);return}if(k.m!=='drop')return;
   const b=k.tr[k.tr.length-1],a=k.tr.find(q=>b[2]-q[2]<90)||b,d=b[2]-a[2],on=d>=8&&n-b[2]<70,x=on?(b[0]-a[0])/d*1000:0,y=on?(b[1]-a[1])/d*1000:0,w=y*Math.sign(F.p.y),far=Math.abs(F.p.y);
   if(e.type!=='touchcancel'&&(far>100&&w>-250||w>480&&far>16))shut({x:clamp(x,-1800,1800),y:clamp(y,-1800,1800)});else aim(wide(),null,240,29,still);
  }
 };T.touchcancel=T.touchend;
 const keys=e=>{if(!F||F.real)return;if(e.key==='Escape')shut();else if(e.key===' '||e.key==='Enter')toggle();else return;e.preventDefault();e.stopPropagation()},resize=()=>{if(!F||F.real||!F.p)return;if(F.out)return quit();size();F.p=wide();cancelAnimationFrame(F.raf);clearTimeout(F.late);put();still()};
 const hear=on=>{const w=on?'addEventListener':'removeEventListener';for(const n in T)box[w](n,T[n],{passive:false});window[w]('keydown',keys,true);window[w]('resize',resize)};
 const me={box,frame:f,badge,line,see,shape,toggle,press,open,shut,quit,full:()=>!!F,get v(){return v}};
 return me;
}

/* ---------- обкладинка відео YouTube (2.27.0) ----------
   У розмітці стоїть hqdefault: вона є в кожного відео, але невелика. Чіткішу ставимо, коли вона справді існує: замість відсутньої YouTube дає сірий
   квадратик завширшки 120 точок. У вертикального відео (Shorts) своя, oar2. Саму картинку ніде не зберігаємо */
async function cover(a){
 const img=a.querySelector('img');if(!img||a._sharp)return;a._sharp=true;
 const bare=()=>{img.style.opacity=img.naturalWidth?'':0};img.addEventListener('load',bare);img.addEventListener('error',bare);if(img.complete)bare();  // без інтернету — просто темна плашка з ▶
 for(const n of a.closest('.tall')?['oar2','maxresdefault']:['maxresdefault','hq720','sddefault']){
  const m=new Image();m.crossOrigin='anonymous';m.src='https://i.ytimg.com/vi/'+a.dataset.yt+'/'+n+'.jpg';try{await m.decode()}catch(_){continue}
  if(m.naturalWidth>120&&(n!=='oar2'||m.naturalHeight>m.naturalWidth)){img.src=m.src;return}
 }
}

/* ---------- довгий текст ----------
   Видно кілька рядків, далі текст тане. Обривається в кінці речення поруч із цим місцем, найкраще — в кінці абзацу. cut — де саме (null — текст короткий),
   fold — згорнути. o: { seen — скільки символів видно, long — коротші тексти не згортаємо (хіба що вони вищі за tall рядків), rows — найбільше рядків;
   u — одиниця розміру в точках екрана, floor() — де закінчується верхній ряд над сторінкою, open — одразу розгорнутий, grown() — картка змінила висоту } */
const SEEN=400,LONG=640,ROWS=15,TALL=24;
function cut(txt,o={}){
 const seen=o.seen||SEEN,w=D.createTreeWalker(txt,NodeFilter.SHOW_TEXT),list=[];let s='';while(w.nextNode()){list.push([s.length,w.currentNode]);s+=w.currentNode.data}
 const line=parseFloat(getComputedStyle(txt).lineHeight),all=Math.round(txt.scrollHeight/line);if(!line||!s||s.length<(o.long||LONG)&&all<(o.tall||TALL))return null;
 const top=txt.getBoundingClientRect().top,r=D.createRange();
 const row=e=>{while(e>1&&/\s/.test(s[e-1]))e--;let k=list.length-1;while(k>0&&list[k][0]>e-1)k--;const[a,n]=list[k];r.setStart(n,e-1-a);r.setEnd(n,e-a);return Math.round((r.getBoundingClientRect().bottom-top)/line)};
 const far=e=>Math.abs(e-seen)-(/^\s*\n/.test(s.slice(e,e+40))?45:0),near=[...s.slice(0,seen+100).matchAll(/[.!?…]+[»")]*(?=\s|$)/g)].map(m=>m.index+m[0].length).filter(e=>e>seen-110);
 const at=near.length?near.reduce((a,b)=>far(b)<far(a)?b:a):Math.min(seen,s.length),n=clamp(row(at),1,o.rows||ROWS);return all-n<5?null:{n,y:Math.ceil(n*line),line,all};
}
// сторінка, яка гортається під текстом: сама сторінка або вікно поверх неї (майстер розділу)
function road(n){for(let p=n.parentElement;p&&p!==D.body;p=p.parentElement){const c=getComputedStyle(p).overflowY;if((c==='auto'||c==='scroll')&&p.scrollHeight>p.clientHeight)return{y:()=>p.scrollTop,to:y=>{p.scrollTop=y}}}return{y:()=>scrollY,to:y=>scrollTo({top:y,behavior:'instant'})}}
function fold(box,txt,c,o={}){
 const U=o.u||1,peek=c.line*(o.peek||3.2),shut=c.y+peek,b=el('button','more','<span></span>'+DOWN);b.type='button';
 box.classList.add('fold');txt.classList.add('ftx');txt.style.setProperty('--pk',peek+'px');txt.after(b);let k=0,raf=0;  // 0 — згорнутий, 1 — розгорнутий
 const put=(v,full)=>{k=v;const h=lerp(shut,full,v);txt.style.height=v===1?'':h+'px';txt.classList.toggle('dim',v<1);txt.style.setProperty('--m',smooth(clamp((v-.55)/.45)).toFixed(3));b.style.marginTop=lerp(-24,2,v)*U+'px';if(o.grown)o.grown()};
 const say=x=>{box.classList.toggle('open',x);b.setAttribute('aria-expanded',x);b.firstChild.textContent=x?'Згорнути':'Читати далі'};
 function turn(){
  const op=!box.classList.contains('open'),a=k,z=op?1:0,full=txt.scrollHeight,dif=full-shut+32*U,way=road(box);say(op);cancelAnimationFrame(raf);if(o.stop)o.stop();
  // згортаємо знизу: те, що під текстом, лишається на своєму місці екрана, а початок тексту повертається до читача
  const y0=way.y(),above=box.getBoundingClientRect().top,floor=o.floor?o.floor():0,back=op||above>=floor?0:b.getBoundingClientRect().top<innerHeight?dif*a:Math.min(dif*a,floor-above);
  if(calm()){put(z,full);if(back)way.to(y0-back);return}
  // розгортаючись, місце, де текст тане, їде вниз із видимою швидкістю; коли воно за краєм екрана, решта стає одразу
  const seen=op?clamp((innerHeight-b.getBoundingClientRect().top+60*U)/dif,.05,1):1,T=op?clamp(300+dif*seen*.75,420,760):clamp(440+dif*.16,480,720);let t=0,was=0;
  const go=now=>{t+=was?Math.min(34,now-was):0;was=now;const q=clamp(t/T),e=op?(q<1?(1-Math.pow(1-q,1.9))*smooth(clamp(q*1.3+.12))*seen:1):smooth(q);put(lerp(a,z,e),full);if(back)way.to(y0-back*e);if(q<1)raf=requestAnimationFrame(go)};
  raf=requestAnimationFrame(go);
 }
 b.onclick=e=>{e.stopPropagation();turn()};txt.onclick=e=>{if(!e.target.closest('a')&&!String(getSelection())){e.stopPropagation();turn()}};say(!!o.open);put(o.open?1:0,txt.scrollHeight);
 return{box,txt,b,turn,off(){cancelAnimationFrame(raf);b.remove();box.classList.remove('fold','open');txt.classList.remove('ftx','dim');txt.style.height='';txt.onclick=null}};
}
/* тексти стрічки: картки з’являються по кілька й не завжди одразу видно. Міряємо, щойно текст став на екран і коли змінилася його ширина: усі разом, ще до того,
   як браузер їх намалює. box — картка тексту: усе, що в ній є, крім уже готової внутрішньої рамки, стає цією рамкою */
const FEED={seen:250,long:420,rows:8,tall:13,peek:2.6},waits=new Map();
function measure(list){
 const now=list.filter(m=>m.box.isConnected&&m.box.clientWidth&&m.box.clientWidth!==m.w);now.forEach(m=>{m.w=m.box.clientWidth;if(m.f){m.was=m.box.classList.contains('open');m.f.off();m.f=null}});
 const cuts=now.map(m=>cut(m.txt,m.o));now.forEach((m,i)=>{if(cuts[i])m.f=fold(m.box,m.txt,cuts[i],Object.assign({},m.o,{open:m.was}))});return now;
}
const eye=window.ResizeObserver?new ResizeObserver(es=>{const l=es.map(e=>waits.get(e.target)).filter(m=>m&&m.box.clientWidth&&m.box.clientWidth!==m.w);if(!l.length)return;l.forEach(m=>eye.unobserve(m.box));measure(l);requestAnimationFrame(()=>l.forEach(m=>{if(m.box.isConnected)eye.observe(m.box)}))}):null;
// now — виміряти одразу (картка вже на сторінці)
function tuck(box,o={}){
 const txt=el('div');txt.append(...box.childNodes);box.append(txt);const m={box,txt,o:Object.assign({},FEED,o),w:0,f:null,was:false};waits.set(box,m);if(waits.size>400)for(const[b]of waits)if(!b.isConnected&&b!==box&&waits.size>200){waits.delete(b);if(eye)eye.unobserve(b)}if(eye)eye.observe(box);else requestAnimationFrame(()=>measure([m]));
 return m;
}
return{video,slide,cover,cut,fold,tuck,measure,PLAY,full:()=>!!one,quit(){if(one)one.quit()},shut(){if(one)one.shut()},idle:()=>one?new Promise(r=>wake.push(r)):Promise.resolve()};
})();
/*<parts*/
function chapterInit(){
const D=document,R=D.documentElement,$=(s,e)=>(e||D).querySelector(s),$$=(s,e)=>[...(e||D).querySelectorAll(s)],need=window.chapterNeed,host=window.chapterHost||{},P=window.CSParts;
const HOME='https://pavlenkodesigns.github.io/chapters-mobile/',calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),lerp=(a,b,k)=>a+(b-a)*k,smooth=k=>k*k*(3-2*k),mod=(a,n)=>((a%n)+n)%n;
const make=(tag,cls,html)=>{const n=D.createElement(tag);if(cls)n.className=cls;if(html)n.innerHTML=html;return n};
// час дотику беремо в самого дотику: телефон на мить задумався — швидкість пальця й подвійний дотик однаково визначаться правильно
const when=e=>{const t=performance.now();return e.timeStamp>0&&Math.abs(t-e.timeStamp)<1500?e.timeStamp:t};
const place=e=>{const a=e.getBoundingClientRect();return{x:a.left,y:a.top,w:a.width,h:a.height}};
const ICON={x:'<path d="M6 6l12 12M18 6 6 18"/>',share:'<path d="M12 15V3.500M7.500 7.500 12 3l4.500 4.500M6 11.500H5A1.500 1.500 0 0 0 3.500 13v6.500A1.500 1.500 0 0 0 5 21h14a1.500 1.500 0 0 0 1.500-1.500V13a1.500 1.500 0 0 0-1.500-1.500h-1"/>',
dots:'<circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/>',down:'<path d="m5 9 7 7 7-7"/>',up:'<path d="M12 20V4.500M5 11.500l7-7 7 7"/>',go:'<path d="M7 17 17 7M8.500 7H17v8.500"/>',
link:'<path d="M10 13.500a4.200 4.200 0 0 0 6.100.300l3-3a4.200 4.200 0 0 0-6-6l-1.400 1.400M14 10.500a4.200 4.200 0 0 0-6.100-.300l-3 3a4.200 4.200 0 0 0 6 6l1.400-1.400"/>',left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',
play:'<path d="M8 5.140v14l11-7-11-7z"/>',doc:'<path d="M13.500 3H7.500A1.500 1.500 0 0 0 6 4.500v15A1.500 1.500 0 0 0 7.500 21h9a1.500 1.500 0 0 0 1.500-1.500V7.500zM13.500 3v4.500H18"/>',pause:'<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>',grow:'<path d="M14.500 4H20v5.500M20 4l-6.500 6.500M9.500 20H4v-5.500M4 20l6.500-6.500"/>',
tube:'<path d="M21.600 7.200a2.500 2.500 0 0 0-1.760-1.770C18.250 5 12 5 12 5s-6.250 0-7.840.430A2.500 2.500 0 0 0 2.400 7.200 26 26 0 0 0 2 12a26 26 0 0 0 .400 4.800 2.500 2.500 0 0 0 1.760 1.770C5.750 19 12 19 12 19s6.250 0 7.840-.430a2.500 2.500 0 0 0 1.760-1.770A26 26 0 0 0 22 12a26 26 0 0 0-.400-4.800zM10 15V9l5.200 3z"/>'};
const svg=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+ICON[k]+'</svg>',btn=(cls,label,k)=>'<button type="button" class="'+cls+'" aria-label="'+label+'">'+svg(k)+'</button>';
R.classList.add('js');

/* ---------- розміри: U — одиниця макета в точках екрана, SAT — висота смуги з годинником ---------- */
let U=1,SAT=0;const probe=make('i','sat'),wide=()=>innerWidth>640;D.body.append(probe);
function measure(){U=wide()?1.16:(R.clientWidth||390)/390;R.style.setProperty('--u',U+'px');SAT=probe.offsetHeight}
measure();

/* ---------- обкладинка ---------- */
const hero=$('.hero'),isPic=()=>!!hero&&hero.classList.contains('img');
if(hero&&!$('.cpic',hero))hero.insertAdjacentHTML('afterbegin','<div class="cpic"><i class="cveil"></i></div><i class="cfrost"></i>');
// слова завжди вміщаються: довга назва стає дрібнішою, а не вилазить під кнопки
function fitCover(){
 const t=hero&&$('.in',hero),h1=t&&$('h1',t),k=hero?hero.offsetWidth/390:0;if(!h1||!k)return;
 const sat=wide()?0:SAT,room=488*k+Math.max(0,sat-59*k)-sat-90*k;let a=24,b=46;h1.style.overflowWrap='normal';
 while(a<b){const h=a+b+1>>1;hero.style.setProperty('--h',h);if(t.offsetHeight-24*k<=room&&h1.offsetHeight<=h*k*3.27&&h1.scrollWidth<=h1.offsetWidth+1)a=h;else b=h-1}
 h1.style.overflowWrap='';hero.style.setProperty('--h',a);hero.style.setProperty('--tx',clamp(t.offsetHeight/hero.offsetHeight*100,23,80).toFixed(1)+'%');
}
// адреса фото обкладинки й частина, яку вибрала людина: x, y — де вона, 0…1; z — у скільки разів наближено
const coverUrl=()=>{const m=/url\((["']?)(.+?)\1\)/.exec(hero.style.backgroundImage||'');return m?m[2]:''};
const spot=()=>{const s=hero.style,p=(s.backgroundPosition||'').split(' ').map(parseFloat),n=v=>isFinite(v)?v/100:.5;return{x:n(p[0]),y:n(p[1]),z:parseFloat(s.getPropertyValue('--z'))||1}};
// що світліше фото під словами й кнопками, то щільніша тінь під ними: на снігу все читається, а темні фото зайвий раз не темнішають
let mini={u:'',p:null},shadeT=0;
function small(u){
 if(mini.u!==u){const im=new Image();let s=u;if(/^https:\/\/lh\d/.test(u)){im.crossOrigin='anonymous';s=u.replace(/=[a-z0-9-]+$/i,'=s96')}im.src=s;mini={u,p:im.decode().then(()=>im,()=>null)}}
 return mini.p;
}
async function shade(){
 shadeT=0;const u=isPic()&&coverUrl();if(!u)return;const im=await small(u);if(!im||!hero.isConnected||coverUrl()!==u)return;
 try{const c=make('canvas');c.width=40;c.height=32;const g=c.getContext('2d',{willReadFrequently:true}),p=spot(),r=im.naturalWidth/im.naturalHeight/.8,w=Math.max(1,r)*p.z*40,h=Math.max(1,1/r)*p.z*32;
  g.drawImage(im,(40-w)*p.x,(32-h)*p.y,w,h);const d=g.getImageData(0,0,40,32).data,tx=parseFloat(hero.style.getPropertyValue('--tx'))||28;
  const light=(a,b)=>{const l=[];for(let i=a*160;i<b*160;i+=4)l.push(d[i]*.3+d[i+1]*.59+d[i+2]*.11);return clamp((l.sort((x,y)=>x-y)[Math.floor(l.length*.8)]-110)/110)};
  const top=light(0,6),s=[0,0,0];hero.style.setProperty('--vk',light(Math.floor(32*(1-tx/100)),31).toFixed(3));hero.style.setProperty('--vt',top.toFixed(3));
  for(let i=0;i<320;i+=4)for(let j=0;j<3;j++)s[j]+=d[i+j]/80*(.8-.14*top);R.style.setProperty('--over','rgb('+s.map(Math.round)+')');  // колір над обкладинкою, коли сторінку тягнуть униз
 }catch(_){}
}
const shadeSoon=()=>{if(!shadeT)shadeT=setTimeout(shade,60)};
let seenBg='';
if(hero)new MutationObserver(()=>{const k=hero.className+hero.style.backgroundImage.length+hero.style.backgroundImage.slice(-80)+hero.style.backgroundPosition+hero.style.getPropertyValue('--z');if(k!==seenBg){seenBg=k;look();shadeSoon()}}).observe(hero,{attributes:true,attributeFilter:['style','class']});

/* ---------- плавна поїздка сторінкою ---------- */
let ride=0;const goTo=y=>scrollTo({top:y,behavior:'instant'}),end=()=>Math.max(0,R.scrollHeight-innerHeight),stopRide=()=>{cancelAnimationFrame(ride);ride=0};
function glide(to,ms){
 stopRide();const a=scrollY,d=clamp(to,0,end())-a;if(Math.abs(d)<2)return;if(calm){goTo(a+d);return}
 const T=ms||clamp(460+Math.abs(d)*.14,500,1150),c=.4;let t=0,was=0;
 const step=now=>{t+=was?Math.min(34,now-was):0;was=now;const k=clamp(t/T);goTo(a+d*(k<c?k**3/c**2:1-(1-k)**3/(1-c)**2));ride=k<1?requestAnimationFrame(step):0};
 ride=requestAnimationFrame(step);
}
['touchstart','wheel','pointerdown'].forEach(t=>addEventListener(t,stopRide,{passive:true}));

/* ---------- кінець розділу: «На початок» і посилання на Rozdily ---------- */
const foot=$('footer');
if(foot){
 if(!$('.up',foot))foot.innerHTML='<a class="gl up" href="#top">'+svg('up')+'На початок</a><p>Створено в <a class="home">Rozdily</a></p>';
 const up=$('.up',foot),home=$('.home',foot);
 up.onclick=e=>{e.preventDefault();glide(0,clamp(700+scrollY*.06,750,1200))};
 if(home){home.href=HOME;home.target='_blank';home.rel='noopener';if(host.home)home.onclick=e=>{e.preventDefault();host.home()}}
}

/* ---------- посилання: рядок із мініатюрою. У розділах, складених раніше, вони стояли словами всередині публікації ---------- */
$$('.plinks').forEach(p=>{
 const post=p.closest('.post'),box=make('div','lks');
 $$('a',p).forEach(a=>{const b=$('b',a),s=$('span',a),n=make('a','lk','<em>'+svg('link')+'</em><span><b></b><small></small></span>'+svg('go'));n.href=a.getAttribute('href');n.target='_blank';n.rel='noopener noreferrer';$('b',n).textContent=b?b.textContent:'';$('small',n).textContent=s?s.textContent.replace(/^www\./,''):'';box.append(n)});
 p.remove();if(!post)return;post.after(box);if(!post.childElementCount)post.remove();
});

/* ---------- документи. Картка PDF відкриває файл на весь екран над розділом: застосунок і сторінка за посиланням дають для цього
   window.chapterDoc(картка, { rect, lift, back, pic, ratio, pages }). У файлі розділу сам документ лежить у посиланні картки.
   У розділах, складених раніше, документи стояли словами зі скріпкою: робимо з них такі самі рядки, як посилання ---------- */
$$('.fileitem').forEach(f=>{
 const a=$('a',f),t=(a||f).textContent.replace(/^[^\p{L}\p{N}]+/u,'').trim(),x=/\.([a-z\d]{1,5})$/i.exec(t),n=make(a?'a':'div','lk','<em>'+svg('doc')+'</em><span><b></b><small></small></span>'+(a?svg('go'):'')),post=f.closest('.post');
 $('b',n).textContent=(x?t.slice(0,x.index):t).replace(/_+/g,' ')||'Документ';$('small',n).textContent=x?x[1].toUpperCase():'Файл';if(a){n.href=a.getAttribute('href');for(const k of ['download','target'])if(a.hasAttribute(k))n.setAttribute(k,a.getAttribute(k))}
 const at=post||f,near=post?post.nextElementSibling:f.previousElementSibling;let box=near&&near.matches('.docs.old')?near:null;if(!box){box=make('div','docs old'+(post?' in':''));at.after(box)}box.append(n);f.remove();if(post&&!post.childElementCount)post.remove();
});
// один запис — одна плашка (2.26.0). У розділах, складених раніше, посилання й документи лежали поряд зі своїми словами, кожне на власній
if(!$('main.one'))$$('main .docs.in,main .lks').forEach(n=>{const p=n.previousElementSibling;if(p&&p.matches('.post,.note,.zam,.vid,.vid-c,.audio,.docs'))p.append(n)});
$$('main .docs:not(.in)').forEach(d=>{if($('figcaption,.lks,.yb',d))d.classList.add('pl')});
$$('.pdf').forEach(c=>c.onclick=e=>{
 const s=$('.sheet',c),m=$('img[src]',s),u=c.getAttribute('href')||'';
 if(c.dataset.doc&&window.chapterDoc){e.preventDefault();window.chapterDoc(c,{rect:()=>Object.assign(place(s),{r:11*U}),lift:on=>{s.style.visibility=on?'hidden':''},back:()=>c.focus({preventScroll:true}),pic:m?m.src:'',ratio:m&&m.naturalWidth?m.naturalHeight/m.naturalWidth:0,pages:parseInt(($('small',c)||c).textContent.replace(/^\D+/,''))||0})}
 else if(c._save)c._save=false;  // нової вкладки браузер не дав: файл завантажується
 else if(c._url||/^data:application\/pdf;base64,/.test(u)){
  e.preventDefault();if(!c._url){const b=atob(u.slice(28)),q=new Uint8Array(b.length);for(let i=0;i<q.length;i++)q[i]=b.charCodeAt(i);c._url=URL.createObjectURL(new Blob([q],{type:'application/pdf'}))}
  if(!window.open(c._url)){c.href=c._url;c._save=true;c.click()}
 }
});

// у розділах, складених раніше, пропорції окремого фото записані лише в самому розмірі кадру
$$('.zam img,.pone img,.vid img').forEach(m=>{if(m.style.getPropertyValue('--ar'))return;const a=/([\d.]+)\s*\/\s*([\d.]+)/.exec(m.style.aspectRatio||''),set=(w,h)=>{if(w>0&&h>0)m.style.setProperty('--ar',(w/h).toFixed(4))};if(a)set(+a[1],+a[2]);else if(m.naturalWidth)set(m.naturalWidth,m.naturalHeight);else m.addEventListener('load',()=>set(m.naturalWidth,m.naturalHeight),{once:true})});

/* ---------- матове скло (2.24.0) ----------
   Фото, що йдуть рядами підряд, лежать на одній плашці. За плашками — м’яке світло: дуже розмите фото, найближче до середини екрана. Малюємо його самі, на
   крихітному малюнку (як frost.js у «Хронології»), і воно лише лежить нерухомо за сторінкою. Яскравість завжди однакова, тож текст читається й над снігом */
$$('.day').forEach(d=>{let b=null;[...d.children].forEach(n=>{if(!n.matches('.gr')){b=null;return}if(!b){b=make('div','rows');n.before(b)}b.append(n)})});
const amb=make('div','amb'),veil=make('i','veil');let lamps=[],lampOn=0,glowKey='',glowT=0,glowFree=0,flat=null;
const isLight=()=>{const m=/rgba?\((\d+)/.exec(getComputedStyle(amb).backgroundColor);return !!m&&+m[1]>128},cv=(w,h)=>{const c=make('canvas');c.width=w;c.height=h;return c};
function drawGlow(im){
 const f=innerWidth>innerHeight,W=f?32:18,H=f?18:32,white=isLight(),aim=f?46:54;
 if(f!==flat){flat=f;amb.replaceChildren(...lamps=[cv(W*9,H*9),cv(W*9,H*9)])}
 let c=cv(W,H);const x=c.getContext('2d',{willReadFrequently:true});
 if(im){const w=im.naturalWidth,h=im.naturalHeight,k=Math.max(W/w,H/h);x.imageSmoothingQuality='high';x.drawImage(im,(W-w*k)/2,(H-h*k)/2,w*k,h*k)}
 else{x.fillStyle='#1c1d21';x.fillRect(0,0,W,H);[[W*.22,H*.1,W*.72,'#4d505a'],[W*.83,H*.69,W*.78,'#363942']].forEach(([a,b,r,s])=>{const g=x.createRadialGradient(a,b,0,a,b,r);g.addColorStop(0,s);g.addColorStop(1,'#1c1d2100');x.fillStyle=g;x.fillRect(0,0,W,H)})}
 const d=x.getImageData(0,0,W,H),p=d.data,q=new Float32Array(p.length),lum=i=>p[i]*.3+p[i+1]*.59+p[i+2]*.11;let sum=0;for(let i=0;i<p.length;i+=4)sum+=lum(i);sum/=W*H;
 const k=white?Math.min(1,30/Math.max(8,255-sum)):Math.min(1.7,aim/Math.max(8,sum)),cool=[34,40,56];
 for(let i=0;i<p.length;i+=4){const l=lum(i);for(let j=0;j<3;j++){const v=l+(p[i+j]-l)*(white?2.6:2);if(white)p[i+j]=255-Math.max(0,255-v)*k;else{const n=Math.max(0,v)*k;p[i+j]=n/(1+n/230)*.7+cool[j]*aim/54*.3}}}
 for(let n=0;n<2;n++){
  for(let y=0;y<H;y++)for(let a=0;a<W;a++)for(let j=0;j<3;j++){let s=0;for(let e=-2;e<3;e++)s+=p[(y*W+clamp(a+e,0,W-1))*4+j];q[(y*W+a)*4+j]=s/5}
  for(let y=0;y<H;y++)for(let a=0;a<W;a++)for(let j=0;j<3;j++){let s=0;for(let e=-2;e<3;e++)s+=q[(clamp(y+e,0,H-1)*W+a)*4+j];p[(y*W+a)*4+j]=s/5}
 }
 x.putImageData(d,0,0);[2,4].forEach(m=>{const n=cv(W*m,H*m),g=n.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(c,0,0,n.width,n.height);c=n});
 const old=lamps[lampOn],to=lamps[lampOn=1-lampOn],g=to.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(c,0,0,to.width,to.height);
 to.style.zIndex=2;old.style.zIndex=1;to.style.opacity=1;const done=()=>{if(lamps[lampOn]===to)old.style.opacity=0};if(to.animate)to.animate([{opacity:0},{opacity:1}],{duration:glowKey&&!calm?1500:600,easing:'ease-in-out'}).onfinish=done;else done();
}
// фото за посиланням лежать на іншому сайті: малюнок з них браузер віддає, лише коли попросити їх окремо, тож беремо зовсім маленьке (близько 3 КБ)
const asked=new Map(),ask=u=>{if(!asked.has(u)){const m=new Image();m.crossOrigin='anonymous';m.src=u.replace(/=[a-z0-9-]+$/i,'=s64');asked.set(u,m.decode().then(()=>m,()=>null))}return asked.get(u)};
async function glow(){
 glowT=0;const now=performance.now();if(now<glowFree)return glowSoon(glowFree-now);let im=null,far=innerHeight*1.5;
 $$('main img').forEach(m=>{if(!m.naturalWidth||m.closest('.lk,.pdf'))return;const r=m.getBoundingClientRect();if(r.width<60)return;const d=Math.abs((r.top+r.bottom)/2-innerHeight*.46)+Math.abs((r.left+r.right)/2-innerWidth/2)*.3;if(d<far){far=d;im=m}});
 const c=!im&&!glowKey&&isPic()?coverUrl():'',u=im?im.currentSrc||im.src:c||glowKey||'-',key=(isLight()?'l':'d')+u;if(key===glowKey)return;
 let pic=im;if(/^https:\/\/lh\d/.test(u))pic=await ask(u);else if(c)pic=await small(c);if(!amb.isConnected)return;
 try{drawGlow(pic)}catch(_){try{drawGlow(null)}catch(_){return}}glowKey=key;glowFree=performance.now()+(calm?0:1700);
}
const glowSoon=ms=>{if(!glowT)glowT=setTimeout(glow,ms||170)};
D.body.append(amb,veil);R.classList.add('glow');addEventListener('scroll',()=>glowSoon(),{passive:true});D.addEventListener('load',e=>{if(e.target.tagName==='IMG')glowSoon(140)},true);
new MutationObserver(()=>{glowFree=0;glowSoon(20)}).observe(R,{attributes:true,attributeFilter:['data-theme']});matchMedia('(prefers-color-scheme:light)').addEventListener?.('change',()=>{glowFree=0;glowSoon(20)});

/* ---------- верхній ряд: ✕, «Поділитися» і «⋯» (лише в застосунку), посередині — день, який зараз читають ---------- */
const days=$$('section.day'),bar=make('div','bar'),edge=make('div','edge'),scrim=make('div','scrim'),dayOf=s=>{const n=$('.dnum',s),m=$('.dmeta b',s),w=$('.dmeta',s),t=$('.dtt',s);return{n:n?n.textContent.trim():'',m:m?m.textContent.trim():'',w:w&&w.lastChild&&w.lastChild.nodeType===3?w.lastChild.data.trim():'',t:t?t.textContent.trim():''}};
bar.innerHTML=(host.close?btn('gl ic b-x','Закрити','x'):'')+'<span class="sp"></span>'+(days.length?'<button type="button" class="day-b" aria-label="Зміст"><em></em><u></u></button>':'')+(host.share?btn('gl ic b-s','Поділитися','share'):'')+(host.more&&host.more.length?btn('gl ic dot3 b-m','Ще','dots'):'');
scrim.hidden=true;D.body.append(bar,edge,scrim);
const dayB=$('.day-b',bar),dayName=dayB&&$('em',dayB);let nowDay=-1;
function look(){
 const y=scrollY,h=hero?hero.offsetTop+hero.offsetHeight:0,on=y>h-(SAT+30*U);
 bar.classList.toggle('read',on);bar.classList.toggle('pic',isPic()&&!on&&!wide());R.classList.toggle('over',!!hero&&y<h*.5&&!wide());
 const pull=y<0&&h>0&&!wide();R.classList.toggle('pull',pull);if(pull)R.style.setProperty('--pull',(1-y/h).toFixed(4));  // потягнули вниз за верхній край: фото м’яко розтягується
 // лінія, до якої доріс день, — трохи вище середини екрана; у самому кінці вона опускається, бо останній день туди вже не догорнути
 if(!dayB)return;const line=innerHeight*(.38+.5*clamp(1-(end()-y)/(innerHeight*.5)));let k=0;for(let i=0;i<days.length;i++)if(days[i].offsetTop-y<line)k=i;
 if(k!==nowDay){nowDay=k;const d=dayOf(days[k]);dayName.textContent=d.n+' '+d.m;if(!calm&&on&&dayName.animate)dayName.animate([{opacity:0,transform:'translateY('+7*U+'px)'},{opacity:1,transform:'none'}],{duration:240,easing:'ease-out'})}
 dayB.style.setProperty('--p',clamp(y/Math.max(1,end())).toFixed(4));
}
addEventListener('scroll',look,{passive:true});
let pop=null;
function menu(p){const was=pop;if(pop){const old=pop;old.classList.remove('on');old.inert=true;setTimeout(()=>{if(pop!==old)old.remove()},300)}pop=p&&p!==was?p:null;scrim.hidden=!pop;if(!pop)return;D.body.append(pop);pop.offsetWidth;pop.classList.add('on')}
scrim.addEventListener('pointerdown',e=>{e.preventDefault();menu()});scrim.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
if(host.close)$('.b-x',bar).onclick=()=>host.close();if(host.share)$('.b-s',bar).onclick=()=>host.share();
const more=$('.b-m',bar);if(more)more.onclick=()=>{const p=make('div','pop');host.more.forEach(([t,f,bad])=>{const b=make('button',bad?'bad':'');b.type='button';b.textContent=t;b.onclick=()=>{menu();f()};p.append(b)});menu(p)};
if(dayB)dayB.onclick=()=>{
 const p=make('div','pop mid');days.forEach((s,i)=>{const d=dayOf(s),b=make('button',i===nowDay?'cur':'','<i></i><span><b></b><small></small></span>');b.type='button';$('i',b).textContent=d.n;const n=$('b',b);n.replaceWith(d.t||d.m);$('small',b).textContent=d.t?d.m+', '+d.w:d.w;b.onclick=()=>{menu();glide(days[i].offsetTop-(SAT+6*U))};p.append(b)});
 menu(p);const c=$('.cur',p);if(c)p.scrollTop=c.offsetTop-p.clientHeight/2+c.offsetHeight/2;
};

/* ---------- довгий текст поза публікаціями ----------
   Видно приблизно 400 символів, далі текст тане (parts.js, cut і fold). Рядки посилань під текстом видно завжди */
let folds=[];
function foldAll(){
 const was=new Set(folds.filter(f=>f.box.classList.contains('open')).map(f=>f.box));folds.forEach(f=>{f.off();f.txt.replaceWith(...f.txt.childNodes)});folds=[];
 // спершу обгортаємо всі довгі тексти, тоді міряємо, тоді згортаємо: сторінка перераховується тричі, а не для кожного тексту
 const list=$$('main .note,main figcaption,main .acap'+(R.classList.contains('edit')?'':',main .dtx')).filter(b=>{const s=b.textContent;return s.length>=640||s.split('\n').length>16}).map(b=>{const t=make('div');t.append(...[...b.childNodes].filter(n=>n.tagName!=='BUTTON'&&!(n.classList&&(n.classList.contains('lks')||n.classList.contains('yb')))));b.prepend(t);return[b,t]});
 const cuts=list.map(([,t])=>P.cut(t));list.forEach(([b,t],i)=>{if(cuts[i])folds.push(P.fold(b,t,cuts[i],{u:U,floor:()=>SAT+63*U,stop:stopRide,open:was.has(b)}));else t.replaceWith(...t.childNodes)});
}

/* ---------- карусель: фото стоять пласким кільцем ----------
   Кільце повертається вслід за пальцем. Спокійний змах гортає одне фото, сильний розкручує кільце на кілька */
const WIDE=218,SLOT=Math.PI/3,TURNS=207,isVid=o=>o.tagName==='VIDEO';let DU=1;  // ширина фото, кут між сусідніми, шлях пальця на одне фото; DU — одиниця каруселі
function inRing(d,u){const Q=(WIDE/2+3)/Math.sin(SLOT/2),f=d*SLOT,a=Math.abs(f),far=2.3;if(a>=far)return null;const s=150/(150+Q*(1-Math.cos(f)));return{t:'translate3d('+(Q*Math.sin(f)*s*u).toFixed(2)+'px,0,0) scale('+s.toFixed(4)+')',z:s,dim:.5*(1-s),o:Math.min(1,(far-a)*4)}}
// двійник відео без обкладинки (у розділі, зібраному на комп’ютері): перший кадр самого відео
const still=(v,c)=>{const draw=()=>{const w=v.videoWidth,h=v.videoHeight;if(!w||!h)return;c.width=Math.min(640,w);c.height=Math.round(c.width*h/w);c.getContext('2d').drawImage(v,0,0,c.width,c.height)};if(v.readyState>1)draw();else v.addEventListener('loadeddata',draw,{once:true})};
function Deck(car){
 const items=$$('.cs',car).map(c=>$('img,video',c)).filter(Boolean),n=items.length;if(n<2)return null;
 const m=n*Math.ceil(6/n),box=make('div','dk'),twins=[];  // m карток: у кільці їх завжди вистачає, навіть коли фото лише два
 const cards=Array.from({length:m},(_,k)=>{const f=make('figure'),o=items[k%n];let p=o;if(k>=n){if(isVid(o)&&!need&&!o.getAttribute('poster')){p=make('canvas');still(o,p)}else{p=new Image();twins.push([o,p])}}p.draggable=false;p.alt='';f.append(p);if(isVid(o)){if(p===o){o.controls=false;o.removeAttribute('controls')}f.append(make('span','vb',svg('play')))}box.append(f);return f});
 const copy=()=>twins.forEach(([o,p])=>{const u=isVid(o)?o.getAttribute('poster'):o.currentSrc||o.getAttribute('src');if(u&&p.getAttribute('src')!==u)p.src=u});
 if(twins.length){const mo=new MutationObserver(copy);new Set(twins.map(x=>x[0])).forEach(o=>mo.observe(o,{attributes:true,attributeFilter:['src','poster']}));copy()}
 box.tabIndex=0;box.setAttribute('role','button');box.insertAdjacentHTML('beforeend',btn('gl dkb l','Попереднє фото','left')+btn('gl dkb n','Наступне фото','right'));
 const dotBox=make('div','dots','<span>'+'<i></i>'.repeat(n)+'</span>');dotBox.style.setProperty('--n',Math.min(n,5));dotBox.setAttribute('aria-hidden','true');car.replaceChildren(box,dotBox);
 const dots=[...dotBox.firstChild.children],strip=dotBox.firstChild,seen=cards.map(()=>0);
 let p=0,v=0,to=0,stiff=11,moving=false,u=DU,now=-1,raf=0,was=0,g=null,up=false,swept=-1e9;  // p — яке фото зараз посередині (дробове, поки їде), to — куди їде
 const i=()=>mod(Math.round(p),n);
 function draw(){
  cards.map((c,k)=>{let d=k-p;d-=Math.round(d/m)*m;return{c,k,a:Math.abs(d),q:inRing(d,u)}}).sort((x,y)=>(x.q?x.q.z:-9)-(y.q?y.q.z:-9)).forEach(({c,k,a,q},z)=>{
   if(!q){if(seen[k]!==-1){c.style.visibility='hidden';seen[k]=-1}return}
   if(seen[k]!==z+1){c.style.zIndex=z+1;c.style.visibility='';seen[k]=z+1}c.style.transform=q.t;c.style.opacity=q.o.toFixed(3);c.style.setProperty('--d',q.dim.toFixed(3));c.classList.toggle('up',up&&a<.5)});
  const j=i();if(j===now)return;now=j;dots.forEach((x,k)=>{x.classList.toggle('on',k===j);x.classList.toggle('far',n>5&&Math.abs(k-clamp(j,2,n-3))>=2&&k!==j)});strip.style.transform=n>5?'translateX('+(clamp(j,2,n-3)-2)*-12*U+'px)':'';box.setAttribute('aria-label',(isVid(items[j])?'Відео ':'Фото ')+(j+1)+' з '+n);
 }
 /* кільце доїжджає до найближчого фото й зберігає швидкість пальця; що далі їхати, то м’якше гальмує */
 const wake=()=>{raf=raf||requestAnimationFrame(tick)},rest=()=>{moving=false;was=v=0;p=to=mod(to,m)};
 function tick(t){raf=0;if(moving){const dt=was?Math.min(.034,(t-was)/1000):1/60,k=Math.ceil(dt/.004),h=dt/k;was=t;for(let q=0;q<k;q++){v+=(stiff*stiff*(to-p)-2*stiff*v)*h;p+=v*h}if(Math.abs(to-p)<.0016&&Math.abs(v)<.06)rest();else wake()}draw()}
 const run=(k,w=v,s=11)=>{to=k;v=w;stiff=s;if(calm)rest();else{if(!moving)was=0;moving=true}wake()},go=d=>{if(!g)run((moving?to:Math.round(p))+d)};
 /* палець або миша */
 function down(x,y,id,t){g={id,x,y,p,base:moving&&Math.abs(to-p)<.6?to:Math.round(p),m:'wait',caught:moving&&Math.abs(to-p)>.06,lo:0,hi:0,tr:[{x,t}]};moving=false;v=0}
 function move(x,y,t){  // true — палець гортає фото, а не розділ
  if(g.m==='page')return false;g.tr.push({x,t});if(g.tr.length>12)g.tr.shift();
  if(g.m==='wait'){const dx=x-g.x,dy=y-g.y;if(Math.hypot(dx,dy)<7)return false;if(Math.abs(dy)>=Math.abs(dx)){g.m='page';run(g.base);return false}g.m='turn';g.x=x}
  p=g.p-(x-g.x)/(TURNS*u);g.lo=Math.min(g.lo,p-g.base);g.hi=Math.max(g.hi,p-g.base);wake();return true;
 }
 function lift(t){
  const k=g;g=null;if(k.m==='page')return;if(k.m==='turn'||k.caught)swept=t;if(k.m==='wait')return run(k.base,0);
  const b=k.tr[k.tr.length-1],a=k.tr.find(q=>b.t-q.t<90)||b,w=b.t-a.t<8||t-b.t>70?0:(a.x-b.x)/(b.t-a.t)*1000/(TURNS*u),off=p-k.base,way=Math.sign(off),dir=Math.sign(w);let aim;  // w — швидкість кільця, фото за секунду
  if((way>0?-k.lo:k.hi)>.12&&Math.abs(off)<.2)aim=k.base;  // повели в один бік і повернули палець: передумали, лишається те саме фото
  else if(Math.abs(w)>1.15)aim=(dir>0?Math.ceil(p-.03):Math.floor(p+.03))+dir*Math.min(Math.max(5,n),Math.round(Math.max(0,Math.abs(w)-8)*.38));
  else aim=Math.abs(off)>.36&&Math.abs(off)<.5?k.base+way:Math.round(p);
  const far=Math.abs(aim-p),s=far<1.15?12.5:clamp(Math.abs(w)/far*1.15,4.4,12.5),top=s*far*1.15;run(aim,clamp(w,-top,top),s);
 }
 const mine=e=>g&&[...e.touches].find(t=>t.identifier===g.id);
 box.addEventListener('touchstart',e=>{if(e.target.closest('button'))return;if(e.touches.length>1){if(g&&g.m==='wait'){g.m='page';run(g.base)}return}const t=e.touches[0];down(t.clientX,t.clientY,t.identifier,when(e))},{passive:true});
 box.addEventListener('touchmove',e=>{const t=mine(e);if(t&&move(t.clientX,t.clientY,when(e))&&e.cancelable)e.preventDefault()},{passive:false});
 ['touchend','touchcancel'].forEach(t=>box.addEventListener(t,e=>{if(g&&!mine(e))lift(when(e))}));
 box.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button||e.target.closest('button'))return;try{box.setPointerCapture(e.pointerId)}catch(_){}down(e.clientX,e.clientY,-1,when(e))});
 box.addEventListener('pointermove',e=>{if(g&&g.id===-1)move(e.clientX,e.clientY,when(e))});['pointerup','pointercancel'].forEach(t=>box.addEventListener(t,e=>{if(g&&g.id===-1)lift(when(e))}));
 // два пальці вбік по тачпаду: теж одне фото за змах, інерція не рахується
 let roll={t:-1e9};box.addEventListener('wheel',e=>{if(e.ctrlKey||Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;e.preventDefault();const t=performance.now(),a=Math.abs(e.deltaX);if(t-roll.t>140||(roll.hit&&t-roll.hit>260&&a>roll.a*1.8+6))roll={sum:0,hit:0};roll.t=t;roll.a=a;roll.sum+=e.deltaX;if(!roll.hit&&Math.abs(roll.sum)>28){roll.hit=t;go(Math.sign(roll.sum))}},{passive:false});
 // натиснули на фото посередині — воно на весь екран, на краєчок сусіднього — воно стає посередині
 box.addEventListener('click',e=>{if(e.target.closest('button')||when(e)-swept<350)return;const b=car.getBoundingClientRect(),x=e.detail?(e.clientX-b.left-b.width/2)/u:0;if(Math.abs(x)<=WIDE/2)openDeck(api);else if(Math.abs(x)<=187)go(Math.sign(x))});
 box.addEventListener('keydown',e=>{if(e.target!==box)return;const d={ArrowLeft:-1,ArrowRight:1}[e.key];if(d){e.preventDefault();go(d)}else if(e.key==='Enter'||e.key===' '){e.preventDefault();openDeck(api)}});
 $('.dkb.l',box).onclick=()=>go(-1);$('.dkb.n',box).onclick=()=>go(1);
 const api={car,box,items,i,go,at:()=>p,unit:()=>u,size(){u=DU;now=-1;draw()},
  // поставити потрібне фото посередині одразу, без руху (поки все закрито повним екраном)
  jump(j){const k=Math.round(p);let d=mod(j-k,n);if(d>n/2)d-=n;to=k+d;rest();draw()},card:()=>cards[mod(Math.round(p),m)],lift(on){up=on;draw()}};
 return api;
}
const decks=$$('.car').map(Deck).filter(Boolean),deckUnit=()=>{const f=$('.dk figure');DU=f&&f.offsetWidth?f.offsetWidth/WIDE:U;decks.forEach(d=>d.size())};
// окремий шар відеокарти для кожного фото — лише поки карусель поруч: у розділі їх можуть бути сотні
if(window.IntersectionObserver){const io=new IntersectionObserver(es=>es.forEach(e=>{e.target.classList.toggle('near',e.isIntersecting);if(e.isIntersecting)$$('img[loading]',e.target).forEach(x=>{x.loading='eager'})}),{rootMargin:'700px 0px'});decks.forEach(d=>io.observe(d.car))}

/* ---------- голосові й відео на сторінці ---------- */
const aps=$$('.ap'),inDeck=new Set(decks.flatMap(d=>d.items)),vids=$$('main video').filter(v=>!inDeck.has(v)),PLAY=svg('play'),PAUSE=svg('pause');
const fmt=v=>{v=Math.max(0,Math.floor(v||0));return Math.floor(v/60)+':'+String(v%60).padStart(2,'0')};
const start=m=>{try{const u=m.play();if(u&&u.catch)u.catch(()=>{})}catch(_){}};
let tubes=[];const hush=me=>{aps.forEach(q=>{const o=$('audio',q);if(o!==me&&!o.paused)o.pause()});vids.forEach(v=>{if(v!==me&&!v.paused)v.pause()});tubes.forEach(t=>{if(t!==me)t.pause()})};
const has=m=>!!m.getAttribute('src');  // не currentSrc: у ньому браузер пам’ятає адресу файлу, який не відкрився, і наступне натискання нічого б не робило
// голосове — хвиля, як у стрічці застосунку: 44 риски, висота від номера файлу (data-s, та сама формула), тож хвиля в розділі та сама, що й у стрічці
aps.forEach(p=>{const a=$('audio',p),b=$('.ap-p',p),t=$('.ap-t',p),w=$('.ap-w',p),sp=$('.ap-s',p),S=[1,1.2,1.5,2],bs=[],id=String(p.dataset.s||'voice');let r=0,drag=false,q=0;
 for(let i=0;i<id.length;i++)q=(q*31+id.charCodeAt(i))>>>0;
 for(let i=0;i<44;i++){q=(q*1664525+1013904223)>>>0;const x=D.createElement('i');x.style.height=(20+q%80)+'%';w.appendChild(x);bs.push(x)}
 if('preservesPitch' in a)a.preservesPitch=true;
 const total=()=>{const du=a.duration;return du&&isFinite(du)?du:+p.dataset.d||0};
 const paint=()=>{const du=total(),c=a.currentTime||0,n=du>0?Math.round(Math.min(1,c/du)*bs.length):0;bs.forEach((x,i)=>x.classList.toggle('on',i<n));t.textContent=du>0?fmt(c)+' / '+fmt(du):fmt(c)};
 const sign=()=>{b.innerHTML=a.paused?PLAY:PAUSE;b.setAttribute('aria-label',a.paused?'Слухати':'Пауза')};
 const go=()=>{hush(a);a.playbackRate=S[r];start(a)};
 b.onclick=()=>{if(!a.paused){a.pause();return}if(has(a)||!need){go();return}p.classList.add('wait');start(a);need(a).then(()=>{p.classList.remove('wait');go()},()=>{p.classList.remove('wait');a.pause()})};
 sp.onclick=()=>{r=(r+1)%S.length;a.playbackRate=S[r];sp.textContent=S[r]+'×'};
 const seek=x=>{const du=total();if(!du)return;const g=w.getBoundingClientRect();a.currentTime=Math.min(1,Math.max(0,(x-g.left)/(g.width||1)))*du;paint()};
 w.addEventListener('pointerdown',e=>{drag=true;try{w.setPointerCapture(e.pointerId)}catch(_){}if(!has(a)&&need)need(a).then(()=>seek(e.clientX),()=>{});else seek(e.clientX)});
 w.addEventListener('pointermove',e=>{if(drag)seek(e.clientX)});
 w.addEventListener('pointerup',()=>{drag=false});w.addEventListener('pointercancel',()=>{drag=false});
 ['timeupdate','loadedmetadata','durationchange','seeked'].forEach(n=>a.addEventListener(n,paint));
 // запис голосу з браузера (webm) часто не знає своєї довжини: перемотка в кінець змушує браузер її порахувати
 a.addEventListener('loadedmetadata',()=>{if(a.duration!==Infinity||!a.paused)return;const f=()=>{if(!isFinite(a.duration))return;a.removeEventListener('durationchange',f);a.currentTime=0};a.addEventListener('durationchange',f);a.currentTime=1e7});
 a.addEventListener('play',sign);a.addEventListener('pause',sign);a.addEventListener('ended',()=>{a.currentTime=0;paint();sign()});
 sign();paint()});
// окреме відео — без плеєра браузера, той самий плеєр, що й у стрічці (parts.js, video): дотик — грає чи пауза, унизу лише прозора риска, два дотики — на весь
// екран. У кружечка замість риски обідок. Рамка рівно за розміром кадру (--r), тож чорних смуг немає. Без скриптів — звичайний плеєр
vids.forEach(v=>{const w=make('div'),c=!!v.closest('.vid-c'),r0=v.style.getPropertyValue('--r').trim();let ring=null;if(c)w.className='c';v.before(w);if(r0){v.style.removeProperty('--r');if(!c)w.style.setProperty('--r',r0)}
 const p=P.video(w,{line:!c,full:!c,play:hush,paint:k=>{if(ring)ring.style.strokeDashoffset=(684.9*(1-k)).toFixed(1)},go(){hush(v);if(has(v)||!need){start(v);return}
  w.classList.add('wait');start(v);need(v).then(()=>{w.classList.remove('wait');start(v)},()=>{w.classList.remove('wait');v.pause()})}});
 p.frame.append(v);if(c){w.insertAdjacentHTML('beforeend','<svg class="vr" viewBox="0 0 224 224"><circle cx="112" cy="112" r="109"/><circle cx="112" cy="112" r="109"/></svg>');ring=$('.vr circle+circle',w)}p.see(v)});

/* ---------- відео YouTube (2.27.0) ----------
   Автор показав посилання великою обкладинкою: дотик до ▶ — і відео грає тут-таки, у самому розділі. Грає воно у програвачі самого YouTube. Накривати його
   своїми кнопками чи перехоплювати дотики до нього YouTube забороняє, тому все наше стоїть поруч:
   — на телефоні під відео, що грає, є значок «на весь екран»; повернули телефон боком — воно розгортається саме, повернули назад — згортається;
   — на весь екран збоку, на чорному полі, — ✕ і значок YouTube: він відкриває це саме відео з того самого місця в застосунку YouTube. За три секунди
     значок ховається, дотик до чорного поля його повертає. Змах по чорному полю закриває повний екран;
   — на комп’ютері на весь екран розгортає кнопка самого YouTube.
   iPhone вмикає звук з одного дотику, лише коли програвач уже завантажений: там готуємо його наперед, коли до відео догортали (не більше трьох водночас).
   Де YouTube грати не може (розділ у файлі на комп’ютері, заборона автора відео), дотик відкриває YouTube. У вікні програми на комп’ютері відео грає
   над розділом: window.chapterTube(обкладинка, { id, t, tall, rect, lift, back }) */
const YT='https://www.youtube-nocookie.com',finger=matchMedia('(pointer:coarse)').matches,WK=/AppleWebKit/.test(navigator.userAgent)&&!/Chrom|Android|Edg\//.test(navigator.userAgent);
const Tubes=(()=>{
 const list=$$('a.yt[data-yt]').filter(a=>/^[\w-]{11}$/.test(a.dataset.yt)).map(Tube),here=/^https?:$/.test(location.protocol)&&self.origin!=='null';let F=null;
 if(!list.length)return{list,on:()=>false,shut(){}};
 function Tube(a){
  const id=a.dataset.yt,from=Math.min(parseInt(a.dataset.t)||0,86400),block=a.parentNode,tall=block.classList.contains('tall'),box=make('div','yw'),st=make('div','ys');
  let f=null,ping=0,ready=false,asked=false,on=false,now=from,play_=-1,late=0,t0=0,dead=false,note=null;
  const page=()=>'https://www.youtube.com/watch?v='+id+(now>2?'&t='+Math.floor(now)+'s':'');a.href=page();a.before(box);st.append(a);box.append(st);
  const send=o=>{if(f&&f.contentWindow)f.contentWindow.postMessage(JSON.stringify(Object.assign({id,channel:'widget'},o)),'*')},tell=(func,args)=>send({event:'command',func,args:args||''});
  function load(go){
   const q=new URLSearchParams({enablejsapi:1,origin:self.origin,playsinline:1,rel:0,fs:finger?0:1});if(now>0)q.set('start',Math.floor(now));if(go)q.set('autoplay',1);
   f=make('iframe','yf');f.allow='autoplay; fullscreen; encrypted-media; picture-in-picture';f.referrerPolicy='strict-origin-when-cross-origin';f.title='Відео YouTube';f.tabIndex=-1;f.src=YT+'/embed/'+id+'?'+q;st.append(f);if(go)asked=true;
   const hi=()=>send({event:'listening'});clearInterval(ping);f.onload=hi;ping=setInterval(hi,250);
  }
  function drop(){clearInterval(ping);clearTimeout(late);if(f)f.remove();f=null;ready=asked=on=false;play_=-1;box.classList.remove('on','wait');block.classList.remove('going')}
  function show(){if(on||!f)return;on=true;clearTimeout(late);f.tabIndex=0;box.classList.remove('wait');box.classList.add('on');if(finger)block.classList.add('going')}
  // що каже програвач: 1 — грає, 2 — пауза, 3 — завантажує, 0 — кінець
  function state(n){
   if(n===play_)return;play_=n;if(n===1){hush(me);show()}
   else if(n===0){now=from;const end=()=>{drop();a.href=page();prep()};if(F&&F.t===me)shut().then(end);else end()}
  }
  function hear(d){
   const i=d.info;if(!ready&&(d.event==='onReady'||d.event==='initialDelivery')){ready=true;clearInterval(ping);tell('addEventListener',['onStateChange']);tell('addEventListener',['onError']);tell('addEventListener',['onAutoplayBlocked']);if(asked){asked=false;tell('playVideo')}}
   if(d.event==='onError')fail(true);else if(d.event==='onAutoplayBlocked')show();else if(d.event==='onStateChange')state(i);
   else if(i&&typeof i==='object'){if(typeof i.currentTime==='number'&&play_!==-1)now=i.currentTime;if(typeof i.playerState==='number')state(i.playerState)}
  }
  function fail(gone){
   if(F&&F.t===me)shut(true);drop();a.href=page();if(gone){dead=true;box.classList.add('off')}
   if(!note){note=make('p','ynote');note.setAttribute('role','status');box.after(note)}note.textContent=gone?'Це відео відкривається лише в YouTube':'YouTube зараз не відповідає';
  }
  // обкладинка з колом чекання стоїть, поки відео справді не піде (не з початку воно стартує довше). Браузер не дозволив або минуло 7 секунд — показуємо
  // програвач: у нього є власна кнопка. Не відповів зовсім — кажемо про це, а наступний дотик спробує знову
  function wait(){if(!f||on)return;const n=performance.now()-t0;if(ready&&n>7000)show();else if(n>12000)fail();else late=setTimeout(wait,500)}
  function play(){
   hush(me);if(note){note.remove();note=null}box.classList.add('wait');t0=performance.now();if(!f)load(true);else if(ready)tell('playVideo');else asked=true;
   clearTimeout(late);late=setTimeout(wait,2500);
  }
  a.addEventListener('click',e=>{
   if(dead||e.ctrlKey||e.metaKey||e.shiftKey)return;
   if(window.chapterTube){e.preventDefault();hush();window.chapterTube(a,{id,t:from,tall,rect:()=>Object.assign(place(st),{r:parseFloat(getComputedStyle(st).borderTopLeftRadius)||0}),lift(v){a.style.visibility=v?'hidden':''},back(){a.focus({preventScroll:true})}})}
   else if(here){e.preventDefault();play()}
  });
  if(finger){const r=make('div','yr','<div>'+btn('yg','На весь екран','grow')+'</div>');box.after(r);$('.yg',r).onclick=()=>full(me)}
  const me={a,id,tall,box,st,block,page,hear,seen:false,win:()=>f&&f.contentWindow,pause(){if(f&&(play_===1||play_===3||asked||box.classList.contains('wait')&&!on)){if(on)tell('pauseVideo');else drop()}},
   on:()=>on,runs:()=>on&&(play_===1||play_===3),warm(){if(!f&&!dead)load(false)},cool(){if(f&&!on&&!box.classList.contains('wait'))drop()}};
  return me;
 }
 addEventListener('message',e=>{if(e.origin!==YT)return;const t=list.find(t=>t.win()===e.source);if(!t)return;let d;try{d=JSON.parse(e.data)}catch(_){return}if(d&&typeof d==='object')t.hear(d)});

 /* обкладинки стають чіткими й програвачі готуються (iPhone, Safari), коли до відео недалеко */
 const spy=(f,o)=>{try{return new IntersectionObserver(f,Object.assign({root:D},o))}catch(_){return new IntersectionObserver(f,o)}},whose=n=>list.find(t=>t.st===n||t.block===n);
 const near=spy(es=>es.forEach(e=>{if(e.isIntersecting){near.unobserve(e.target);P.cover(whose(e.target).a)}}),{rootMargin:'900px 0px'}),sight=spy(es=>es.forEach(e=>{whose(e.target).seen=e.intersectionRatio>.45}),{threshold:[0,.5]});
 let prepT=0;const prep=()=>{
  if(!WK||!here||window.chapterTube||F)return;const H=innerHeight,l=list.map(t=>{const r=t.box.getBoundingClientRect();return[t,Math.abs(r.top+r.height/2-H/2)-r.height/2]}).filter(x=>x[1]<H*.9).sort((x,y)=>x[1]-y[1]).slice(0,3).map(x=>x[0]);
  list.forEach(t=>l.includes(t)?t.warm():t.cool());
 };
 list.forEach(t=>{near.observe(t.block);sight.observe(t.st)});if(WK){const soon=()=>{clearTimeout(prepT);prepT=setTimeout(prep,300)};addEventListener('scroll',soon,{passive:true});setTimeout(soon,1200)}

 /* ---------- на весь екран: телефон і планшет ----------
    Плеєр стає в найвищий шар сторінки (popover; на Android — справжній повний екран) і не переривається: у дереві сторінки він лишається на своєму місці.
    Коли телефон тримають стоячи, картинка повернута боком, як у застосунку YouTube. Усе рахуємо так, ніби екран уже лежить: VW × VH */
 const yes=()=>{const o=screen.orientation;return o&&o.type?/^land/.test(o.type):innerWidth>innerHeight},low=make('i');low.style.cssText='position:absolute;left:0;top:0;width:0;height:var(--sab);visibility:hidden';D.body.append(low);
 let side=yes(),T1='';
 function fit(){
  if(!F)return;const{b,t,ui}=F,W=b.clientWidth,H=b.clientHeight,up=H>W,turn=up&&!t.tall,VW=turn?H:W,VH=turn?W:H,R=t.tall?9/16:16/9,top=turn||F.real?0:probe.offsetHeight,foot=turn||F.real?0:low.offsetHeight,edge=Math.max(foot,8),gap=54;
  // значкам потрібне чорне поле: праворуч або знизу — там, де відео вийде більшим
  const w1=Math.min(VW-gap,(VH-foot)*R),h2=Math.min(VH-top-edge-gap,VW/R),right=w1*w1>=h2*R*h2*R,w=right?w1:h2*R,h=w/R,x=right?Math.min((VW-w)/2,VW-gap-w):(VW-w)/2,y=right?(VH-foot-h)/2:top+(VH-top-edge-gap-h)/2;
  const cx=x+w/2-VW/2,cy=y+h/2-VH/2,s=t.st.style;s.width=w+'px';s.height=h+'px';T1='translate(-50%,-50%) translate('+(turn?-cy:cx).toFixed(1)+'px,'+(turn?cx:cy).toFixed(1)+'px) rotate('+(turn?90:0)+'deg)';s.transform=T1;Object.assign(F,{W,H,w,turn});
  ui.style.width=VW+'px';ui.style.height=VH+'px';ui.style.transform='translate(-50%,-50%) rotate('+(turn?90:0)+'deg)';const[n,o]=ui.children,f=VW-x-w,at=(e,l,t)=>{e.style.left=l+'px';e.style.top=t+'px'};
  if(right){const l=x+w+(f-44)/2;at(n,l,10);at(o,l,VH-foot-54)}else{const l=(y+h+VH-edge)/2-22;at(n,VW-54,l);at(o,10,l)}
 }
 const stir=()=>{if(!F)return;F.ui.classList.remove('idle');clearTimeout(F.rest);F.rest=setTimeout(()=>{if(F)F.ui.classList.add('idle')},3000)};
 // де відео стоїть на сторінці — тими самими словами, що й T1
 const home=()=>{const r=F.hold.getBoundingClientRect();return'translate(-50%,-50%) translate('+(r.left+r.width/2-F.W/2).toFixed(1)+'px,'+(r.top+r.height/2-F.H/2).toFixed(1)+'px) rotate(0deg) scale('+(r.width/F.w).toFixed(4)+')'};
 const move=(n,a,o)=>n.animate?n.animate(a,Object.assign({easing:'cubic-bezier(.32,.72,.2,1)',fill:'none'},o)).finished.catch(()=>{}):Promise.resolve();
 function full(t,spin){
  if(F||!t.on()||Viewer.on())return;P.quit();const b=t.box,r=b.getBoundingClientRect(),hold=make('i','vh'),back=make('i','vk'),ui=make('div','yu',btn('yx','Закрити повний екран','x')+'<a class="yo" target="_blank" rel="noopener" aria-label="Відкрити в YouTube">'+svg('tube')+'</a>');
  hold.style.cssText='width:'+r.width+'px;height:'+r.height+'px;margin:0 auto';b.before(hold);b.prepend(back,ui);b.classList.add('yfull');F={t,b,hold,back,ui,land:yes(),real:false};F.done=new Promise(z=>{F.end=z});const me=F,[x,o]=ui.children;
  x.onclick=()=>shut();o.onpointerdown=o.onfocus=()=>{o.href=t.page()};o.href=t.page();o.onclick=()=>{o.href=t.page();setTimeout(()=>t.pause(),60)};drag(me);
  const layer=()=>{if(b.showPopover)try{b.setAttribute('popover','manual');b.showPopover()}catch(_){}},rise=()=>{if(F!==me)return;fit();stir();back.style.opacity=1;if(spin||calm||me.real){move(b,[{opacity:.3},{opacity:1}],{duration:200});return}move(back,[{opacity:0},{opacity:1}],{duration:260});move(t.st,[{transform:home()},{transform:T1}],{duration:400});move(ui,[{opacity:0},{opacity:0,offset:.6},{opacity:1}],{duration:560})};
  if(!WK&&D.fullscreenEnabled&&b.requestFullscreen)b.requestFullscreen({navigationUI:'hide'}).then(()=>{if(F!==me){if(D.fullscreenElement===b)D.exitFullscreen().catch(()=>{});return}me.real=true;rise()},()=>{if(F===me){layer();rise()}});else{layer();rise()}
 }
 function back_(){
  const{t,b,hold,back,ui,end}=F,s=t.st.style;clearTimeout(F.rest);if(b.hasAttribute('popover')){try{b.hidePopover()}catch(_){}b.removeAttribute('popover')}b.classList.remove('yfull');for(const k of['width','height','transform'])s[k]='';
  back.remove();ui.remove();hold.remove();F=null;const r=b.getBoundingClientRect();if(r.bottom<SAT+40||r.top>innerHeight-40)goTo(scrollY+r.top-(innerHeight-r.height)/2);end();prep();
 }
 function shut(fast){
  if(!F)return Promise.resolve();const me=F;if(me.out)return me.done;me.out=true;
  if(me.real){if(D.fullscreenElement===me.b)D.exitFullscreen().catch(()=>{}).then(()=>{if(F===me)back_()});else back_();return me.done}
  if(fast||calm||!me.b.animate){back_();return me.done}
  const s=me.t.st,a=getComputedStyle(s).transform,z=home();move(me.ui,[{opacity:getComputedStyle(me.ui).opacity},{opacity:0}],{duration:140,fill:'forwards'});move(me.back,[{opacity:getComputedStyle(me.back).opacity},{opacity:0}],{duration:320,fill:'forwards'});
  Promise.race([move(s,[{transform:me.pull||T1},{transform:z}],{duration:360,fill:'forwards'}),new Promise(q=>setTimeout(q,900))]).then(()=>{s.getAnimations().forEach(q=>q.cancel());if(F===me)back_()});return me.done;
 }
 D.addEventListener('fullscreenchange',()=>{if(F&&F.real&&D.fullscreenElement!==F.b)back_()});
 // палець на чорному полі: дотик показує значки, змах веде відео за собою й закриває
 function drag(me){
  let g=null;const ui=me.ui,mine=e=>g&&[...e.touches].find(t=>t.identifier===g.id);
  ui.addEventListener('touchstart',e=>{if(e.target.closest('a,button')||g||me.out)return;if(e.cancelable)e.preventDefault();const t=e.touches[0];g={id:t.identifier,x:t.clientX,y:t.clientY,dx:0,dy:0,t:when(e),far:false}},{passive:false});
  ui.addEventListener('touchmove',e=>{const t=mine(e);if(!t)return;if(e.cancelable)e.preventDefault();g.dx=t.clientX-g.x;g.dy=t.clientY-g.y;const d=Math.hypot(g.dx,g.dy);if(d>9)g.far=true;if(!g.far||me.real)return;
   me.pull='translate('+g.dx.toFixed(1)+'px,'+g.dy.toFixed(1)+'px) '+T1+' scale('+(1-.2*clamp(d/(me.H*.6))).toFixed(4)+')';me.t.st.style.transform=me.pull;me.back.style.opacity=(1-.8*clamp(d/(Math.min(me.W,me.H)*.7))).toFixed(3)},{passive:false});
  const up=e=>{if(!g||mine(e))return;const k=g,d=Math.hypot(k.dx,k.dy),fast=d/Math.max(1,when(e)-k.t)>.5;g=null;if(me.out)return;if(!k.far){if(e.type!=='touchcancel')ui.classList.contains('idle')?stir():(clearTimeout(me.rest),ui.classList.add('idle'));return}
   if(e.type!=='touchcancel'&&(d>90||fast&&d>24)){shut();return}const was=me.pull;me.pull='';me.back.style.opacity=1;me.t.st.style.transform=T1;if(was&&!calm)move(me.t.st,[{transform:was},{transform:T1}],{duration:260})};
  ui.addEventListener('touchend',up);ui.addEventListener('touchcancel',up);ui.addEventListener('click',e=>{if(!e.target.closest('a,button')&&e.detail&&!finger)stir()});
 }
 // телефон повернули: боком — відео, яке грає й видно, розгортається на весь екран; знову стоячи — повертається в розділ
 function spun(){
  const l=yes();if(l!==side){side=l;if(!F){const t=l&&finger&&list.find(t=>t.runs()&&t.seen&&!t.tall);if(t)full(t,true)}else if(l)F.land=true;else if(F.land&&!F.t.tall){shut(true);return}}
  if(F&&!F.out)fit();
 }
 addEventListener('orientationchange',spun);addEventListener('resize',spun);
 addEventListener('keydown',e=>{if(F&&e.key==='Escape'){e.preventDefault();e.stopPropagation();shut()}},true);
 return{list,on:()=>!!F,shut,full,prep,state:()=>F&&{real:F.real,turn:F.turn,land:F.land,idle:F.ui.classList.contains('idle')}};
})();
tubes=Tubes.list;

/* ---------- фото й відео на весь екран ----------
   Правила, через які нічого не спрацьовує випадково:
   — що робить палець, вирішується один раз, на початку руху, і до відриву всіх пальців не змінюється;
   — поки фото наближене, палець лише рухає його: не гортає й не закриває;
   — після щипка двома пальцями, поки не відпустили всі пальці, гортати й закривати не можна;
   — гортаються лише фото тієї каруселі, з якої відкрили; окреме фото відкривається одне;
   — дотики до сторінки під фото не доходять, тому вона стоїть на місці */
const focus=(n,keep)=>{try{n.focus({preventScroll:true});if(!keep)n.blur()}catch(_){}};
const Viewer=(()=>{
 const box=make('div','','<div class="vbg"></div><div class="vst"></div><div class="vline" hidden><i></i></div><div class="vui"><span class="gl vnum"></span>'+btn('gl ic vx','Закрити фото','x')+'</div>'+btn('gl va l','Попереднє фото','left')+btn('gl va n','Наступне фото','right'));
 box.id='view';box.hidden=true;box.tabIndex=-1;box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','Фото на весь екран');D.body.append(box);
 const bg=$('.vbg',box),stage=$('.vst',box),num=$('.vnum',box),line=$('.vline',box);
 const M={page:0,f:0,r:0},slots=new Map();let live=[],closing=false,S=null,W=0,H=0,G=0,raf=0,was=0,fly=null,g=null,tapOne=0,tapAt=null,onRest=null;

 /* пружини: будь-яке число плавно йде до мети й зберігає швидкість пальця */
 const EPS={s:.0004,f:.002,page:.3,r:.2,x:.15,y:.15,w:.15,h:.15,k:.0006,dx:.15,dy:.15};
 const halt=(o,p)=>{live=live.filter(q=>q.o!==o||(p&&q.p!==p))},aim=(o,p)=>{const q=live.find(q=>q.o===o&&q.p===p);return q?q.to:o[p]};
 function spring(o,p,to,{k=240,c=29,v=0}={}){const old=live.find(q=>q.o===o&&q.p===p);if(calm){halt(o,p);o[p]=to}else if(old)Object.assign(old,{to,k,c},v?{v}:{});else live.push({o,p,to,k,c,v,e:EPS[p]});wake()}
 const wake=()=>{raf=raf||requestAnimationFrame(tick)};
 function tick(now){
  raf=0;const dt=was?Math.min(.034,(now-was)/1000):1/60;was=now;
  for(const q of live){const n=Math.ceil(dt/.004),h=dt/n;for(let i=0;i<n;i++){q.v+=(q.k*(q.to-q.o[q.p])-q.c*q.v)*h;q.o[q.p]+=q.v*h}if(Math.abs(q.to-q.o[q.p])<q.e&&Math.abs(q.v)<q.e*40){q.o[q.p]=q.to;q.done=true}}
  live=live.filter(q=>!q.done);if(!S)return;paint();if(live.length)wake();else{was=0;const f=onRest;onRest=null;if(f)f();else if(!g)quiet()}
 }

 /* фото навколо поточного. Розмір, якого ще не знаємо, беремо із запису (--ar, --r, aspect-ratio), а коли фото прийшло — справжній */
 const there=j=>S.loop||(j>=0&&j<S.list.length),cur=()=>slot(S.i);
 function dims(o){
  let w=o.naturalWidth||o.videoWidth||0,h=o.naturalHeight||o.videoHeight||0;if(w>0&&h>0)return[w,h];
  const s=o.style,f=o.closest&&o.closest('figure'),v=n=>parseFloat(s.getPropertyValue(n))||(f?parseFloat(f.style.getPropertyValue(n)):0)||0,a=/([\d.]+)\s*\/\s*([\d.]+)/.exec(s.aspectRatio||'');w=v('--r')||v('--ar')||(a?a[1]/a[2]:0)||.8;return[1280*Math.min(1,w),1280*Math.min(1,1/w)];
 }
 function size(s,nw,nh){const k=Math.min(W/nw,H/nh);Object.assign(s,{nw,nh,w:nw*k,h:nh*k,max:clamp(1/k/devicePixelRatio*2.2,3,6)});s.ims.forEach(m=>lay(s,m))}
 const lay=(s,m)=>{m.style.width=s.w+'px';m.style.height=s.h+'px';m.style.left=(W-s.w)/2+'px';m.style.top=(H-s.h)/2+'px'};
 const refit=(s,m)=>{const[a,b]=dims(m);if(slots.get(s.j)!==s||Math.abs(a/b/(s.nw/s.nh)-1)<.004)return;size(s,a,b);if(fly&&s===cur()&&!closing)for(const p of['w','h'])spring(fly,p,s[p],{k:230,c:28.5});else if(!fly)paint()};
 function slot(j){
  let s=slots.get(j);if(s)return s;const it=S.list[mod(j,S.list.length)],vid=isVid(it),n=make('div','vs'),m=vid?make('video'):new Image(),u=vid?'':it.currentSrc||it.getAttribute('src')||it.src||'';
  s={j,it,vid,el:n,ims:[m],z:{s:1,x:0,y:0}};slots.set(j,s);size(s,...dims(it));m.draggable=false;n.append(m);stage.append(n);
  if(vid){m.setAttribute('playsinline','');m.setAttribute('webkit-playsinline','');m.playsInline=true;m.preload='metadata';const p=it.getAttribute('poster');if(p)m.poster=p;n.append(make('span','vb',PLAY));hear(s,m)}
  else{m.alt='';m.onload=()=>{n.classList.remove('load');refit(s,m)};if(u)m.src=u;else if(need){n.classList.add('load');need(it).then(()=>{m.src=it.currentSrc||it.getAttribute('src')||''},()=>n.classList.remove('load'))}}
  return s;
 }
 // більший варіант лягає поверх звичайного, коли вже готовий, — лише якщо фото наближують: заради трафіку
 async function sharp(s){if(s.big||s.vid||!host.big)return;s.big=true;const u=await Promise.resolve(host.big(s.it.big||s.it)).catch(()=>''),m=new Image();if(!u)return;m.src=u;m.alt='';m.draggable=false;try{await m.decode()}catch(_){return}if(slots.get(s.j)!==s||Math.abs(m.naturalWidth/m.naturalHeight/(s.nw/s.nh)-1)>.03)return;s.max=clamp(m.naturalWidth/s.w/devicePixelRatio*2.2,s.max,6);lay(s,m);s.ims[0].after(m);s.ims.push(m);paint()}
 function quiet(){if(!S||fly)return;S.src.go(mod(S.i,S.list.length));for(const[j,s]of slots)if(Math.abs(j-S.i)>1){s.el.remove();slots.delete(j)}if(S.list.length>1)for(const j of[S.i+1,S.i-1])if(there(j))slot(j);if(cur().z.s>1.2)sharp(cur())}

 /* відео: натиснули — грає, ще раз — пауза; риску внизу можна потягнути */
 const playing=()=>S&&cur().vid?cur().ims[0]:null,bead=()=>{const v=playing();if(v)line.style.setProperty('--p',(v.duration>0&&isFinite(v.duration)?Math.min(1,v.currentTime/v.duration):0).toFixed(4))};
 function hear(s,v){
  const loop=()=>{if(S&&!v.paused&&cur()===s){bead();requestAnimationFrame(loop)}},on=(e,f)=>v.addEventListener(e,f);
  on('playing',()=>{s.el.classList.remove('load');s.el.classList.add('on');requestAnimationFrame(loop)});on('pause',()=>s.el.classList.remove('on'));on('waiting',()=>{if(!v.paused)s.el.classList.add('load')});on('loadedmetadata',()=>refit(s,v));on('loadeddata',()=>{if(v.paused)s.el.classList.remove('load')});
  on('ended',()=>{try{v.currentTime=0}catch(_){}bead()});on('seeked',()=>{s.el.classList.remove('load');bead()});on('emptied',()=>{if(!has(v))s.el.classList.remove('load')});  // файл не відкрився
 }
 function toggle(s){
  const v=s.ims[0];if(!v.paused&&has(v)){v.pause();return}hush(v);start(v);if(has(v))return;s.el.classList.add('load');const own=()=>{const u=s.it.getAttribute('src');if(u&&!has(v))v.src=u};own();
  (has(v)||!need?Promise.resolve():need(s.it,v).then(own)).then(()=>{if(slots.get(s.j)===s&&S&&!closing&&cur()===s)start(v);else v.pause()},()=>s.el.classList.remove('load'));
 }
 const stop=s=>{if(s&&s.vid&&!s.ims[0].paused)s.ims[0].pause()};
 P.slide(line,()=>playing(),()=>{const g=$('i',line).parentNode.getBoundingClientRect(),p=20*U;return[g.left+p,g.width-2*p]},bead);

 /* малюємо: місце кожного фото на екрані і його скруглена рамка */
 function put(s,x,y,k,r,o,crop){
  const t='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0) scale('+k.toFixed(5)+')';for(const m of s.ims)m.style.transform=t;s.el.style.opacity=o>=.999?'':o.toFixed(3);s.el.style.visibility='';
  const c=crop||{w:s.w*k,h:s.h*k,x,y},l=(W-c.w)/2+c.x,u=(H-c.h)/2+c.y;s.el.style.clipPath=r<.3&&!crop?'':'inset('+u.toFixed(2)+'px '+(W-l-c.w).toFixed(2)+'px '+(H-u-c.h).toFixed(2)+'px '+l.toFixed(2)+'px round '+Math.max(0,r).toFixed(2)+'px)';
 }
 function paint(){
  if(!S)return;bg.style.opacity=clamp(M.f).toFixed(3);
  if(fly){const s=cur();put(s,fly.x+fly.dx,fly.y+fly.dy,Math.max(fly.w/s.w,fly.h/s.h)*fly.k,fly.r,1,fly);return}
  // гортання: фото йде вбік карткою зі скругленими кутами, сусіднє виростає йому назустріч
  const p=M.page/G;for(let j=S.i+Math.ceil(-1.03-p);j<=S.i+Math.floor(1.03-p);j++)if(there(j))slot(j);
  for(const s of slots.values()){const d=s.j-S.i+p,a=Math.abs(d);if(a>1.03){s.el.style.visibility='hidden';continue}const k=smooth(clamp(a)),near=smooth(clamp(a*6));put(s,d*G+s.z.x,s.z.y,s.z.s*(1-.13*k),Math.max(28*U*near,s.j===S.i?M.r:0),1-.55*k)}
 }

 /* межі наближеного фото і м’який опір за ними */
 const edge_=(s,k=s.z.s)=>({x:Math.max(0,(s.w*k-W)/2),y:Math.max(0,(s.h*k-H)/2)}),band=(v,m)=>Math.abs(v)<=m?v:Math.sign(v)*(m+(Math.abs(v)-m)*.32),unband=(v,m)=>Math.abs(v)<=m?v:Math.sign(v)*(m+(Math.abs(v)-m)/.32);
 function settle(s=cur(),v={x:0,y:0},at=null){
  const z=s.z,k=clamp(z.s,1,s.max),to=k<1.12?1:k,q=at||{x:0,y:0},e=edge_(s,to),f=to/z.s;let x=q.x-(q.x-z.x)*f,y=q.y-(q.y-z.y)*f;
  for(const[a,val]of[['x',x],['y',y]]){const free=val+v[a]*.3,stop_=clamp(free,-e[a],e[a]),soft=Math.abs(free)<=e[a]&&Math.abs(v[a])>40;spring(z,a,stop_,soft?{k:11,c:6.7,v:v[a]}:{k:200,c:27,v:v[a]})}spring(z,'s',to,{k:200,c:27});
 }
 function zoomAt(x,y){const s=cur(),z=s.z,o={k:190,c:26};if(aim(z,'s')>1.01){spring(z,'s',1,o);spring(z,'x',0,o);spring(z,'y',0,o);return}const to=clamp(Math.max(W/s.w,H/s.h),2.2,Math.min(3.4,s.max)),qx=x-W/2,qy=y-H/2,e=edge_(s,to);spring(z,'s',to,o);spring(z,'x',clamp(qx-(qx-z.x)/z.s*to,-e.x,e.x),o);spring(z,'y',clamp(qy-(qy-z.y)/z.s*to,-e.y,e.y),o)}

 /* пальці: f — усі, що зараз на екрані */
 const speed=(t,now)=>{const b=t[t.length-1],a=t.find(q=>b.t-q.t<90)||b;return b.t-a.t<8||now-b.t>70?{x:0,y:0}:{x:(b.x-a.x)/(b.t-a.t)*1000,y:(b.y-a.y)/(b.t-a.t)*1000}};
 function pinch(f){const[a,b]=f,z=cur().z;halt(z);if(M.page)spring(M,'page',0);if(aim(M,'f')<1||M.f<1)spring(M,'f',1);if(M.r)spring(M,'r',0);clearTimeout(tapOne);tapAt=null;g={m:'pinch',a:a.id,b:b.id,d:Math.max(24,Math.hypot(a.x-b.x,a.y-b.y)),qx:((a.x+b.x)/2-W/2-z.x)/z.s,qy:((a.y+b.y)/2-H/2-z.y)/z.s,s:z.s,mx:0,my:0};box.classList.remove('drop')}
 // фото вже майже долетіло до місця: вважаємо, що долетіло, і одразу слухаємо палець
 const landed=()=>{const s=cur();if(closing||Math.abs(fly.w-s.w)>10||Math.abs(fly.h-s.h)>10||Math.abs(fly.x)>8||Math.abs(fly.y)>8)return false;live=live.filter(q=>q.o!==fly);fly=null;onRest=null;M.f=1;halt(M,'f');box.classList.remove('busy');paint();quiet();return true};
 function down(f,now){
  if(!S||(fly&&!landed()))return;if(f.length>1)return pinch(f);if(g)return;const z=cur().z,near=aim(z,'s')>1.01,p=f[0];if(near)halt(z);const caught=Math.abs(M.page)>14;if(!near)halt(M,'page');
  g={m:near?'pan':'wait',id:p.id,x:p.x,y:p.y,x0:p.x,y0:p.y,t:now,page:M.page,caught,far:0,lo:0,hi:0,tr:[{x:p.x,y:p.y,t:now}]};if(near){const e=edge_(cur());g.zx=unband(z.x,e.x);g.zy=unband(z.y,e.y)}
 }
 function move(f,now){
  if(!g||!S||fly||g.m==='dead')return;const s=cur(),z=s.z;
  if(g.m==='pinch'){
   const a=f.find(q=>q.id===g.a),b=f.find(q=>q.id===g.b);if(!a||!b)return;const raw=g.s*Math.hypot(a.x-b.x,a.y-b.y)/g.d;z.s=raw<1?Math.max(.5,1-(1-raw)*.55):raw>s.max?s.max*Math.pow(raw/s.max,.3):raw;
   g.mx=(a.x+b.x)/2-W/2;g.my=(a.y+b.y)/2-H/2;z.x=g.mx-g.qx*z.s;z.y=g.my-g.qy*z.s;return wake();
  }
  const p=f.find(q=>q.id===g.id);if(!p)return;g.tr.push({x:p.x,y:p.y,t:now});if(g.tr.length>12)g.tr.shift();g.far=Math.max(g.far,Math.hypot(p.x-g.x0,p.y-g.y0));let dx=p.x-g.x,dy=p.y-g.y;
  if(g.m==='wait'){if(g.far<8)return;clearTimeout(tapOne);tapAt=null;g.m=Math.abs(dx)>Math.abs(dy)?'page':'drop';g.x=p.x;g.y=p.y;dx=dy=0;if(g.m==='drop'){if(M.page)spring(M,'page',0);halt(z);quiet();box.classList.add('drop')}}
  if(g.m==='page'){const v=g.page+dx,way=v<0?1:-1;M.page=there(S.i+way)&&S.list.length>1?v:v*.28;g.lo=Math.min(g.lo,dx);g.hi=Math.max(g.hi,dx)}
  else if(g.m==='drop'){const a=Math.abs(dy);z.x=dx*.6;z.y=dy;z.s=1-.24*smooth(clamp(a/(H*.6)));M.f=1-.92*clamp(a/(H*.42));M.r=30*U*clamp(a/60)}
  else if(g.m==='pan'){if(g.far<4)return;const e=edge_(s);z.x=band(g.zx+dx,e.x);z.y=band(g.zy+dy,e.y)}
  wake();
 }
 function up(f,now){
  if(!g||!S)return;
  if(g.m==='pinch'){
   if(f.length>1)return pinch(f);const s=cur(),at={x:g.mx,y:g.my};
   if(f.length===1&&s.z.s>=1.12&&s.z.s<=s.max){const p=f[0],e=edge_(s);g={m:'pan',after:true,id:p.id,x:p.x,y:p.y,x0:p.x,y0:p.y,t:0,far:0,zx:unband(s.z.x,e.x),zy:unband(s.z.y,e.y),tr:[{x:p.x,y:p.y,t:now}]};return}
   settle(s,undefined,at);g=f.length?{m:'dead'}:null;return;
  }
  if(f.length){if(g.m!=='dead'&&!f.find(q=>q.id===g.id))finish(g,{m:'dead'},now);return}finish(g,null,now);
 }
 function finish(k,next,now){
  g=next;if(k.m==='dead')return;const v=speed(k.tr,now),z=cur().z;
  if(k.m==='wait'){if(M.page)spring(M,'page',0);if(!next&&now-k.t<350)tap(k.x0,k.y0,now,k.caught);return wake()}
  if(k.m==='page'){const dx=M.page-k.page,back=(dx>0?-k.lo:k.hi)>34&&Math.abs(dx)<60;let d=back?0:Math.abs(v.x)>260&&Math.abs(dx)>10?(Math.sign(v.x)===Math.sign(dx)?-Math.sign(v.x):0):Math.abs(M.page)>W*.42?-Math.sign(M.page):0;if(d&&(!there(S.i+d)||S.list.length<2))d=0;if(d)turn(d);spring(M,'page',0,{k:210,c:27,v:clamp(v.x,-3200,3200)});return}
  if(k.m==='drop'){const a=Math.abs(z.y),w=v.y*Math.sign(z.y);if((a>100&&w>-250)||(w>480&&a>16))close(v);else{box.classList.remove('drop');for(const[p,to]of[['x',0],['y',0],['s',1]])spring(z,p,to);spring(M,'f',1);spring(M,'r',0)}return}
  if(k.m==='pan'){if(!k.after&&k.far<8&&now-k.t<350&&!next){settle();tap(k.x0,k.y0,now)}else settle(cur(),v)}
 }
 // один дотик ховає й повертає кнопки, подвійний наближує. caught — фото ще їхало на місце: сам такий дотик нічого не робить, але в подвійний зараховується.
 // Відео: один дотик — грає чи пауза, подвійний закриває повний екран, як і в окремих відео (2.26.0)
 function tap(x,y,t,caught){
  const s=cur();if(s.vid){const a=tapAt,on=!s.ims[0].paused&&has(s.ims[0]);clearTimeout(tapOne);if(a&&t-a.t<320&&Math.hypot(x-a.x,y-a.y)<48){tapAt=null;close();return}tapAt={x,y,t};if(caught)return;if(on)tapOne=setTimeout(()=>{if(S&&cur()===s)toggle(s)},240);else toggle(s);return}
  const a=tapAt;clearTimeout(tapOne);if(a&&t-a.t<340&&Math.hypot(x-a.x,y-a.y)<46){tapAt=null;if(a.done)box.classList.toggle('bare');zoomAt(x,y);return}const b=tapAt={x,y,t};if(!caught)tapOne=setTimeout(()=>{b.done=true;box.classList.toggle('bare')},330);
 }
 function turn(d){const s=cur();stop(s);if(s.z.s!==1)for(const[p,to]of[['x',0],['y',0],['s',1]])spring(s.z,p,to);S.i+=d;M.page+=d*G;label()}
 function step(d){if(!S||g||(fly&&!landed())||S.list.length<2||!there(S.i+d))return;turn(d);spring(M,'page',0,{k:170,c:25})}
 const label=()=>{num.textContent=(mod(S.i,S.list.length)+1)+' з '+S.list.length;num.hidden=S.list.length<2;line.hidden=!cur().vid;bead();if(cur().vid)box.classList.remove('bare');for(const b of $$('.va',box))b.hidden=S.list.length<2};

 /* відкрити з картки й повернути в неї. src: { list — фото (елементи сторінки), loop, go(i) — показати це фото на сторінці, lift(on) — сховати картку,
    rect() — де вона: { x, y, w, h, r, k, dx, dy } (k, dx, dy — у скільки разів фото в рамці наближене й куди зсунуте), back() } */
 async function open(src,i=0){
  if(S)return;const keys=!!$(':focus-visible');box.hidden=false;W=box.clientWidth;H=box.clientHeight;G=W+24*U;S={src,i,list:src.list,loop:src.loop,keys};Object.assign(M,{page:0,f:0,r:0});box.className='busy';bg.style.opacity=0;const s=cur(),c=src.rect(i),me=S;label();if(s.vid)toggle(s);
  fly={x:c.x+c.w/2-W/2,y:c.y+c.h/2-H/2,w:c.w,h:c.h,r:c.r,k:c.k||1,dx:c.dx||0,dy:c.dy||0};s.el.style.visibility='hidden';if(!s.vid)await Promise.race([s.ims[0].decode().catch(()=>{}),new Promise(r=>setTimeout(r,160))]);if(S!==me)return;src.lift(true);paint();
  const o={k:230,c:28.5};for(const[p,to]of[['x',0],['y',0],['w',s.w],['h',s.h],['r',0],['k',1],['dx',0],['dy',0]])spring(fly,p,to,o);spring(M,'f',1,{k:260,c:32});onRest=()=>{fly=null;box.classList.remove('busy');paint();quiet()};if(calm)wake();focus(box,true);
 }
 function close(v={x:0,y:0}){
  if(!S||closing)return;if(fly&&!landed()){const f=onRest;onRest=()=>{if(f)f();close()};return}g=null;clearTimeout(tapOne);tapAt=null;const s=cur(),z=s.z,k=z.s,off=M.page;stop(s);halt(z);halt(M);M.page=0;S.src.go(mod(S.i,S.list.length));for(const q of slots.values())if(q!==s)q.el.style.visibility='hidden';
  const c=S.src.rect(mod(S.i,S.list.length));fly={x:z.x+off,y:z.y,w:s.w*k,h:s.h*k,r:M.r,k:1,dx:0,dy:0};box.classList.add('busy','drop');const o={k:250,c:29};spring(fly,'x',c.x+c.w/2-W/2,{...o,v:clamp(v.x,-1800,1800)});spring(fly,'y',c.y+c.h/2-H/2,{...o,v:clamp(v.y,-1800,1800)});for(const[p,to]of[['w',c.w],['h',c.h],['r',c.r],['k',c.k||1],['dx',c.dx||0],['dy',c.dy||0]])spring(fly,p,to,o);spring(M,'f',0,{k:300,c:36});
  closing=true;onRest=()=>{closing=false;const src=S.src,keys=S.keys;src.lift(false);fly=null;S=null;for(const q of slots.values())q.el.remove();slots.clear();box.hidden=true;if(src.back)src.back(keys)};if(calm)wake();
 }

 /* дотики, миша, клавіші */
 const all=e=>[...e.touches].map(t=>({id:t.identifier,x:t.clientX,y:t.clientY})),onBtn=e=>e.target.closest('button,.vline')&&e.touches.length<2&&!g;
 box.addEventListener('touchstart',e=>{if(onBtn(e))return;e.preventDefault();down(all(e),when(e))},{passive:false});box.addEventListener('touchmove',e=>{if(e.cancelable)e.preventDefault();move(all(e),when(e))},{passive:false});
 box.addEventListener('touchend',e=>{if(g)e.preventDefault();up(all(e),when(e))},{passive:false});box.addEventListener('touchcancel',e=>{up(all(e),when(e))});['gesturestart','gesturechange','contextmenu'].forEach(t=>box.addEventListener(t,e=>e.preventDefault()));
 const mouse=e=>[{id:-1,x:e.clientX,y:e.clientY}];let held=false;
 box.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button||e.target.closest('button,.vline'))return;held=true;try{box.setPointerCapture(e.pointerId)}catch(_){}down(mouse(e),when(e))});box.addEventListener('pointermove',e=>{if(held)move(mouse(e),when(e))});['pointerup','pointercancel'].forEach(t=>box.addEventListener(t,e=>{if(held){held=false;up([],when(e))}}));
 box.addEventListener('wheel',e=>{e.preventDefault();if(!S||fly||g)return;const s=cur(),z=s.z;halt(z);
  if(e.ctrlKey||(!e.deltaX&&Math.abs(e.deltaY)>40&&e.deltaMode===0&&e.deltaY%1===0)){const k=clamp(z.s*Math.exp(-e.deltaY*(e.ctrlKey?.012:.0022)),1,s.max),qx=e.clientX-W/2,qy=e.clientY-H/2,m=edge_(s,k);z.x=clamp(qx-(qx-z.x)/z.s*k,-m.x,m.x);z.y=clamp(qy-(qy-z.y)/z.s*k,-m.y,m.y);z.s=k}
  else if(z.s>1.01){const m=edge_(s);z.x=clamp(z.x-e.deltaX,-m.x,m.x);z.y=clamp(z.y-e.deltaY,-m.y,m.y)}wake()},{passive:false});
 $('.vx',box).onclick=()=>close();$('.va.l',box).onclick=()=>step(-1);$('.va.n',box).onclick=()=>step(1);
 addEventListener('keydown',e=>{if(!S)return;if(e.key==='Escape'){e.stopPropagation();close()}else if(e.key==='ArrowLeft')step(-1);else if(e.key==='ArrowRight')step(1);else if(e.key===' '&&cur().vid&&!e.target.closest('button'))toggle(cur());else if(!/^(PageUp|PageDown|Home|End|ArrowUp|ArrowDown| )$/.test(e.key)||e.target.closest('button')&&e.key===' ')return;e.preventDefault()},true);
 // екран повернули або змінили: фото стає заново за розміром
 function resize(){if(!S||(W===box.clientWidth&&H===box.clientHeight))return;W=box.clientWidth;H=box.clientHeight;G=W+24*U;live=[];g=null;if(closing){const f=onRest;onRest=null;f();return}Object.assign(M,{page:0,r:0,f:1});fly=null;onRest=null;box.classList.remove('busy','drop');for(const s of slots.values()){s.z={s:1,x:0,y:0};size(s,s.nw,s.nh)}S.src.lift(true);paint();quiet()}
 return{open,close,step,resize,on:()=>!!S,state:()=>S&&{i:mod(S.i,S.list.length),n:S.list.length,m:g?g.m:'',fly:!!fly,busy:live.length>0,page:M.page,f:M.f,z:{...cur().z},max:cur().max,big:cur().ims.length>1,vid:cur().vid}};
})();
const openDeck=d=>Viewer.open({list:d.items,loop:true,go:d.jump,lift:d.lift,rect:()=>({...place(d.card()),r:24*d.unit()}),back(k){focus(d.box,k)}},d.i());
$$('img.z').filter(m=>!inDeck.has(m)).forEach(m=>{
 const open=()=>Viewer.open({list:[m],loop:false,go(){},lift(on){m.style.visibility=on?'hidden':''},rect:()=>({...place(m),r:parseFloat(getComputedStyle(m).borderTopLeftRadius)||0}),back(k){focus(m,k)}});
 m.tabIndex=0;m.setAttribute('role','button');m.setAttribute('aria-label','Відкрити фото');m.draggable=false;m.onclick=e=>{e.preventDefault();open()};m.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}};
});
// фото обкладинки відкривається цілком: рамка — там, де обкладинка, а фото в ній лежить так, як його поклала людина
if(hero)hero.addEventListener('click',e=>{
 const u=isPic()&&coverUrl();if(!u||R.classList.contains('edit')||e.target.closest('a,button')||Viewer.on())return;
 const m=new Image();m.src=u;m.big=hero;Promise.race([m.decode().catch(()=>{}),new Promise(r=>setTimeout(r,700))]).then(()=>{if(!m.naturalWidth)return;
  Viewer.open({list:[m],loop:false,go(){},lift(){},rect(){const c=place(hero),p=spot(),b=Math.max(c.w/m.naturalWidth,c.h/m.naturalHeight)*p.z;return{...c,r:wide()?36:38*U,k:p.z,dx:(c.w-m.naturalWidth*b)*(p.x-.5),dy:(c.h-m.naturalHeight*b)*(p.y-.5)}}})});
});

/* ---------- розмір вікна змінився ---------- */
function layout(){measure();fitCover();deckUnit();foldAll();look();veil.style.setProperty('--vh',(hero?hero.offsetTop+hero.offsetHeight+150*U:0)+'px');glowSoon(20)}
let wasW=innerWidth,wasH=innerHeight,sizeT=0;
addEventListener('resize',()=>{Viewer.resize();cancelAnimationFrame(sizeT);sizeT=requestAnimationFrame(()=>{if(innerWidth!==wasW){wasW=innerWidth;wasH=innerHeight;layout()}else if(innerHeight!==wasH){wasH=innerHeight;if(wide())fitCover();look()}})});
addEventListener('keydown',e=>{if(e.key==='Escape'&&pop){e.preventDefault();e.stopPropagation();menu()}},true);
layout();seenBg='';shade();
// для вікна навколо: перерахувати обкладинку (змінили назву), чи відкрито щось поверх сторінки, закрити це
window.chapterPage={fit(){measure();fitCover();look();shadeSoon()},busy:()=>!!pop||Viewer.on()||P.full()||Tubes.on(),shut(){menu();Viewer.close();P.shut();Tubes.shut()},decks,viewer:Viewer,tubes:Tubes,glide,spot};
}
