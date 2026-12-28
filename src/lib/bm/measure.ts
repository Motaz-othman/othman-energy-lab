import type { P2 } from './types';
import { signedArea, selfIntersects } from './geom';

export function measurement(tool:string, p:P2[]) {
  if (p.length < 2) return '';
  const [a,b,c] = p;
  if(tool==='distance')return Math.hypot(a[0]-b[0],a[1]-b[1]).toFixed(3)+' m';
  if(tool==='area' && c) return selfIntersects(p)?'Crossed outline':Math.abs(signedArea(p)).toFixed(2)+' m²';
  if(tool==='angle' && c){
    const x=a[0]-b[0],y=a[1]-b[1],u=c[0]-b[0],v=c[1]-b[1];
    if(!(x||y)||!(u||v))return 'Choose distinct points';
    return (Math.atan2(Math.abs(x*v-y*u),x*u+y*v)*180/Math.PI).toFixed(1)+'°';
  }
  return '';
}
export function closest(target:P2,points:P2[]){
  let index=-1,distance=Infinity;
  points.forEach(([x,y],i)=>{
    const d=Math.hypot(target[0]-x,target[1]-y);
    if(d<distance){index=i;distance=d;}
  });
  return {index,distance};
}
export function nearestEdge([x,y]:P2,ring:P2[]){
  return closest([x,y],ring.map(([a,b],i)=>{
    const [c,d]=ring[(i+1)%ring.length],u=c-a,v=d-b;
    const t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v||1)));
    return [a+t*u,b+t*v] as P2;
  })).index;
}
