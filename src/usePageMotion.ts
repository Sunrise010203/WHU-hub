import {useLayoutEffect,useRef,type RefObject} from 'react';
import {MOTION_PREFERENCE_EVENT} from './Appearance';
import {reduceInterfaceMotion,workspaceIsResizing,WORKSPACE_RESIZE_EVENT} from './interface-motion';

// Animate the existing surface, without remounting a form or delaying navigation.
export function usePageMotion(host:RefObject<HTMLElement|null>,key:string) {
  const animation=useRef<Animation|null>(null);
  useLayoutEffect(()=>{
    const cancel=()=>{animation.current?.cancel();animation.current=null;};
    const interrupt=()=>{if(reduceInterfaceMotion()||workspaceIsResizing())cancel();};
    const media=matchMedia('(prefers-reduced-motion: reduce)');
    if(host.current&&!reduceInterfaceMotion()&&!workspaceIsResizing())animation.current=host.current.animate([{opacity:.65,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],{duration:180,easing:'cubic-bezier(.2,.7,.3,1)'});
    window.addEventListener(MOTION_PREFERENCE_EVENT,interrupt);window.addEventListener(WORKSPACE_RESIZE_EVENT,interrupt);media.addEventListener('change',interrupt);
    return()=>{cancel();window.removeEventListener(MOTION_PREFERENCE_EVENT,interrupt);window.removeEventListener(WORKSPACE_RESIZE_EVENT,interrupt);media.removeEventListener('change',interrupt);};
  },[host,key]);
}
