import { MaterialPluginBase, ShaderLanguage, StandardMaterial, Texture } from "@babylonjs/core";
import type { BaseTexture, MaterialDefines, Scene, SubMesh, UniformBuffer } from "@babylonjs/core";

const triFunction = `
vec3 appearanceTriSample(sampler2D source, vec3 point, float density, vec3 weights) {
  vec3 x = texture2D(source, point.zy * density).rgb;
  vec3 y = texture2D(source, point.xz * density).rgb;
  vec3 z = texture2D(source, point.xy * density).rgb;
  return x * weights.x + y * weights.y + z * weights.z;
}
`;
class CaveTriplanarPlugin extends MaterialPluginBase {
  private readonly rock: Texture; private readonly earth: Texture;
  constructor(material: StandardMaterial, rock: Texture, earth: Texture) { super(material,"cave-world-triplanar",120,{APPEARANCE_CAVE_TRIPLANAR:false},true,true); this.rock=rock; this.earth=earth; }
  override getClassName():string{return "CaveTriplanarPlugin";}
  override isCompatible(language: ShaderLanguage): boolean { return language===ShaderLanguage.GLSL; }
  override getSamplers(samplers:string[]):void { samplers.push("caveRockSampler","caveEarthSampler"); }
  override getActiveTextures(textures:BaseTexture[]):void { textures.push(this.rock,this.earth); }
  override hasTexture(texture:BaseTexture):boolean { return texture===this.rock||texture===this.earth; }
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void { subMesh.effect?.setTexture("caveRockSampler",this.rock); subMesh.effect?.setTexture("caveEarthSampler",this.earth); }
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines & {APPEARANCE_CAVE_TRIPLANAR:boolean}).APPEARANCE_CAVE_TRIPLANAR=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null { if(language!==ShaderLanguage.GLSL||type!=="fragment")return null; return {CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D caveRockSampler; uniform sampler2D caveEarthSampler; ${triFunction}`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 caveWeights=pow(abs(normalize(normalW)),vec3(4.0)); caveWeights/=max(caveWeights.x+caveWeights.y+caveWeights.z,0.0001);
vec3 caveRock=appearanceTriSample(caveRockSampler,vPositionW,0.18,caveWeights); vec3 caveEarth=appearanceTriSample(caveEarthSampler,vPositionW,0.24,caveWeights);
baseColor.rgb=mix(caveRock,caveEarth,smoothstep(0.35,0.78,normalize(normalW).y));
`}; }
}
class SingleTextureTriplanarPlugin extends MaterialPluginBase {
  private readonly texture:Texture; private readonly density:number;
  constructor(material:StandardMaterial,texture:Texture,density:number){super(material,"world-triplanar",120,{APPEARANCE_WORLD_TRIPLANAR:false},true,true);this.texture=texture;this.density=density;}
  override getClassName():string{return "SingleTextureTriplanarPlugin";}
  override isCompatible(language:ShaderLanguage):boolean{return language===ShaderLanguage.GLSL;}
  override getSamplers(samplers:string[]):void{samplers.push("worldTriSampler");} override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.texture);} override hasTexture(texture:BaseTexture):boolean{return texture===this.texture;}
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void{subMesh.effect?.setTexture("worldTriSampler",this.texture);subMesh.effect?.setFloat("worldTriDensity",this.density);} override getUniforms():{externalUniforms:string[]}{return{externalUniforms:["worldTriDensity"]};}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines & {APPEARANCE_WORLD_TRIPLANAR:boolean}).APPEARANCE_WORLD_TRIPLANAR=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null{if(language!==ShaderLanguage.GLSL||type!=="fragment")return null;return{CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D worldTriSampler; uniform float worldTriDensity; ${triFunction}`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 worldTriWeight=pow(abs(normalize(normalW)),vec3(4.0)); worldTriWeight/=max(worldTriWeight.x+worldTriWeight.y+worldTriWeight.z,0.0001); baseColor.rgb=appearanceTriSample(worldTriSampler,vPositionW,worldTriDensity,worldTriWeight);
`};}
}
class SlopeBlendTriplanarPlugin extends MaterialPluginBase {
  private readonly wall:Texture;private readonly top:Texture;private readonly density:number;
  constructor(material:StandardMaterial,wall:Texture,top:Texture,density:number){super(material,"slope-blend-triplanar",121,{APPEARANCE_SLOPE_BLEND:false},true,true);this.wall=wall;this.top=top;this.density=density;}
  override getClassName():string{return "SlopeBlendTriplanarPlugin";}
  override isCompatible(language:ShaderLanguage):boolean{return language===ShaderLanguage.GLSL;} override getSamplers(samplers:string[]):void{samplers.push("slopeWallSampler","slopeTopSampler");} override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.wall,this.top);} override hasTexture(texture:BaseTexture):boolean{return texture===this.wall||texture===this.top;}
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void{subMesh.effect?.setTexture("slopeWallSampler",this.wall);subMesh.effect?.setTexture("slopeTopSampler",this.top);subMesh.effect?.setFloat("slopeDensity",this.density);} override getUniforms():{externalUniforms:string[]}{return{externalUniforms:["slopeDensity"]};}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines & {APPEARANCE_SLOPE_BLEND:boolean}).APPEARANCE_SLOPE_BLEND=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null{if(language!==ShaderLanguage.GLSL||type!=="fragment")return null;return{CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D slopeWallSampler; uniform sampler2D slopeTopSampler; uniform float slopeDensity; ${triFunction}`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 slopeWeight=pow(abs(normalize(normalW)),vec3(4.0)); slopeWeight/=max(slopeWeight.x+slopeWeight.y+slopeWeight.z,0.0001); vec3 slopeWall=appearanceTriSample(slopeWallSampler,vPositionW,slopeDensity,slopeWeight); vec3 slopeTop=appearanceTriSample(slopeTopSampler,vPositionW,slopeDensity,slopeWeight); baseColor.rgb=mix(slopeWall,slopeTop,smoothstep(0.35,0.78,normalize(normalW).y));
`};}
}
const BONDED_CELL: readonly [number,number,number]=[.65,.26,.6];
const fraction=(value:number)=>value-Math.floor(value);
/** World-locked cell identity shared by altar top and side shading. */
export function bondedStoneCellAt(point:readonly [number,number,number]):{cell:[number,number,number];family:0|1|2}{
  const course=Math.floor(point[1]/BONDED_CELL[1]),odd=((course%2)+2)%2,cell:[number,number,number]=[Math.floor((point[0]+odd*BONDED_CELL[0]*.5)/BONDED_CELL[0]),course,Math.floor((point[2]+odd*BONDED_CELL[2]*.5)/BONDED_CELL[2])],value=fraction(Math.sin(cell[0]*12.9898+cell[1]*78.233+cell[2]*37.719)*43758.5453);
  return{cell,family:Math.min(2,Math.floor(value*3)) as 0|1|2};
}
class BondedStonePlugin extends MaterialPluginBase {
  private readonly texture:Texture;
  constructor(material:StandardMaterial,texture:Texture){super(material,"bonded-stone-world-cells",123,{APPEARANCE_BONDED_STONE:false},true,true);this.texture=texture;}
  override getClassName():string{return "BondedStonePlugin";}
  override isCompatible(language:ShaderLanguage):boolean{return language===ShaderLanguage.GLSL;}
  override getSamplers(samplers:string[]):void{samplers.push("bondedStoneSampler");}
  override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.texture);}
  override hasTexture(texture:BaseTexture):boolean{return texture===this.texture;}
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void{subMesh.effect?.setTexture("bondedStoneSampler",this.texture);}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines&{APPEARANCE_BONDED_STONE:boolean}).APPEARANCE_BONDED_STONE=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null{if(language!==ShaderLanguage.GLSL||type!=="fragment")return null;return{CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D bondedStoneSampler; ${triFunction}
float bondedHash(vec3 cell){return fract(sin(dot(cell,vec3(12.9898,78.233,37.719)))*43758.5453);}
`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 bondedSize=vec3(0.65,0.26,0.60); float bondedCourse=floor(vPositionW.y/bondedSize.y); float bondedOdd=mod(mod(bondedCourse,2.0)+2.0,2.0);
vec3 bondedShift=vec3(bondedOdd*bondedSize.x*0.5,0.0,bondedOdd*bondedSize.z*0.5); vec3 bondedCell=floor((vPositionW+bondedShift)/bondedSize); vec3 bondedLocal=fract((vPositionW+bondedShift)/bondedSize);
float bondedFamily=floor(bondedHash(bondedCell)*3.0); vec3 bondedWhite=vec3(0.76,0.73,0.66),bondedGray=vec3(0.57,0.58,0.55),bondedOchre=vec3(0.68,0.57,0.40); vec3 bondedColor=bondedFamily<1.0?bondedWhite:(bondedFamily<2.0?bondedGray:bondedOchre);
vec3 bondedWeight=pow(abs(normalize(normalW)),vec3(6.0)); bondedWeight/=max(bondedWeight.x+bondedWeight.y+bondedWeight.z,0.0001); vec3 bondedEdge=min(bondedLocal,1.0-bondedLocal); float bondedJoint=bondedWeight.x*min(bondedEdge.y,bondedEdge.z)+bondedWeight.y*min(bondedEdge.x,bondedEdge.z)+bondedWeight.z*min(bondedEdge.x,bondedEdge.y); float bondedMortar=1.0-smoothstep(0.035,0.075,bondedJoint);
vec3 bondedMicro=appearanceTriSample(bondedStoneSampler,vPositionW,0.42,bondedWeight); float bondedQuiet=mix(0.93,1.07,dot(bondedMicro,vec3(0.299,0.587,0.114))); baseColor.rgb=mix(bondedColor*bondedQuiet,vec3(0.29,0.28,0.25),bondedMortar*0.82);
`};}
}
const baseMaterial=(name:string,scene:Scene)=>{const material=new StandardMaterial(name,scene);material.specularColor.set(0,0,0);material.emissiveColor.set(0,0,0);return material;};
export function createCaveTriplanarMaterial(name:string,scene:Scene,rock:Texture,earth:Texture):StandardMaterial{const material=baseMaterial(name,scene);material.backFaceCulling=false;new CaveTriplanarPlugin(material,rock,earth);return material;}
export function createWorldTriplanarMaterial(name:string,scene:Scene,texture:Texture,density:number):StandardMaterial{const material=baseMaterial(name,scene);new SingleTextureTriplanarPlugin(material,texture,density);return material;}
export function createSlopeBlendTriplanarMaterial(name:string,scene:Scene,wall:Texture,top:Texture,density:number):StandardMaterial{const material=baseMaterial(name,scene);new SlopeBlendTriplanarPlugin(material,wall,top,density);return material;}
export function createBondedStoneMaterial(name:string,scene:Scene,texture:Texture):StandardMaterial{const material=baseMaterial(name,scene);new BondedStonePlugin(material,texture);return material;}
