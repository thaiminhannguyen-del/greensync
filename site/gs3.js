/* GreenSync 3.0: phần hiển thị sống động (chỉ đọc dữ liệu có sẵn trên trang, không gửi lệnh nào). */
(()=>{'use strict';
const num=(t)=>{const m=String(t).replace(',', '.').match(/-?\d+(?:\.\d+)?/);return m?Number(m[0]):NaN;};
const isOn=(t)=>/^(bật|đang bật|on)\b/i.test(String(t).trim());
// Mức cảnh báo đơn giản để đổi màu vòng đo (chỉ hiển thị).
const level={temp:(v)=>v>=38||v<=12?'alert':v>=33?'watch':'good',hum:(v)=>v>=92||v<=35?'watch':'good',
  soil:(v)=>v<=25?'alert':v<=40?'watch':'good',co2:(v)=>v>=1500?'alert':v>=1000?'watch':'good'};
function flash(el){el.classList.remove('gs-flash');void el.offsetWidth;el.classList.add('gs-flash');}
function init(){
  const hero=document.getElementById('gsHomeHero');
  document.querySelectorAll('[data-mirror]').forEach((target)=>{
    const source=document.getElementById(target.dataset.mirror);if(!source)return;
    const gauge=target.closest('[data-gauge]'),chip=target.closest('[data-dev]');let last=null;
    const sync=()=>{
      const text=source.textContent.replace(/\s+/g,' ').trim()||'--';target.textContent=text;
      if(gauge){const v=num(text),max=Number(gauge.dataset.max)||100;
        gauge.style.setProperty('--p',Number.isFinite(v)?Math.max(0,Math.min(100,v/max*100)).toFixed(1):0);
        gauge.dataset.level=Number.isFinite(v)?level[gauge.dataset.kind](v):'none';
        if(last!==null&&last!==text)flash(gauge);}
      if(chip){const on=isOn(text);chip.classList.toggle('is-on',on);if(hero)hero.dataset[chip.dataset.dev]=on?'on':'off';}
      last=text;
    };
    new MutationObserver(sync).observe(source,{childList:true,characterData:true,subtree:true});sync();
  });
  // Thẻ hiện dần khi cuộn tới.
  const cards=document.querySelectorAll('.gs-body > *, .metric-card, .device-row, .v2-insight-card');
  if('IntersectionObserver' in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const io=new IntersectionObserver((list)=>list.forEach((e)=>{if(e.isIntersecting){e.target.classList.add('is-in');io.unobserve(e.target);}}),{rootMargin:'0px 0px -40px 0px'});
    cards.forEach((c,i)=>{c.classList.add('gs-reveal');c.style.setProperty('--i',i%6);io.observe(c);});
    // An toàn: nếu trình duyệt không báo cuộn, vẫn hiện hết sau 2 giây.
    setTimeout(()=>cards.forEach((c)=>c.classList.add('is-in')),2000);
    // Khi đổi tab, các thẻ trong tab mới cũng hiện dần.
    window.addEventListener('greensync:view-changed',()=>requestAnimationFrame(()=>cards.forEach((c)=>{if(c.getBoundingClientRect().top<innerHeight)c.classList.add('is-in');})));
  }
}
document.addEventListener('DOMContentLoaded',init);
})();
