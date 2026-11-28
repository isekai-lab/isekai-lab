#!/usr/bin/env python3
"""Freeze and generate one append-only hand-surface support candidate."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
BASELINE=ROOT/"hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-gs-v2.ply"
BASELINE_SHA="868044c237e521eae19fe430be7ebdd26c015e4bee98d1f94b3738894f609275"
C0=0.28209479177387814
FIELDS=("x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3")
DTYPE=np.dtype([(name,"<f4") for name in FIELDS])
SIDES=(("left",-1),("right",1))
PARAMETERS={
    "selector":{"minimum_outward_x":.4,"y_range":[.145,.212],"absolute_z_max":.035,
                "minimum_activated_opacity":.2,"minimum_skin_rgb":[.7,.5,.3]},
    "stations_quantiles":[.08,.28,.48,.68,.88],"local_neighbours":20,
    "bridge_w_fractions":[.25,.5,.75],"cap_v_fractions":[.25,.5,.75],
    "support_threshold":.12,"support_samples":121,"maximum_rows_per_hand":192,
    "activated_opacity":.78,"endpoint_opacity_factor":.72,
    "scale_geomean_ratios":{"tangent_u":1.2,"normal_v":.68,"tangent_w":1.2,"cap_normal_u":.68},
    "scale_bounds":[.0012,.0065]
}


class ContractError(RuntimeError): pass


def sha256(path:Path)->str:
    h=hashlib.sha256()
    with path.open("rb") as stream:
        while chunk:=stream.read(8*1024*1024): h.update(chunk)
    return h.hexdigest()


def read_ply(path:Path)->tuple[np.ndarray,bytes]:
    with path.open("rb") as stream:
        header=[]
        while True:
            line=stream.readline()
            if not line: raise ContractError("truncated PLY header")
            header.append(line)
            if line.strip()==b"end_header": break
        text=b"".join(header).decode("ascii")
        if "format binary_little_endian 1.0" not in text: raise ContractError("unsupported PLY format")
        count_line=next((line for line in text.splitlines() if line.startswith("element vertex ")),None)
        properties=tuple(line.split()[-1] for line in text.splitlines() if line.startswith("property float "))
        if count_line is None or properties!=FIELDS: raise ContractError("unsupported PLY schema")
        count=int(count_line.split()[-1]); payload=stream.read()
    if len(payload)!=count*DTYPE.itemsize: raise ContractError("PLY payload size mismatch")
    return np.frombuffer(payload,dtype=DTYPE,count=count).copy(),payload


def write_ply(path:Path,data:np.ndarray)->None:
    lines=["ply","format binary_little_endian 1.0",f"element vertex {len(data)}"]
    lines += [f"property float {name}" for name in FIELDS]; lines += ["end_header",""]
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open("xb") as stream:
        stream.write("\n".join(lines).encode("ascii")); stream.write(data.tobytes())


def arrays(data:np.ndarray)->dict[str,np.ndarray]:
    stack=lambda names:np.stack([data[name] for name in names],1).astype(np.float64)
    opacity=1/(1+np.exp(-np.asarray(data["opacity"],dtype=np.float64)))
    return {"means":stack(("x","y","z")),"rgb":np.clip(stack(("f_dc_0","f_dc_1","f_dc_2"))*C0+.5,0,1),
            "opacity":opacity,"scales":np.exp(stack(("scale_0","scale_1","scale_2"))),
            "quats":stack(("rot_0","rot_1","rot_2","rot_3"))}


def weighted_mean(values:np.ndarray,weights:np.ndarray)->np.ndarray:
    return (values*weights[:,None]).sum(0)/weights.sum()


def quat_rotmat(q:np.ndarray)->np.ndarray:
    q=q/max(float(np.linalg.norm(q)),1e-12); w,x,y,z=q
    return np.array([[1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)],
                     [2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)],
                     [2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)]])


def covariances(a:dict[str,np.ndarray],indices:np.ndarray)->np.ndarray:
    result=[]
    for index in indices:
        rot=quat_rotmat(a["quats"][index]); matrix=rot@np.diag(a["scales"][index])
        result.append(matrix@matrix.T)
    return np.stack(result)


def support(points:np.ndarray,a:dict[str,np.ndarray],indices:np.ndarray)->np.ndarray:
    if not len(indices): return np.zeros(len(points))
    means=a["means"][indices]; inv=np.linalg.inv(covariances(a,indices)); op=a["opacity"][indices]
    result=np.zeros(len(points))
    for start in range(0,len(points),128):
        delta=points[start:start+128,None,:]-means[None,:,:]
        mahal=np.einsum("pni,nij,pnj->pn",delta,inv,delta)
        result[start:start+128]=np.max(op[None,:]*np.exp(-.5*mahal),axis=1)
    return result


def longest_gap(values:np.ndarray,threshold:float,span:float)->float:
    low=values<threshold; best=run=0
    for item in low:
        run=run+1 if item else 0; best=max(best,run)
    return span*best/max(len(values)-1,1)


def freeze_hand(name:str,side:int,a:dict[str,np.ndarray])->dict:
    p=PARAMETERS; m,rgb,opacity=a["means"],a["rgb"],a["opacity"]
    sel=p["selector"]; outward=side*m[:,0]
    local=(outward>=sel["minimum_outward_x"])&(m[:,1]>=sel["y_range"][0])&(m[:,1]<=sel["y_range"][1])
    local &= (np.abs(m[:,2])<=sel["absolute_z_max"])&(opacity>=sel["minimum_activated_opacity"])
    mins=np.asarray(sel["minimum_skin_rgb"]); skin=local&np.all(rgb>=mins,axis=1)&(rgb[:,0]>=rgb[:,1])
    local_indices=np.flatnonzero(local); skin_indices=np.flatnonzero(skin)
    if not (250<=len(local_indices)<=450 and 50<=len(skin_indices)<=100):
        raise ContractError(f"{name} semantic selector count outside frozen sanity range: local={len(local_indices)}, skin={len(skin_indices)}")
    u=outward[skin_indices]; station_u=np.quantile(u,p["stations_quantiles"])
    stations=[]; rows=[]; source_ids=set(); baseline_gaps=[]
    for station_number,u0 in enumerate(station_u):
        nearest=skin_indices[np.argsort(np.abs(u-u0))[:p["local_neighbours"]]]; source_ids.update(map(int,nearest))
        lm=m[nearest]; lo=lm[:,2]<np.median(lm[:,2]); hi=~lo
        if lo.sum()<5 or hi.sum()<5: raise ContractError(f"{name} station {station_number} lacks two depth bands")
        z0=float(np.median(lm[lo,2])); z1=float(np.median(lm[hi,2]));
        if z1-z0<.02: raise ContractError(f"{name} station {station_number} depth separation too small")
        y0,y1=map(float,np.quantile(lm[:,1],[.18,.82])); center_u=float(np.median(outward[nearest]))
        colour=weighted_mean(rgb[nearest],opacity[nearest]); geomean=float(np.median(np.prod(a["scales"][nearest],axis=1)**(1/3)))
        geomean=float(np.clip(geomean,*p["scale_bounds"])); factor=p["endpoint_opacity_factor"] if station_number in (0,len(station_u)-1) else 1.
        station={"u":center_u,"y_lower":y0,"y_upper":y1,"z_front":z0,"z_back":z1,
                 "skin_rgb":colour.tolist(),"scale_geomean":geomean,"source_indices":list(map(int,nearest))}
        line_z=np.linspace(z0,z1,p["support_samples"])
        station_gaps=[]
        for boundary,y in (("lower",y0),("upper",y1)):
            points=np.stack((np.full_like(line_z,side*center_u),np.full_like(line_z,y),line_z),1)
            values=support(points,a,local_indices); gap=longest_gap(values,p["support_threshold"],z1-z0)
            station_gaps.append(gap); baseline_gaps.append(gap)
            for fraction in p["bridge_w_fractions"]:
                z=z0+(z1-z0)*fraction
                if float(support(np.array([[side*center_u,y,z]]),a,local_indices)[0])>=p["support_threshold"]: continue
                ratios=p["scale_geomean_ratios"]; scale=[geomean*ratios["tangent_u"],geomean*ratios["normal_v"],geomean*ratios["tangent_w"]]
                rows.append(new_row(name,"sidewall_"+boundary,[side*center_u,y,z],colour,scale,p["activated_opacity"]*factor,nearest,
                                    {"station":station_number,"w_fraction":fraction}))
        station["baseline_boundary_gaps"]=station_gaps; stations.append(station)
    # A small fingertip cap closes the sidewall shell without extending its measured x support.
    last=stations[-1]; u_tip=float(np.quantile(u,.97)); y_values=[last["y_lower"]+(last["y_upper"]-last["y_lower"])*f for f in p["cap_v_fractions"]]
    ratios=p["scale_geomean_ratios"]; g=last["scale_geomean"]
    for vf,y in zip(p["cap_v_fractions"],y_values):
        for wf in p["bridge_w_fractions"]:
            z=last["z_front"]+(last["z_back"]-last["z_front"])*wf
            scale=[g*ratios["cap_normal_u"],g*ratios["tangent_u"],g*ratios["tangent_w"]]
            rows.append(new_row(name,"fingertip_cap",[side*u_tip,y,z],np.asarray(last["skin_rgb"]),scale,
                                p["activated_opacity"]*p["endpoint_opacity_factor"],np.asarray(last["source_indices"]),
                                {"v_fraction":vf,"w_fraction":wf}))
    if len(rows)>p["maximum_rows_per_hand"]: raise ContractError(f"{name} row budget exceeded: {len(rows)}")
    return {"name":name,"side":side,"local_indices":list(map(int,local_indices)),"skin_indices":list(map(int,skin_indices)),
            "axis_world":[float(side),0,0],"v_world":[0,1,0],"w_world":[0,0,float(side)],
            "wrist_u":float(np.quantile(u,.03)),"tip_u":u_tip,"stations":stations,"appended_rows":rows,
            "baseline_gap":{"median":float(np.median(baseline_gaps)),"p90":float(np.quantile(baseline_gaps,.9)),"maximum":float(max(baseline_gaps))},
            "simplification":"Local semantic selector and robust skin/depth bands are used; no source-image projection graph is claimed."}


def new_row(hand:str,role:str,mean,colour,scale,activated_opacity,source_indices,local)->dict:
    return {"hand":hand,"role":role,"mean_xyz":list(map(float,mean)),"rgb":list(map(float,colour)),
            "activated_opacity":float(activated_opacity),"scale_xyz":list(map(float,scale)),"quaternion_wxyz":[1.,0.,0.,0.],
            "source_indices":list(map(int,source_indices)),"local":local}


def command_freeze(args)->None:
    baseline=args.baseline.resolve(); output=args.output.resolve()
    if output.exists(): raise FileExistsError(output)
    if sha256(baseline)!=BASELINE_SHA: raise ContractError("baseline SHA mismatch")
    data,_=read_ply(baseline)
    if len(data)!=34366: raise ContractError("baseline row count mismatch")
    a=arrays(data); hands=[freeze_hand(name,side,a) for name,side in SIDES]
    plan={"status":"frozen_before_candidate_generation","version":1,"baseline":{"path":str(baseline.relative_to(ROOT)),"sha256":BASELINE_SHA,"rows":len(data)},
          "parameters":PARAMETERS,"hands":hands,"total_appended_rows":sum(len(h["appended_rows"]) for h in hands),
          "art_adopted":False,"nonclaim":"Analytic support improvement is not an art-quality pass."}
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open("x") as stream: json.dump(plan,stream,indent=2); stream.write("\n")
    print(json.dumps({"status":plan["status"],"output":str(output),"rows_by_hand":{h["name"]:len(h["appended_rows"]) for h in hands}}))


def validated_attestation(path:Path,viewer_sha:str)->dict:
    data=json.loads(path.read_text()); barrier=data.get("barrier",{}); snap=barrier.get("snapshot",{}); api=data.get("apiSnapshot",{})
    generation=barrier.get("generation"); probe=data.get("probeImage",{}); probe_path=path.parent/probe.get("path",""); viewer=path.parent/data.get("viewer","")
    if (not data.get("pass") or data.get("viewerSha256")!=viewer_sha or data.get("pageErrors") or data.get("externalRequests")
            or data.get("finishCalls",0)<1 or barrier.get("afterRenderFrames",0)<2 or generation is None
            or snap.get("poseGeneration")!=generation or api.get("poseGeneration")!=generation
            or not data.get("captureFrameFunctionSha256") or not viewer.is_file() or sha256(viewer)!=viewer_sha
            or not probe_path.is_file() or sha256(probe_path)!=probe.get("sha256")):
        raise ContractError("GPU runtime attestation mismatch/incomplete")
    return data


def validated_inspection(path:Path,attestation_path:Path|None=None)->tuple[dict,list[dict]]:
    inspection=json.loads(path.read_text()); frames=inspection.get("captures",[])
    if (not inspection.get("completedAt") or inspection.get("pageErrors") or inspection.get("externalRequests")
            or len(frames)!=35 or any(frame.get("snapshot",{}).get("error") is not None for frame in frames)):
        raise ContractError("corrected 35-pose baseline inspection receipt is incomplete or has capture errors")
    if any(frame.get("snapshot",{}).get("variant")!="baseline" for frame in frames):
        raise ContractError("inspection contains non-baseline frame")
    attestation=None
    if not all(frame.get("barrier",{}).get("gpuComplete") for frame in frames):
        if attestation_path is None: raise ContractError("inspection requires matching GPU runtime attestation")
        attestation=validated_attestation(attestation_path,inspection.get("viewerSha256",""))
    for frame in frames:
        barrier=frame.get("barrier",{}); snap=frame.get("snapshot",{}); before=barrier.get("snapshot",{})
        generation=barrier.get("generation")
        if ((not barrier.get("gpuComplete") and attestation is None) or barrier.get("afterRenderFrames",0)<2 or generation is None
                or before.get("poseGeneration")!=generation or snap.get("poseGeneration")!=generation
                or before.get("pose",{}).get("id")!=frame.get("id") or snap.get("pose",{}).get("id")!=frame.get("id")):
            raise ContractError(f"inspection lacks atomic render-generation/GPU proof for {frame.get('id')}")
        image=path.parent/frame["path"]
        if not image.is_file() or sha256(image)!=frame.get("sha256") or frame.get("pixelSize")!=[512,512]:
            raise ContractError(f"inspection image hash/dimensions mismatch for {frame.get('id')}")
    return inspection,frames


def command_freeze_inspection(args)->None:
    source=args.inspection_receipt.resolve(); output=args.output.resolve()
    if output.exists(): raise FileExistsError(output)
    attestation_path=args.gpu_attestation.resolve() if args.gpu_attestation else None
    inspection,frames=validated_inspection(source,attestation_path)
    evidence={"status":"frozen_before_candidate_generation","inspection_receipt":{"path":str(source.relative_to(ROOT)),"sha256":sha256(source)},
              "frame_count":len(frames),"frames":[{"id":frame["id"],"path":frame["path"],"sha256":frame["sha256"],
              "pixel_size":frame["pixelSize"],"camera_max_position_error":frame["snapshot"]["camera"]["maxPositionError"],
              "forward_dot_target":frame["snapshot"]["camera"]["forwardDotTarget"]} for frame in frames],
              "page_errors":0,"external_requests":0,
              "gpu_attestation":None if attestation_path is None else {"path":str(attestation_path.relative_to(ROOT)),"sha256":sha256(attestation_path)},
              "note":"Opaque Babylon PNG alpha is not a silhouette mask; paired RGB-background metrics belong to the evaluator."}
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open("x") as stream: json.dump(evidence,stream,indent=2); stream.write("\n")
    print(json.dumps({"status":evidence["status"],"output":str(output),"frames":len(frames)}))


def row_to_struct(spec:dict)->np.void:
    row=np.zeros(1,dtype=DTYPE); mean=np.asarray(spec["mean_xyz"]); rgb=np.asarray(spec["rgb"]); scale=np.asarray(spec["scale_xyz"]); quat=np.asarray(spec["quaternion_wxyz"])
    if not (np.isfinite(mean).all() and np.isfinite(rgb).all() and np.isfinite(scale).all() and np.isfinite(quat).all()): raise ContractError("non-finite appended row")
    if np.any(scale<=0) or not .999<=np.linalg.norm(quat)<=1.001: raise ContractError("invalid appended covariance")
    for key,value in zip(("x","y","z"),mean): row[key]=value
    for key,value in zip(("f_dc_0","f_dc_1","f_dc_2"),(rgb-.5)/C0): row[key]=value
    row["opacity"]=math.log(spec["activated_opacity"]/(1-spec["activated_opacity"]))
    for key,value in zip(("scale_0","scale_1","scale_2"),np.log(scale)): row[key]=value
    for key,value in zip(("rot_0","rot_1","rot_2","rot_3"),quat): row[key]=value
    return row[0]


def candidate_metrics(plan:dict,baseline_data:np.ndarray,candidate_data:np.ndarray)->dict:
    before=arrays(baseline_data); after=arrays(candidate_data); offset=len(baseline_data); result={}
    for hand in plan["hands"]:
        local=np.asarray(hand["local_indices"],dtype=int); appended=np.arange(offset,offset+len(hand["appended_rows"])); offset+=len(hand["appended_rows"])
        stations=hand["stations"]; station_u=np.asarray([item["u"] for item in stations]); lo=station_u[0]+.1*(station_u[-1]-station_u[0]); hi=station_u[-1]-.1*(station_u[-1]-station_u[0])
        held_u=np.linspace(lo,hi,21); before_gaps=[]; after_gaps=[]; rows=[]
        for u0 in held_u:
            fields={key:float(np.interp(u0,station_u,[item[key] for item in stations])) for key in ("y_lower","y_upper","z_front","z_back")}
            item_before=[]; item_after=[]
            for y in (fields["y_lower"],fields["y_upper"]):
                z=np.linspace(fields["z_front"],fields["z_back"],PARAMETERS["support_samples"])
                points=np.stack((np.full_like(z,hand["side"]*u0),np.full_like(z,y),z),1); span=fields["z_back"]-fields["z_front"]
                bg=longest_gap(support(points,before,local),PARAMETERS["support_threshold"],span)
                ag=longest_gap(support(points,after,np.concatenate((local,appended))),PARAMETERS["support_threshold"],span)
                before_gaps.append(bg); after_gaps.append(ag); item_before.append(bg); item_after.append(ag)
            rows.append({"u":float(u0),"baseline_boundary_gaps":item_before,"candidate_boundary_gaps":item_after})
        summary=lambda values:{"median":float(np.median(values)),"p90":float(np.quantile(values,.9)),"maximum":float(max(values))}
        footprint=3*float(np.median([item["scale_geomean"] for item in stations])); after_summary=summary(after_gaps)
        connected_fraction=sum(max(item["candidate_boundary_gaps"])==0 for item in rows)/len(rows)
        result[hand["name"]]={"rows_appended":len(appended),"measurement":"held 21-u sweep across central 80%; positions differ from five construction stations",
                              "held_u_sweep":rows,"baseline_gap":summary(before_gaps),"candidate_gap":after_summary,
                              "p90_improvement_fraction":float(1-after_summary["p90"]/summary(before_gaps)["p90"]),
                              "geometry_gate":{"one_local_median_3sigma_footprint":footprint,"connected_u_fraction":connected_fraction,
                              "requires_connected_u_fraction":.9,"requires_p90_at_most_one_footprint":after_summary["p90"]<=footprint,
                              "requires_max_at_most_two_footprints":after_summary["maximum"]<=2*footprint,
                              "pass":connected_fraction>=.9 and after_summary["p90"]<=footprint and after_summary["maximum"]<=2*footprint}}
    return result


def command_generate(args)->None:
    plan_path=args.plan.resolve(); output=args.output.resolve(); receipt_path=args.receipt.resolve()
    existing=[str(path) for path in (output,receipt_path) if path.exists()]
    if existing: raise FileExistsError("refusing existing output: "+", ".join(existing))
    plan=json.loads(plan_path.read_text())
    if plan.get("status")!="frozen_before_candidate_generation" or plan.get("version")!=1: raise ContractError("plan is not frozen")
    if plan.get("parameters")!=PARAMETERS: raise ContractError("frozen parameters mismatch tool")
    baseline=ROOT/plan["baseline"]["path"]
    if sha256(baseline)!=BASELINE_SHA: raise ContractError("baseline SHA mismatch")
    evidence_path=args.baseline_evidence.resolve(); evidence=json.loads(evidence_path.read_text())
    if evidence.get("status")!="frozen_before_candidate_generation" or evidence.get("frame_count")!=35:
        raise ContractError("baseline evidence is not frozen")
    inspection_path=ROOT/evidence["inspection_receipt"]["path"]
    if sha256(inspection_path)!=evidence["inspection_receipt"]["sha256"]:
        raise ContractError("baseline inspection receipt drift")
    attestation_spec=evidence.get("gpu_attestation"); attestation_path=None if attestation_spec is None else ROOT/attestation_spec["path"]
    if attestation_path is not None and sha256(attestation_path)!=attestation_spec["sha256"]: raise ContractError("GPU attestation drift")
    _,frames=validated_inspection(inspection_path,attestation_path)
    metric_path=args.metric_addendum.resolve(); metric=json.loads(metric_path.read_text())
    if metric.get("status")!="frozen_before_candidate_generation" or metric.get("metric",{}).get("positions")!=21:
        raise ContractError("held-u metric addendum is not frozen")
    original,payload=read_ply(baseline); specs=[row for hand in plan["hands"] for row in hand["appended_rows"]]
    if len(specs)!=plan["total_appended_rows"] or len(specs)>384: raise ContractError("appended row count mismatch/budget")
    added=np.array([row_to_struct(spec) for spec in specs],dtype=DTYPE); candidate=np.concatenate((original,added))
    write_ply(output,candidate); roundtrip,_=read_ply(output)
    if roundtrip[:len(original)].tobytes()!=payload: raise ContractError("original row prefix changed")
    metrics=candidate_metrics(plan,original,roundtrip)
    geometry_pass=all(item["geometry_gate"]["pass"] for item in metrics.values())
    receipt={"status":"candidate_generated_pending_independent_render_review" if geometry_pass else "candidate_generated_geometry_gate_failed_pending_independent_render_review",
             "quality_adopted":False,"geometry_gate_pass":geometry_pass,
             "method":"append_only_data_derived_hand_surface_bridge","baseline":plan["baseline"],
             "frozen_plan":{"path":str(plan_path.relative_to(ROOT)),"sha256":sha256(plan_path)},
             "tool":{"path":str(Path(__file__).resolve().relative_to(ROOT)),"sha256":sha256(Path(__file__).resolve())},
             "baseline_inspection":{"path":str(inspection_path.relative_to(ROOT)),"sha256":sha256(inspection_path),"frames":len(frames),
                                    "capture_errors":0,"external_requests":0,"frozen_evidence_sha256":sha256(evidence_path)},
             "held_metric_addendum":{"path":str(metric_path.relative_to(ROOT)),"sha256":sha256(metric_path)},
             "candidate":{"path":str(output.relative_to(ROOT)),"sha256":sha256(output),"rows":len(roundtrip),"appended_rows":len(added),
                          "original_prefix_rows_bitwise":True,"original_rows_changed":0},
             "geometry_support_metrics":metrics,"art_gate":"pending independent targeted renders; metrics cannot pass art gate",
             "new_dependencies":[],"native_renderer_changes":False,"network_used":False}
    receipt_path.parent.mkdir(parents=True,exist_ok=True)
    with receipt_path.open("x") as stream: json.dump(receipt,stream,indent=2); stream.write("\n")
    print(json.dumps({"status":receipt["status"],"candidate":str(output),"appended_rows":len(added),"metrics":metrics}))


def parser()->argparse.ArgumentParser:
    p=argparse.ArgumentParser(description=__doc__); sub=p.add_subparsers(dest="command",required=True)
    freeze=sub.add_parser("freeze"); freeze.add_argument("--baseline",type=Path,default=BASELINE); freeze.add_argument("--output",type=Path,required=True); freeze.set_defaults(func=command_freeze)
    inspect=sub.add_parser("freeze-inspection"); inspect.add_argument("--inspection-receipt",type=Path,required=True); inspect.add_argument("--gpu-attestation",type=Path); inspect.add_argument("--output",type=Path,required=True); inspect.set_defaults(func=command_freeze_inspection)
    generate=sub.add_parser("generate"); generate.add_argument("--plan",type=Path,required=True); generate.add_argument("--baseline-evidence",type=Path,required=True); generate.add_argument("--metric-addendum",type=Path,required=True)
    generate.add_argument("--output",type=Path,required=True); generate.add_argument("--receipt",type=Path,required=True); generate.set_defaults(func=command_generate)
    return p


if __name__=="__main__":
    args=parser().parse_args(); args.func(args)
