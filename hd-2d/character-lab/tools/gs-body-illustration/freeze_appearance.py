"""Freeze the approved V4 approximate-base, skin bridge and brush attributes."""
from __future__ import annotations
import argparse, hashlib, importlib.util, json, sys
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
from generate_fields import MATERIALS, oklab, sha, stats

HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[3]
SOURCE=ROOT/"hd-2d/character-lab/work/shared-art/master-010/implementation/densified-candidate.ply";SOURCE_SHA="adc7125608b73c95c51b8dea4fd5f9807401cdcecdf97bea0b57508da6c8b72c"
V4=ROOT/"hd-2d/character-lab/work/shared-art/master-012/implementation/mask-v4";FIELDS_SHA="129aff8489d1471f2a3777301fb366756d6e5d59652ec9ff91a413abfc35adec"
GEOM_DTYPE=np.dtype([('normal','<f4',(3,)),('confidence','<f4'),('material','u1'),('normal_source','u1'),('protected','u1'),('padding','u1')])
APP_DTYPE=np.dtype([('normal','<f4',(3,)),('confidence','<f4'),('base_rgb','u1',(3,)),('material','u1'),('protected','u1'),('eligibility','u1'),('brush_width','u1'),('brush_opacity','u1'),('normal_source','u1'),('padding','u1',(7,))])
def surface_module():
 p=ROOT/"hd-2d/character-lab/tools/gs-surface-init/gs_surface_init.py";s=importlib.util.spec_from_file_location('m012_freeze_surface',p);m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m);return m
def linear(rgb):return np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
def srgb(rgb):return np.where(rgb<=.0031308,rgb*12.92,1.055*np.maximum(rgb,0)**(1/2.4)-.055)
def main():
 ap=argparse.ArgumentParser();ap.add_argument('--out-dir',type=Path,required=True);a=ap.parse_args();out=a.out_dir.resolve()
 if out.exists():raise FileExistsError(out)
 if sha(SOURCE)!=SOURCE_SHA or sha(V4/'geometry-fields.bin')!=FIELDS_SHA:raise RuntimeError('approved V4 drift')
 surf=surface_module();data,_,_=surf.read_ply(SOURCE);arr=surf.arrays(data);p=np.c_[data['x'],data['y'],data['z']];original=np.clip(np.asarray(arr['rgb'],float),0,1);g=np.fromfile(V4/'geometry-fields.bin',GEOM_DTYPE)
 if len(g)!=38245:raise RuntimeError('field row drift')
 base=original.copy();lin=linear(original);luma=lin@np.array([.2126,.7152,.0722]);material=g['material'];protected=g['protected'].astype(bool)
 material_receipt={};factor_all=np.ones(len(g))
 for mid,(name,_) in MATERIALS.items():
  ids=np.where(material==mid)[0]
  if mid in (0,11) or len(ids)<8:
   material_receipt[name]={"rows":len(ids),"changedBaseRows":0,"shadeFactor":stats(np.ones(len(ids)))};continue
  k=min(23,len(ids));tree=cKDTree(p[ids]);_,near=tree.query(p[ids],k=k,workers=1);local=np.median(lin[ids][near],axis=1);local_luma=local@np.array([.2126,.7152,.0722]);anchor=float(np.median(local_luma));factor=np.clip(local_luma/max(anchor,1e-8),.88,1.10);factor_all[ids]=factor
  candidate=lin[ids]/factor[:,None];candidate_srgb=np.clip(srgb(candidate),0,1);candidate_srgb[protected[ids]]=original[ids][protected[ids]]
  # Preserve the material median brightness to avoid a global jump.
  before=float(np.median(luma[ids]));after=float(np.median(linear(candidate_srgb)@np.array([.2126,.7152,.0722])));scale=np.clip(before/max(after,1e-8),.98,1.02);candidate_srgb=np.clip(srgb(linear(candidate_srgb)*scale),0,1);candidate_srgb[protected[ids]]=original[ids][protected[ids]];base[ids]=candidate_srgb
  material_receipt[name]={"rows":len(ids),"changedBaseRows":int(np.count_nonzero(np.max(abs(base[ids]-original[ids]),axis=1)>1/255)),"shadeFactor":stats(factor),"medianLinearLumaBefore":before,"medianLinearLumaAfter":float(np.median(linear(base[ids])@np.array([.2126,.7152,.0722])))}

 # Approved skin anchor: visible bright face subset only, never mixed face/wrist median.
 masks=json.loads((V4/'mask-rows.json').read_text());receipt_v4=json.loads((V4/'mask-normal-receipt.json').read_text());bright_face=np.asarray(receipt_v4['declaredMaskStats']['visibleFaceBrightSkin']['sourceRgb8']['median'])/255
 hand=np.asarray(masks['hand_skin'],dtype=np.int64);u=np.clip((np.abs(p[hand,0])-.39)/.11,0,1);blend=.65-.20*u;pre=base[hand].copy();base[hand]=pre*(1-blend[:,None])+bright_face*blend[:,None]
 before_lab=oklab(pre);after_lab=oklab(base[hand]);delta_l=abs(after_lab[:,0]-before_lab[:,0]);
 if float(delta_l.max())>.06+1e-7:raise RuntimeError('skin bridge exceeds frozen delta-L bound')
 # Unknown/protected/detail rows remain source exact after every operation.
 exact=protected|(material==0)|(material==11);base[exact]=original[exact]
 base8=np.clip(np.rint(base*255),0,255).astype(np.uint8)

 base_elig=np.array([0,.50,.34,.26,.30,.22,.24,.25,.22,.18,.16,.07]);conf=np.clip(g['confidence'],0,1);elig=base_elig[material]*(.18+.82*conf);elig[protected]*=.08;elig[material==0]=0
 width=np.clip(.42+.48*elig+.10*conf,.35,1);opacity=np.clip(.30+.62*elig,.22,.92);opacity[protected]*=.22
 app=np.zeros(len(g),APP_DTYPE);app['normal']=g['normal'];app['confidence']=conf;app['base_rgb']=base8;app['material']=material;app['protected']=g['protected'];app['eligibility']=np.rint(elig*255).astype(np.uint8);app['brush_width']=np.rint(width*255).astype(np.uint8);app['brush_opacity']=np.rint(opacity*255).astype(np.uint8);app['normal_source']=g['normal_source']
 out.mkdir(parents=True);path=out/'appearance-fields.bin';path.write_bytes(app.tobytes())
 canonical_amount=.38;effective=canonical_amount*np.clip((conf-.04)/.52,0,1);effective[exact]=0
 part_stats={}
 for mid,(name,_) in MATERIALS.items():
  ids=material==mid;part_stats[name]={"rows":int(ids.sum()),"baseChangedRows":int(np.count_nonzero(ids&(np.max(abs(base-original),axis=1)>1/255))),"relitRowsAtCanonical":int(np.count_nonzero(ids&(effective>.01))),"meanEffectiveLightingAmount":float(effective[ids].mean()) if ids.any() else 0,"protectedRows":int(np.count_nonzero(ids&protected)),"baseRgb8":stats(base8[ids].astype(float))}
 frozen={"status":"appearance_fields_frozen_before_runtime_build","source":{"sha256":SOURCE_SHA,"rows":len(g)},"approvedMaskFields":{"path":"../mask-v4/geometry-fields.bin","sha256":FIELDS_SHA},"appearanceFields":{"path":path.name,"sha256":sha(path),"bytes":path.stat().st_size,"strideBytes":32,"layout":["normal_xyz_f32","confidence_f32","base_rgb_u8x3","material_u8","protected_u8","eligibility_u8","brush_width_u8","brush_opacity_u8","normal_source_u8","padding_u8x7"]},"approximateBase":{"name":"approximateDelitBaseRgb","trueAlbedo":False,"shadeFactorClamp":[.88,1.10],"method":"same-material local median luminance normalization; original high-frequency ratio retained; per-material median brightness anchored; protected rows exact","materialStats":material_receipt},"skinBridge":{"anchor":"V4 visibleFaceBrightSkin declared mask median","anchorRows":receipt_v4['declaredMaskStats']['visibleFaceBrightSkin']['rows'],"anchorRgb8":np.rint(bright_face*255).astype(int).tolist(),"handBlendAtWrist":.65,"handBlendAtDistal":.45,"maximumDeltaLOklab":float(delta_l.max()),"limitDeltaLOklab":.06,"retainedWristForcedToTarget":False,"unknownJoinRowsProtected":len(masks['unknown'])},"brush":{"noRandomOrTimeInput":True,"auxiliaryGeometryAlpha":"must be byte-identical to source splat buffer","attributes":"eligibility, variable width, opacity"},"canonicalLighting":{"amount":canonical_amount,"partStats":part_stats},"goldCaveat":"gold_trim heuristic includes some boot/leather highlights; runtime treats it as conservative warm accent with no synthetic metal gloss","protectedSourceExactRows":int(exact.sum()),"baseChangedRows":int(np.count_nonzero(np.max(abs(base-original),axis=1)>1/255))}
 (out/'frozen-appearance.json').write_text(json.dumps(frozen,indent=2)+'\n');print(json.dumps({"status":frozen['status'],"appearanceSha256":frozen['appearanceFields']['sha256'],"baseChangedRows":frozen['baseChangedRows'],"protectedExactRows":frozen['protectedSourceExactRows'],"skinAnchorRgb8":frozen['skinBridge']['anchorRgb8'],"maxDeltaL":frozen['skinBridge']['maximumDeltaLOklab']},indent=2))
if __name__=='__main__':main()
