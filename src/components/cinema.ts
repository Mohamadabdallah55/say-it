import {gsap} from 'gsap';
import {ScrollTrigger} from 'gsap/ScrollTrigger';
gsap.registerPlugin(ScrollTrigger);

export function cinema(root:HTMLElement){
  const scope=gsap.context(()=>{
    if(!CSS.supports('animation-timeline:view()')){
      root.closest('.platform-home')?.querySelectorAll('.wheel-tools,.ca-arena .ca-panel').forEach(panel=>{
        gsap.from(panel,{y:24,opacity:.2,duration:.42,clearProps:'transform,opacity',scrollTrigger:{trigger:panel,start:'top 98%',once:true}});
      });
    }
  },root);
  let animation:gsap.core.Tween|undefined;
  let replay=false;
  function launch(e:MouseEvent){
    const target=(e.target as Element).closest<HTMLElement>('.platform-actions .platform-btn:first-child');
    if(!target||replay||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0||target.matches(':disabled,[target=_blank]'))return;
    e.stopPropagation();e.preventDefault();
    if(animation?.isActive())return;
    const card=root.querySelector('.wheel-slot[data-current=true] .wheel-face');
    if(!card){replay=true;target.click();replay=false;return}
    root.dataset.launching='true';
    animation=gsap.to(card,{scale:1.55,opacity:0,duration:.26,ease:'power2.in',onComplete(){
      delete root.dataset.launching;
      gsap.set(card,{clearProps:'transform,opacity'});
      if(target.isConnected){replay=true;target.click();replay=false}
    }});
  }
  root.addEventListener('click',launch,true);
  return ()=>{scope.revert();animation?.kill();delete root.dataset.launching;root.removeEventListener('click',launch,true)};
}
