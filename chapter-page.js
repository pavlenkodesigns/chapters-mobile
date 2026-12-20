function chapterInit(){
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],hero=$('.hero'),bar=$('#bar'),prog=$('#prog'),need=window.chapterNeed;
document.documentElement.classList.add('js');
const im=$$('img.z'),lb=$('#lb'),lbi=lb.querySelector('img');let k=0;
function show(n){if(!im.length)return;k=(n+im.length)%im.length;const m=im[k],u=m.currentSrc||m.getAttribute('src');
 if(u)lbi.src=u;else{lbi.removeAttribute('src');if(need)need(m).then(()=>{if(im[k]===m)lbi.src=m.currentSrc||m.getAttribute('src')},()=>{})}
 const fg=m.closest('figure'),c=fg&&fg.querySelector('figcaption');lb.querySelector('p').textContent=c?c.textContent:'';lb.style.display='flex'}
im.forEach((m,n)=>m.onclick=e=>{e.preventDefault();show(n)});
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
const aps=$$('.ap'),vids=$$('video'),PLAY='<svg viewBox="0 0 24 24"><path d="M8 5.14v14l11-7-11-7z"/></svg>',PAUSE='<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
const fmt=v=>{v=Math.max(0,Math.floor(v||0));return Math.floor(v/60)+':'+String(v%60).padStart(2,'0')};
const start=m=>{try{const u=m.play();if(u&&u.catch)u.catch(()=>{})}catch(_){}};
const hush=me=>{aps.forEach(q=>{const o=q.querySelector('audio');if(o!==me&&!o.paused)o.pause()});vids.forEach(v=>{if(v!==me&&!v.paused)v.pause()})};
const has=m=>!!(m.currentSrc||m.getAttribute('src'));
// голосове — хвиля, як у стрічці застосунку: 44 риски, висота від номера файлу (data-s, та сама формула), тож хвиля в главі та сама, що й у стрічці
aps.forEach(p=>{const a=p.querySelector('audio'),b=p.querySelector('.ap-p'),t=p.querySelector('.ap-t'),w=p.querySelector('.ap-w'),sp=p.querySelector('.ap-s'),R=[1,1.2,1.5,2],bs=[],id=String(p.dataset.s||'voice');let r=0,drag=false,q=0;
 for(let i=0;i<id.length;i++)q=(q*31+id.charCodeAt(i))>>>0;
 for(let i=0;i<44;i++){q=(q*1664525+1013904223)>>>0;const x=document.createElement('i');x.style.height=(20+q%80)+'%';w.appendChild(x);bs.push(x)}
 if('preservesPitch' in a)a.preservesPitch=true;
 const total=()=>{const du=a.duration;return du&&isFinite(du)?du:+p.dataset.d||0};
 const paint=()=>{const du=total(),c=a.currentTime||0,n=du>0?Math.round(Math.min(1,c/du)*bs.length):0;bs.forEach((x,i)=>x.classList.toggle('on',i<n));t.textContent=du>0?fmt(c)+' / '+fmt(du):fmt(c)};
 const icon=()=>{b.innerHTML=a.paused?PLAY:PAUSE;b.setAttribute('aria-label',a.paused?'Слухати':'Пауза')};
 const go=()=>{hush(a);a.playbackRate=R[r];start(a)};
 b.onclick=()=>{if(!a.paused){a.pause();return}if(has(a)||!need){go();return}p.classList.add('wait');start(a);need(a).then(()=>{p.classList.remove('wait');go()},()=>{p.classList.remove('wait');a.pause()})};
 sp.onclick=()=>{r=(r+1)%R.length;a.playbackRate=R[r];sp.textContent=R[r]+'×'};
 const seek=x=>{const du=total();if(!du)return;const g=w.getBoundingClientRect();a.currentTime=Math.min(1,Math.max(0,(x-g.left)/(g.width||1)))*du;paint()};
 w.addEventListener('pointerdown',e=>{drag=true;try{w.setPointerCapture(e.pointerId)}catch(_){}if(!has(a)&&need)need(a).then(()=>seek(e.clientX),()=>{});else seek(e.clientX)});
 w.addEventListener('pointermove',e=>{if(drag)seek(e.clientX)});
 w.addEventListener('pointerup',()=>{drag=false});w.addEventListener('pointercancel',()=>{drag=false});
 ['timeupdate','loadedmetadata','durationchange','seeked'].forEach(n=>a.addEventListener(n,paint));
 // запис голосу з браузера (webm) часто не знає своєї довжини: перемотка в кінець змушує браузер її порахувати
 a.addEventListener('loadedmetadata',()=>{if(a.duration!==Infinity||!a.paused)return;const f=()=>{if(!isFinite(a.duration))return;a.removeEventListener('durationchange',f);a.currentTime=0};a.addEventListener('durationchange',f);a.currentTime=1e7});
 a.addEventListener('play',icon);a.addEventListener('pause',icon);a.addEventListener('ended',()=>{a.currentTime=0;paint();icon()});
 icon();paint()});
vids.forEach(v=>v.addEventListener('play',()=>{hush(v);if(need&&!has(v)){v.classList.add('wait');need(v).then(()=>{v.classList.remove('wait');start(v)},()=>v.classList.remove('wait'))}}));
if(need)document.addEventListener('click',e=>{const v=e.target&&e.target.closest?e.target.closest('video'):null;if(v&&v.paused&&!has(v))start(v)},true);
function onScroll(){const y=scrollY,h=hero?hero.offsetHeight:300;bar.classList.toggle('on',y>h*.7);
 const max=document.documentElement.scrollHeight-innerHeight;prog.style.width=(max>0?y/max*100:0)+'%'}
addEventListener('scroll',onScroll,{passive:true});onScroll();
// зміст: відкриває сам браузер (невидимий popover #tocp), а закриває — коли натиснули на день, на затемнення чи ✕, тож він працює й там,
// де скрипти вимкнено; тут — лише для старих браузерів без popover
const toc=$('#toc'),tb=$('#tocb'),tp=$('#tocp'),sc=$('#scrim');
if(toc){const pop=!!tp&&typeof tp.showPopover=='function',isOpen=()=>pop?tp.matches(':popover-open'):toc.classList.contains('on');
 const open=o=>{if(!pop){toc.classList.toggle('on',o);if(sc)sc.classList.toggle('on',o);return}try{if(o)tp.showPopover();else if(isOpen())tp.hidePopover()}catch(_){}};
 if(!pop){tb.onclick=()=>open(true);toc.querySelector('.x').onclick=()=>open(false)}
 if(sc)sc.onclick=()=>open(false);
 toc.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>open(false)));
 const links={};toc.querySelectorAll('a').forEach(a=>links[a.getAttribute('href').slice(1)]=a);
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){toc.querySelectorAll('a.cur').forEach(a=>a.classList.remove('cur'));if(links[e.target.id])links[e.target.id].classList.add('cur')}}),{rootMargin:'-40% 0px -55% 0px'});
 $$('section.day').forEach(s=>io.observe(s))}
}
