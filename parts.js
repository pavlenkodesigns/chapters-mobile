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
