"""Generate M012 material-mask and position-normal diagnostics; no source writes."""
from __future__ import annotations
import argparse, hashlib, importlib.util, json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

HERE=Path(__file__).resolve().parent; ROOT=HERE.parents[3]
SOURCE=ROOT/"hd-2d/character-lab/work/shared-art/master-010/implementation/densified-candidate.ply"
SOURCE_SHA="adc7125608b73c95c51b8dea4fd5f9807401cdcecdf97bea0b57508da6c8b72c"
HAND=ROOT/"hd-2d/character-lab/work/shared-art/master-011/implementation/hand-normals.json"
HAND_SHA="f37efcfd233eb84ecbf8656095adada1b0c1c1c58f7f90fb6b30df2234975de7"
MATERIALS={0:("unknown",(125,125,125)),1:("hand_skin",(255,178,132)),2:("exposed_wrist_skin",(239,139,118)),3:("cream_sleeve",(246,225,169)),4:("leather_cuff",(133,72,43)),5:("face_skin",(255,202,162)),6:("blue_cloth",(58,119,190)),7:("red_cape_cloth",(190,55,67)),8:("hair_or_brown_leather",(118,73,52)),9:("gold_trim",(239,183,66)),10:("neutral_light",(211,211,202)),11:("protected_baked_body",(76,58,78))}

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def surface_module():
 p=ROOT/"hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py";s=importlib.util.spec_from_file_location("m012_surface",p);m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m);return m
def oklab(rgb):
 x=np.clip(rgb,0,1);x=np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4)
 l=.4122214708*x[:,0]+.5363325363*x[:,1]+.0514459929*x[:,2];m=.2119034982*x[:,0]+.6806995451*x[:,1]+.1073969566*x[:,2];s=.0883024619*x[:,0]+.2817188376*x[:,1]+.6299787005*x[:,2];l,m,s=np.cbrt(l),np.cbrt(m),np.cbrt(s)
 return np.c_[.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]
def stats(x,scale=1):
 if not len(x): return {"count":0,"p10":None,"median":None,"p90":None}
 q=np.percentile(x,(10,50,90),axis=0)*scale;return {"count":len(x),"p10":np.round(q[0],5).tolist(),"median":np.round(q[1],5).tolist(),"p90":np.round(q[2],5).tolist()}

def classify(p,rgb,hand):
 mat=np.full(len(p),11,np.uint8);mat[hand]=1;r,g,b=rgb.T;v=rgb.max(1);ch=rgb.max(1)-rgb.min(1);warm=(r>g*1.08)&(g>b*.92)
 skin=warm&(r>.52)&(g/np.maximum(r,.02)>.53)&(g/np.maximum(r,.02)<.84)&(b/np.maximum(g,.02)>.56)
 cream=(r>.68)&(g/np.maximum(r,.02)>=.76)&(b/np.maximum(g,.02)>=.62)
 wrist=(~hand)&(abs(p[:,0])>=.34)&(abs(p[:,0])<=.407)&(p[:,1]>=.045)&(p[:,1]<=.215)&(abs(p[:,2])<=.11)
 face=(~hand)&(abs(p[:,0])<=.105)&(p[:,1]>=.255)&(p[:,1]<=.425)&(p[:,2]>=.075)
 visible_face=(~hand)&(abs(p[:,0])<.10)&(p[:,1]>.255)&(p[:,1]<.375)&(p[:,2]>.10)
 masks={"faceSkin":visible_face&(r>.48)&(g>.26)&(r>g*1.03)&(g>b*.98)&(g/r>.48)&(g/r<.86)&(b/g>.52),
        "visibleFaceBrightSkin":visible_face&(r>.70)&(g>.48)&(r>g*1.03)&(g>b*1.02)&(g/r<.86),
        "exposedWristSkin":wrist&(r>.58)&(g>.34)&(r>g*1.12)&(g/r>.54)&(g/r<.80)&(b/g>.55)&(b/g<.90),
        "visibleWristBrightSkin":wrist&(r>.68)&(g>.42)&(r>g*1.10)&(g/r>.56)&(g/r<.80)&(b/g>.56)&(b/g<.90),
        "creamSleeveAtWrist":wrist&cream}
 masks["creamSleeveSpatial"]=(~hand)&(abs(p[:,0])>.18)&(abs(p[:,0])<.355)&(p[:,1]>.075)&(p[:,1]<.235)&(r>.52)&(g/r>.64)&(b/g>.54)&(b/g<.96)
 masks["leatherCuffAtWrist"]=wrist&~masks["exposedWristSkin"]&~masks["creamSleeveAtWrist"]&warm&(r>.20)&(r<.62)&(g/r<.70)
 for name,i in (("faceSkin",5),("exposedWristSkin",2),("creamSleeveAtWrist",3),("creamSleeveSpatial",3),("leatherCuffAtWrist",4)):mat[masks[name]]=i
 known_join=masks["faceSkin"]|masks["exposedWristSkin"]|masks["creamSleeveAtWrist"]|masks["leatherCuffAtWrist"]
 mat[wrist&~known_join]=0
 gold_space=(abs(p[:,0])<.28)|(p[:,1]<-.24)
 conditions=((cream&(v>.72)&(ch<.45),3),((b>r*1.02)&(b>g*.96)&(b>.20),6),((r>.58)&(g>.34)&(b<g*.80)&(r>g*1.12)&(p[:,1]<.255)&gold_space,9),((r>g*1.28)&(r>b*1.10)&(b>g*.92)&(r>.22),7),(warm&(r>.19)&(g/np.maximum(r,.02)<.76),8),((ch<.10)&(v>.52),10))
 for condition,i in conditions:mat[(mat==11)&condition]=i
 # Spatial anchors correct hue ambiguity: head is hair/skin rather than red
 # cloth, outer forearms are sleeve/cuff, and central lower legs are boots.
 mat[(mat==7)&(p[:,1]>.255)&~masks["faceSkin"]]=8
 mat[(mat==7)&(abs(p[:,0])>.28)&(p[:,1]>.05)]=8
 mat[(mat==7)&(p[:,1]<-.25)&(abs(p[:,0])<.22)]=8
 lum=.2126*r+.7152*g+.0722*b;protected=(lum<.155)|(face&(lum<.34)&~masks["faceSkin"])|((mat==9)&(lum<.31))|(mat==0)
 protected|=face&~masks["faceSkin"]&((b>r*.90)|((ch<.12)&(v>.55)))
 masks.update({"wristRoi":wrist,"faceRoi":face,"protectedSemanticDetailInitial":protected})
 return mat,protected,masks

def pca(points,near):
 out=np.empty((len(points),3));plan=np.empty(len(points));curve=np.empty(len(points))
 for a in range(0,len(points),2048):
  z=points[near[a:a+2048]];z-=z.mean(1,keepdims=True);c=np.einsum('bni,bnj->bij',z,z)/(z.shape[1]-1);w,v=np.linalg.eigh(c);out[a:a+len(z)]=v[:,:,0];plan[a:a+len(z)]=np.clip((w[:,1]-w[:,0])/np.maximum(w[:,2],1e-12),0,1);curve[a:a+len(z)]=w[:,0]/np.maximum(w.sum(1),1e-12)
 return out,plan,curve
def visibility(points,spacing):
 dirs=np.array(((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)),float);vote=np.zeros_like(points);count=np.zeros(len(points),np.uint8);grid=384
 for d in dirs:
  ax=np.argmax(abs(d));uv=points[:,[i for i in range(3) if i!=ax]];lo=uv.min(0);hi=uv.max(0);cell=np.clip(((uv-lo)/np.maximum(hi-lo,1e-9)*(grid-1)).astype(int),0,grid-1);flat=cell[:,1]*grid+cell[:,0];depth=points@d;front=np.full(grid*grid,-np.inf);np.maximum.at(front,flat,depth);seen=front[flat]-depth<=np.maximum(.005,spacing*2.25);vote[seen]+=d;count[seen]+=1
 return vote,count
def normals_for(p,body):
 x=p[body];tree=cKDTree(x);ds,ns=tree.query(x,k=18,workers=1);_,nl=tree.query(x,k=46,workers=1);a,ps,cs=pca(x,ns);b,pl,cl=pca(x,nl);dot=np.einsum('ij,ij->i',a,b);b[dot<0]*=-1;agree=abs(dot);n=a+b;n/=np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-12);spacing=np.median(ds[:,1:7],1);vote,vc=visibility(x,spacing);direct=np.linalg.norm(vote,axis=1)>.25;n[np.einsum('ij,ij->i',n,vote)<0]*=-1;oriented=direct.copy();source=np.zeros(len(x),np.uint8);source[direct]=1
 for _ in range(8):
  changed=0
  for row in np.where(~oriented)[0]:
   valid=ns[row,1:][oriented[ns[row,1:]]]
   if len(valid)<3:continue
   mean=(n[valid]*np.minimum(ps[valid],.8)[:,None]).sum(0)
   if np.linalg.norm(mean)<.15:continue
   if n[row]@mean<0:n[row]*=-1
   oriented[row]=1;source[row]=2;changed+=1
  if not changed:break
 score=np.clip(np.median(spacing)*3/np.maximum(spacing,1e-9),0,1);conf=np.sqrt(ps*pl)*agree*score;conf*=np.where(source==1,np.clip(vc/2,.45,1),np.where(source==2,.55,0));return {"normal":n.astype('f4'),"confidence":conf.astype('f4'),"source":source,"near":ns,"spacing":spacing,"planSmall":ps,"planLarge":pl,"agreement":agree,"viewCount":vc,"curvature":cs}

def projection(p,mat,protected,path,view,select=None):
 cfg={"front":((0,1),2,1),"back":((0,1),2,-1),"left":((2,1),0,-1),"right":((2,1),0,1),"top":((0,2),1,1),"bottom":((0,2),1,-1)};axes,da,sgn=cfg[view];ids=np.where(np.ones(len(p),bool) if select is None else select)[0];q=p[ids];lo=q[:,axes].min(0);hi=q[:,axes].max(0);span=np.maximum(hi-lo,1e-8);size=620;margin=25;s=min((size-2*margin)/span);xy=(q[:,axes]-lo)*s;xy[:,1]=span[1]*s-xy[:,1];xy+=np.array([margin+(size-2*margin-span[0]*s)/2,margin+(size-2*margin-span[1]*s)/2]);order=np.argsort(q[:,da]*sgn);im=Image.new('RGB',(size,size),(229,223,211));d=ImageDraw.Draw(im,'RGBA');rad=2 if select is None else 3
 for j in order:
  row=ids[j];c=MATERIALS[int(mat[row])][1];x,y=xy[j];d.ellipse((x-rad,y-rad,x+rad,y+rad),fill=(*c,215));
  if protected[row]:d.ellipse((x-1,y-1,x+1,y+1),fill=(18,16,22,235))
 d.text((8,8),view,fill=(30,25,30));im.save(path)

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--out-dir',type=Path,required=True);out=ap.parse_args().out_dir.resolve()
 if out.exists():raise FileExistsError(out)
 if sha(SOURCE)!=SOURCE_SHA or sha(HAND)!=HAND_SHA:raise RuntimeError('sealed input drift')
 surf=surface_module();data,_,_=surf.read_ply(SOURCE);arr=surf.arrays(data);p=np.c_[data['x'],data['y'],data['z']].astype(float);rgb=np.asarray(arr['rgb'],float)
 hs=json.loads(HAND.read_text());hi=np.array(hs['mask']['indices']);hand=np.zeros(len(data),bool);hand[hi]=1;mat,protected,masks=classify(p,rgb,hand);body=np.where(~hand)[0];nf=normals_for(p,body)
 normal=np.zeros((len(data),3),'f4');conf=np.zeros(len(data),'f4');source=np.zeros(len(data),np.uint8);normal[body]=nf['normal'];conf[body]=nf['confidence'];source[body]=nf['source'];normal[hi]=np.asarray(hs['normals']['xyz'],'f4');conf[hi]=.2+.8*np.asarray(hs['normals']['lightingReliability'],'f4');source[hi]=3
 # Preserve top local-colour residuals without excluding all face.
 local=np.median(rgb[body][nf['near'][:,1:10]],1);res=np.linalg.norm(rgb[body]-local,axis=1);protected[body[res>np.percentile(res,88)]]=1
 unit=np.abs(np.linalg.norm(normal[conf>0],axis=1)-1)
 if len(data)!=38245 or len(hi)!=5172 or unit.max()>2e-5:raise RuntimeError('field invariant failed')
 out.mkdir(parents=True);diag=out/'mask-diagnostics';diag.mkdir()
 for v in ('front','back','left','right','top','bottom'):projection(p,mat,protected,diag/f'whole-{v}.png',v)
 rois={'face':masks['faceRoi'],'left-wrist':masks['wristRoi']&(p[:,0]<0),'right-wrist':masks['wristRoi']&(p[:,0]>0)}
 for name,sel in rois.items():projection(p,mat,protected,diag/f'close-{name}-front.png','front',sel);projection(p,mat,protected,diag/f'close-{name}-side.png','left' if name=='face' else 'top',sel)
 dtype=np.dtype([('normal','<f4',(3,)),('confidence','<f4'),('material','u1'),('normal_source','u1'),('protected','u1'),('padding','u1')]);fields=np.zeros(len(data),dtype);fields['normal']=normal;fields['confidence']=conf;fields['material']=mat;fields['normal_source']=source;fields['protected']=protected;fp=out/'geometry-fields.bin';fp.write_bytes(fields.tobytes())
 rows={MATERIALS[k][0]:np.where(mat==k)[0].tolist() for k in MATERIALS};rows['protected_semantic_detail']=np.where(protected)[0].tolist();(out/'mask-rows.json').write_text(json.dumps(rows,separators=(',',':'))+'\n');lab=oklab(rgb)
 ms={};
 for k,(name,color) in MATERIALS.items():
  z=mat==k;ms[name]={"id":k,"diagnosticColorRgb8":color,"sourceRgb8":stats(rgb[z],255),"sourceOklab":stats(lab[z]),"protectedRows":int((z&protected).sum()),"normalConfidence":stats(conf[z])}
 declared={name:{"rows":int(z.sum()),"rowIndexSha256":hashlib.sha256(np.where(z)[0].astype('<u4').tobytes()).hexdigest(),"sourceRgb8":stats(rgb[z],255),"sourceOklab":stats(lab[z])} for name,z in masks.items()}
 regions={'all_body':~hand,'hand':hand,'face_roi':masks['faceRoi'],'left_wrist_roi':masks['wristRoi']&(p[:,0]<0),'right_wrist_roi':masks['wristRoi']&(p[:,0]>0),'cape_red':mat==7,'hair_brown_leather':mat==8}
 ns={name:{"rows":int(z.sum()),"confidence":stats(conf[z]),"unresolved":int((z&(source==0)).sum()),"direct":int((z&(source==1)).sum()),"propagated":int((z&(source==2)).sum()),"trustedHand":int((z&(source==3)).sum())} for name,z in regions.items()}
 receipt={"status":"mask_and_normal_diagnostics_ready_pending_parent_inspection","source":{"path":str(SOURCE.relative_to(ROOT)),"sha256":SOURCE_SHA,"rows":len(data)},"handNormals":{"path":str(HAND.relative_to(ROOT)),"sha256":HAND_SHA,"rows":len(hi)},"method":{"bodyNormals":"two-scale position-kNN PCA; six current-GS front-envelope sign votes then oriented-neighbor propagation; no covariance or primitive normals","materials":"declared conservative spatial/color masks; nonhand is never a material label","detailProtection":"dark rows, explicit dark face non-skin rows, dark gold borders, top 12% local RGB residual","nonclaims":["heuristic masks are not semantic ground truth","confidence-bearing normals are not calibrated surface truth","no delight/base colour generated yet"]},"fields":{"path":fp.name,"sha256":sha(fp),"bytes":fp.stat().st_size,"strideBytes":20},"maskRows":{"path":"mask-rows.json","sha256":sha(out/'mask-rows.json')},"materialStats":ms,"declaredMaskStats":declared,"normalStats":ns,"normalDiagnostics":{"maximumUnitLengthError":float(unit.max()),"bodyScaleAgreement":stats(nf['agreement']),"bodyPlanaritySmall":stats(nf['planSmall']),"bodyPlanarityLarge":stats(nf['planLarge']),"bodyLocalSpacing":stats(nf['spacing']),"bodyViewVoteCounts":{str(x):int((nf['viewCount']==x).sum()) for x in range(7)},"normalSourceCounts":{"unresolved":int((source==0).sum()),"direct":int((source==1).sum()),"propagated":int((source==2).sum()),"trustedHand":int((source==3).sum())}},"diagnosticImages":sorted(str(x.relative_to(out)) for x in diag.glob('*.png')),"colourBridgeFrozen":False,"runtimeBuilt":False}
 (out/'mask-normal-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps({"status":receipt['status'],"fieldsSha256":receipt['fields']['sha256'],"materialCounts":{n:v['sourceRgb8']['count'] for n,v in ms.items()},"normalSourceCounts":receipt['normalDiagnostics']['normalSourceCounts'],"diagnosticImages":len(receipt['diagnosticImages'])},indent=2))
if __name__=='__main__':main()
