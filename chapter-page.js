function chapterInit(){
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],hero=$('.hero'),bar=$('#bar'),prog=$('#prog'),need=window.chapterNeed;
const im=$$('img.z'),lb=$('#lb'),lbi=lb.querySelector('img');let k=0;
function show(n){if(!im.length)return;k=(n+im.length)%im.length;const m=im[k],u=m.currentSrc||m.getAttribute('src');
 if(u)lbi.src=u;else{lbi.removeAttribute('src');if(need)need(m).then(()=>{if(im[k]===m)lbi.src=m.currentSrc||m.getAttribute('src')},()=>{})}
 const fg=m.closest('figure'),c=fg&&fg.querySelector('figcaption');lb.querySelector('p').textContent=c?c.textContent:'';lb.style.display='flex'}
im.forEach((m,n)=>m.onclick=()=>show(n));
$('#pv').onclick=e=>{e.stopPropagation();show(k-1)};$('#nx').onclick=e=>{e.stopPropagation();show(k+1)};
$('#x').onclick=()=>lb.style.display='none';lb.onclick=e=>{if(e.target===lb)lb.style.display='none'};
addEventListener('keydown',e=>{if(lb.style.display!='flex')return;if(e.key=='Escape')lb.style.display='none';if(e.key=='ArrowLeft')show(k-1);if(e.key=='ArrowRight')show(k+1)});
let sx=0;lb.addEventListener('touchstart',e=>{sx=e.touches[0].clientX},{passive:true});
lb.addEventListener('touchend',e=>{const d=e.changedTouches[0].clientX-sx;if(Math.abs(d)>60)show(k+(d<0?1:-1))});
$$('.car').forEach(c=>{const t=c.querySelector('.ctr'),s=[...t.children],d=c.querySelectorAll('.cdots i'),nm=c.querySelector('.cnum');let j=0;
 const f=s[0]&&s[0].querySelector('img,video'),fit=(w,h)=>{if(w&&h)t.style.setProperty('--car',Math.max(.75,Math.min(1.91,w/h)))};
 if(f){if(f.tagName=='IMG'){if(f.complete&&f.naturalWidth)fit(f.naturalWidth,f.naturalHeight);else f.addEventListener('load',()=>fit(f.naturalWidth,f.naturalHeight))}else f.addEventListener('loadedmetadata',()=>fit(f.videoWidth,f.videoHeight))}
 t.addEventListener('scroll',()=>{const i=Math.round(t.scrollLeft/(t.clientWidth||1));if(i==j)return;j=i;d.forEach((x,n)=>x.classList.toggle('on',n==i));if(nm)nm.textContent=(i+1)+'/'+s.length;s.forEach((x,n)=>{if(n!=i)x.querySelectorAll('video').forEach(v=>v.pause())})},{passive:true});
 c.querySelector('.pv').onclick=()=>t.scrollTo({left:Math.max(0,j-1)*t.clientWidth,behavior:'smooth'});c.querySelector('.nx').onclick=()=>t.scrollTo({left:Math.min(s.length-1,j+1)*t.clientWidth,behavior:'smooth'})});
const aps=$$('.ap'),vids=$$('video'),PLAY='<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',PAUSE='<svg viewBox="0 0 24 24"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/></svg>';
const fmt=v=>{v=Math.max(0,Math.floor(v||0));return Math.floor(v/60)+':'+String(v%60).padStart(2,'0')};
const start=m=>{try{const u=m.play();if(u&&u.catch)u.catch(()=>{})}catch(_){}};
const hush=me=>{aps.forEach(q=>{const o=q.querySelector('audio');if(o!==me&&!o.paused)o.pause()});vids.forEach(v=>{if(v!==me&&!v.paused)v.pause()})};
const has=m=>!!(m.currentSrc||m.getAttribute('src'));
aps.forEach(p=>{const a=p.querySelector('audio'),b=p.querySelector('.ap-p'),t=p.querySelector('.ap-t'),br=p.querySelector('.ap-bar'),fl=br.querySelector('i'),sp=p.querySelector('.ap-s'),R=[1,1.2,1.5,2];let r=0,drag=false;
 if('preservesPitch' in a)a.preservesPitch=true;
 const paint=()=>{const du=a.duration,ok=du&&isFinite(du),c=a.currentTime||0;fl.style.width=(ok?Math.min(100,c/du*100):0)+'%';t.textContent=fmt(c)+' / '+(ok?fmt(du):'0:00')};
 const icon=()=>{b.innerHTML=a.paused?PLAY:PAUSE;b.setAttribute('aria-label',a.paused?'Слухати':'Пауза')};
 const go=()=>{hush(a);a.playbackRate=R[r];start(a)};
 const ready=()=>has(a);
 b.onclick=()=>{if(!a.paused){a.pause();return}if(ready()||!need){go();return}p.classList.add('wait');start(a);need(a).then(()=>{p.classList.remove('wait');go()},()=>{p.classList.remove('wait');a.pause()})};
 sp.onclick=()=>{r=(r+1)%R.length;a.playbackRate=R[r];sp.textContent=R[r]+'×';sp.classList.toggle('on',r>0)};
 const seek=x=>{const du=a.duration;if(!du||!isFinite(du))return;const q=br.getBoundingClientRect();a.currentTime=Math.min(1,Math.max(0,(x-q.left)/(q.width||1)))*du;paint()};
 br.addEventListener('pointerdown',e=>{drag=true;try{br.setPointerCapture(e.pointerId)}catch(_){}if(!ready()&&need)need(a).then(()=>seek(e.clientX),()=>{});else seek(e.clientX)});
 br.addEventListener('pointermove',e=>{if(drag)seek(e.clientX)});
 br.addEventListener('pointerup',()=>{drag=false});br.addEventListener('pointercancel',()=>{drag=false});
 ['timeupdate','loadedmetadata','durationchange','seeked'].forEach(n=>a.addEventListener(n,paint));
 a.addEventListener('play',icon);a.addEventListener('pause',icon);a.addEventListener('ended',()=>{a.currentTime=0;paint();icon()});
 icon();paint()});
vids.forEach(v=>v.addEventListener('play',()=>{hush(v);if(need&&!has(v)){v.classList.add('wait');need(v).then(()=>{v.classList.remove('wait');start(v)},()=>v.classList.remove('wait'))}}));
if(need)document.addEventListener('click',e=>{const v=e.target&&e.target.closest?e.target.closest('video'):null;if(v&&v.paused&&!has(v))start(v)},true);
function onScroll(){const y=scrollY,h=hero?hero.offsetHeight:300;bar.classList.toggle('on',y>h*.7);
 const max=document.documentElement.scrollHeight-innerHeight;prog.style.width=(max>0?y/max*100:0)+'%'}
addEventListener('scroll',onScroll,{passive:true});onScroll();
const toc=$('#toc'),scrim=$('#scrim');
if(toc){const open=o=>{toc.classList.toggle('on',o);scrim.classList.toggle('on',o)};
 $('#tocb').onclick=()=>open(true);scrim.onclick=()=>open(false);toc.querySelector('.x').onclick=()=>open(false);
 toc.querySelectorAll('a').forEach(a=>a.onclick=()=>open(false));
 const links={};toc.querySelectorAll('a').forEach(a=>links[a.getAttribute('href').slice(1)]=a);
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){toc.querySelectorAll('a.cur').forEach(a=>a.classList.remove('cur'));if(links[e.target.id])links[e.target.id].classList.add('cur')}}),{rootMargin:'-40% 0px -55% 0px'});
 $$('section.day').forEach(s=>io.observe(s))}
}
