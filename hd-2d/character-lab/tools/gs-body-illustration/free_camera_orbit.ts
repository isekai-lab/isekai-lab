import { FreeCamera, Vector3 } from "@babylonjs/core";
export type OrbitSnapshot={target:number[];radius:number;azimuthDegrees:number;elevationDegrees:number;activePointers:number};
/** Position orbit for FreeCamera; never rotates in place. */
export class FreeCameraPositionOrbit{
 private pointers=new Map<number,{x:number;y:number}>();private lastSingle:{x:number;y:number}|null=null;private lastPinchDistance:number|null=null;private target=Vector3.Zero();private radius=2.6;private azimuth=0;private elevation=0;
 constructor(private canvas:HTMLCanvasElement,private camera:FreeCamera,private changed:()=>void){canvas.style.touchAction="none";canvas.addEventListener("pointerdown",this.pointerDown,{passive:false});canvas.addEventListener("pointermove",this.pointerMove,{passive:false});canvas.addEventListener("pointerup",this.pointerUp,{passive:false});canvas.addEventListener("pointercancel",this.pointerUp,{passive:false});canvas.addEventListener("wheel",this.wheel,{passive:false});}
 setFromCamera(target:Vector3){this.target.copyFrom(target);const d=this.camera.position.subtract(target);this.radius=Math.max(.08,d.length());this.elevation=Math.asin(Math.max(-1,Math.min(1,d.y/this.radius)));this.azimuth=Math.atan2(d.x,d.z);this.resetGesture();}
 orbitByPixels(dx:number,dy:number){this.azimuth-=dx*.0075;this.elevation=Math.max(-Math.PI*.494,Math.min(Math.PI*.494,this.elevation+dy*.0065));this.apply();this.changed();}
 zoomByScale(scale:number){this.radius=Math.max(.08,Math.min(12,this.radius*scale));this.apply();this.changed();}
 snapshot():OrbitSnapshot{return{target:this.target.asArray(),radius:this.radius,azimuthDegrees:this.azimuth*180/Math.PI,elevationDegrees:this.elevation*180/Math.PI,activePointers:this.pointers.size};}
 private apply(){const c=Math.cos(this.elevation);this.camera.position.set(this.target.x+this.radius*c*Math.sin(this.azimuth),this.target.y+this.radius*Math.sin(this.elevation),this.target.z+this.radius*c*Math.cos(this.azimuth));this.camera.upVector.copyFrom(Vector3.Up());this.camera.setTarget(this.target);this.camera.getViewMatrix();}
 private resetGesture(){this.pointers.clear();this.lastSingle=null;this.lastPinchDistance=null;}
 private pointerDown=(e:PointerEvent)=>{e.preventDefault();try{this.canvas.setPointerCapture(e.pointerId);}catch{/* Synthetic QA pointer streams have no browser capture slot. */}this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(this.pointers.size===1)this.lastSingle={x:e.clientX,y:e.clientY};if(this.pointers.size===2)this.lastPinchDistance=this.distance();};
 private pointerMove=(e:PointerEvent)=>{if(!this.pointers.has(e.pointerId))return;e.preventDefault();this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(this.pointers.size===1){const now={x:e.clientX,y:e.clientY},last=this.lastSingle??now;this.lastSingle=now;this.orbitByPixels(now.x-last.x,now.y-last.y);}else if(this.pointers.size===2){const now=this.distance(),last=this.lastPinchDistance??now;this.lastPinchDistance=now;if(now>2&&last>2)this.zoomByScale(last/now);}};
 private pointerUp=(e:PointerEvent)=>{if(!this.pointers.has(e.pointerId))return;e.preventDefault();this.pointers.delete(e.pointerId);if(this.pointers.size===1){this.lastSingle={...[...this.pointers.values()][0]};this.lastPinchDistance=null;}else if(!this.pointers.size)this.resetGesture();};
 private wheel=(e:WheelEvent)=>{e.preventDefault();this.zoomByScale(Math.exp(Math.max(-100,Math.min(100,e.deltaY))*.003));};
 private distance(){const[a,b]=[...this.pointers.values()];return Math.hypot(a.x-b.x,a.y-b.y);}
}
