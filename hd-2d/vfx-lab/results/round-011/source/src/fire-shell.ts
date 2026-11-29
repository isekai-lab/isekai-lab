import { Scene } from '@babylonjs/core/scene.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';

export type FireShellLayer=1|2;
export type FireShellSpec={role:'orb-fire-shell-inner'|'orb-fire-shell-outer';diameters:[number,number,number];variation:number;flow:number};
export type FireFlightShellSpec={role:'orb-flight-shell-inner'|'orb-flight-shell-outer';diameters:[number,number,number];variation:number;spin:number};

/** Nested curved flight heads, elongated on the X travel axis rather than billboards. */
export function fireFlightShellLayout(layers:FireShellLayer):FireFlightShellSpec[]{
 const inner:FireFlightShellSpec={role:'orb-flight-shell-inner',diameters:[.2816,.1792,.1792],variation:.21,spin:15};
 const outer:FireFlightShellSpec={role:'orb-flight-shell-outer',diameters:[.368,.2304,.2304],variation:.69,spin:-10.5};
 return layers===1?[inner]:[inner,outer];
}

/** The two shells deliberately leave enough space for the target to read through holes. */
export function fireShellLayout(layers:FireShellLayer):FireShellSpec[]{
 const inner:FireShellSpec={role:'orb-fire-shell-inner',diameters:[1.5,2.25,1.05],variation:.19,flow:1};
 const outer:FireShellSpec={role:'orb-fire-shell-outer',diameters:[1.8,2.63,1.27],variation:.67,flow:-.72};
 return layers===1?[inner]:[inner,outer];
}

/** Matches main.ts' analytic recoil/sag displacement of the unanchored torso. */
export function fireShellFollowOffset(recoil:number,sag:number){return new Vector3(recoil*.48+sag*.1,-recoil*.13-sag*.18,0);}

export function fireShellMaterial(scene:Scene,name:string,variation:number,flow:number,track:(m:Material)=>void){
 const key='vfxFireOrbObjectShell';
 if(!Effect.ShadersStore[`${key}VertexShader`]){
  Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 world;uniform mat4 worldViewProjection;uniform float time;uniform float variation;uniform float flow;uniform float stormAngle;uniform float stormTwist;uniform float stormSpread;varying vec3 vObject;varying vec3 vWorld;float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+31.32);return fract((p.x+p.y)*p.z);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}void main(){vec3 p=position;float rise=time*abs(flow)*1.35;float a=n(p*4.2+vec3(variation*9.,-rise,rise*.31));float b=n(p*8.7+vec3(rise*1.45,variation*17.,-rise*.43));float d=(a-.5)*.055+(b-.5)*.022;float y=clamp(p.y+.5,0.,1.);float twist=stormTwist*(y-.18)*(1.18+variation*.22);float c=cos(twist),s=sin(twist);p.xz=mat2(c,-s,s,c)*p.xz;float az=atan(p.z,p.x);float swept=pow(max(0.,sin(az*3.-y*9.-stormAngle*1.7+variation*6.)),3.)*smoothstep(.08,.86,y)*stormSpread;vec3 outward=normalize(vec3(p.x,.28+y*.72,p.z));vec3 q=p+normalize(p)*d+outward*swept*.22;q.x+=stormTwist*y*y*(.07+.03*variation)+stormSpread*(y-.28)*(.04+.05*sin(y*7.+stormAngle));q.z+=sin(y*10.+variation*13.+stormAngle)*stormSpread*.05*y;vObject=q;vWorld=(world*vec4(q,1.)).xyz;gl_Position=worldViewProjection*vec4(q,1.);}`;
  Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vObject;varying vec3 vWorld;uniform float time;uniform float opacity;uniform float variation;uniform float flow;float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+31.32);return fract((p.x+p.y)*p.z);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}void main(){vec3 p=normalize(vObject);float rise=time*abs(flow)*1.52;vec3 q=p*vec3(3.3,2.25,3.3)+vec3(variation*13.,-rise,rise*.28);float large=n(q),fine=n(q*2.37+vec3(rise*1.4,variation*19.,-rise*.51)),curl=n(q.yzx*1.71+vec3(-rise*.45,rise,variation*7.));float upward=smoothstep(-.86,.83,p.y),outer=step(.5,variation),tongues=.5+.5*sin(atan(p.z,p.x)*7.+p.y*8.+large*5.+time*flow*3.);float density=large*.62+fine*.25+curl*.13+upward*.08;float body=smoothstep(mix(.42,.48,outer),mix(.62,.61,outer),density);float holes=1.-smoothstep(.69,.88,fine*.64+curl*.42);float crown=smoothstep(-.94,-.58,p.y)*(1.-smoothstep(.82,1.02,p.y));float tongueMask=mix(.84, smoothstep(.34,.71,tongues)*.72+.22,outer);float coverage=body*holes*crown*tongueMask;float heat=clamp(.28+upward*.42+large*.28+fine*.18,0.,1.);vec3 red=vec3(.48,.012,.001),orange=vec3(1.,.12,.006),gold=vec3(1.,.48,.035),hot=vec3(1.,.88,.32);vec3 color=mix(red,orange,smoothstep(.16,.44,heat));color=mix(color,gold,smoothstep(.43,.72,heat));color=mix(color,hot,smoothstep(.73,.98,heat));float alpha=coverage*opacity;if(coverage<.025||alpha<.002)discard;gl_FragColor=vec4(color*(.5+.5*coverage),alpha);}`;
 }
 const material=new ShaderMaterial(name,scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','world','time','opacity','variation','flow','stormAngle','stormTwist','stormSpread'],needAlphaBlending:true});
 material.backFaceCulling=true;material.alphaMode=Constants.ALPHA_ADD;material.disableDepthWrite=true;material.setFloat('variation',variation);material.setFloat('flow',flow);material.setFloat('opacity',0);material.setFloat('stormAngle',0);material.setFloat('stormTwist',0);material.setFloat('stormSpread',0);track(material);return material;
}

export function fireFlightShellMaterial(scene:Scene,name:string,variation:number,spin:number,track:(m:Material)=>void){
 const key='vfxFireOrbFlightCurvedShell';
 if(!Effect.ShadersStore[`${key}VertexShader`]){
  Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 worldViewProjection;uniform float time;uniform float variation;uniform float spin;varying vec3 vP;float h(vec3 p){return fract(sin(dot(p,vec3(17.13,51.71,13.37)))*43758.5);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float x00=mix(h(i),h(i+vec3(1.,0.,0.)),f.x);float x10=mix(h(i+vec3(0.,1.,0.)),h(i+vec3(1.,1.,0.)),f.x);float x01=mix(h(i+vec3(0.,0.,1.)),h(i+vec3(1.,0.,1.)),f.x);float x11=mix(h(i+vec3(0.,1.,1.)),h(i+vec3(1.,1.,1.)),f.x);float y0=mix(x00,x10,f.y);float y1=mix(x01,x11,f.y);return mix(y0,y1,f.z);}void main(){vec3 p=position;float a=time*spin;float c=cos(a),s=sin(a);p.yz=mat2(c,-s,s,c)*p.yz;float q=n(p*7.+vec3(time*4.,variation*13.,-time*3.));float nose=smoothstep(-.5,.5,p.x),tail=1.-nose;float tongues=pow(max(0.,sin(atan(p.z,p.y)*5.+p.x*9.+a*1.7+q*5.)),3.)*(.25+.75*tail);p.x-=tail*(.12+.22*tongues);p.yz*=1.+tongues*(.22+.18*variation);p+=normalize(p)*((q-.5)*.09+tongues*.045);vP=p;gl_Position=worldViewProjection*vec4(p,1.);}`;
  Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vP;uniform float time;uniform float opacity;uniform float variation;uniform float spin;float h(vec3 p){return fract(sin(dot(p,vec3(17.13,51.71,13.37)))*43758.5);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float x00=mix(h(i),h(i+vec3(1.,0.,0.)),f.x);float x10=mix(h(i+vec3(0.,1.,0.)),h(i+vec3(1.,1.,0.)),f.x);float x01=mix(h(i+vec3(0.,0.,1.)),h(i+vec3(1.,0.,1.)),f.x);float x11=mix(h(i+vec3(0.,1.,1.)),h(i+vec3(1.,1.,1.)),f.x);float y0=mix(x00,x10,f.y);float y1=mix(x01,x11,f.y);return mix(y0,y1,f.z);}void main(){float q=n(vP*8.+vec3(time*5.,variation*17.,-time*4.));float rim=1.-smoothstep(.28,.63,length(vP.yz));float torn=smoothstep(.42,.72,q+rim*.25);float a=torn*opacity*(.32+.68*rim);if(a<.012)discard;vec3 red=vec3(.36,.006,.001),orange=vec3(1.,.11,.004),hot=vec3(1.,.82,.24);vec3 c=mix(red,orange,smoothstep(.18,.56,q+rim*.22));c=mix(c,hot,smoothstep(.58,.91,q+rim*.35));gl_FragColor=vec4(c,a);}`;
 }
 const m=new ShaderMaterial(name,scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','time','opacity','variation','spin'],needAlphaBlending:true});
 m.backFaceCulling=false;m.alphaMode=Constants.ALPHA_ADD;m.disableDepthWrite=true;m.setFloat('variation',variation);m.setFloat('spin',spin);m.setFloat('opacity',0);track(m);return m;
}
