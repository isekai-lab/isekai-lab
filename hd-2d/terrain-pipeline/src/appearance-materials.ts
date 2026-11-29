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
const baseMaterial=(name:string,scene:Scene)=>{const material=new StandardMaterial(name,scene);material.specularColor.set(0,0,0);material.emissiveColor.set(0,0,0);return material;};
export function createCaveTriplanarMaterial(name:string,scene:Scene,rock:Texture,earth:Texture):StandardMaterial{const material=baseMaterial(name,scene);material.backFaceCulling=false;new CaveTriplanarPlugin(material,rock,earth);return material;}
export function createWorldTriplanarMaterial(name:string,scene:Scene,texture:Texture,density:number):StandardMaterial{const material=baseMaterial(name,scene);new SingleTextureTriplanarPlugin(material,texture,density);return material;}
export function createSlopeBlendTriplanarMaterial(name:string,scene:Scene,wall:Texture,top:Texture,density:number):StandardMaterial{const material=baseMaterial(name,scene);new SlopeBlendTriplanarPlugin(material,wall,top,density);return material;}
