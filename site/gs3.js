/* GreenSync 3.0: chép số đo vào banner trang chủ (chỉ hiển thị, không đổi dữ liệu). */
(()=>{'use strict';
function init(){
 document.querySelectorAll('[data-mirror]').forEach((target)=>{
  const source=document.getElementById(target.dataset.mirror);if(!source)return;
  const chip=target.closest('[data-dev]');
  const sync=()=>{const text=source.textContent.replace(/\s+/g,' ').trim();target.textContent=text||'--';
   if(chip)chip.classList.toggle('is-on',/^bật|đang bật|on\b/i.test(text));};
  new MutationObserver(sync).observe(source,{childList:true,characterData:true,subtree:true});sync();
 });
}
document.addEventListener('DOMContentLoaded',init);
})();
