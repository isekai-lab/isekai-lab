# Layered map pipeline — research only

The user hypothesis is supported in part by ACQUIRE official2018 lecture p54/59/61: an internal100x100 block editor supports inclined faces and grade-separated crossings, then modular assets dress the walking terrain. The exact heightmap schema/collision implementation is not published in the inspected slides. Do not claim Tiled was used.

For this project, one shared authoring dataset should compile both visible terrain and walk/collision support. A single Y per (x,z) cannot express a bridge over a traversable path or stacked cave routes; use named surfaces/layers and explicit connections. Tiled/LDtk can supply grid/layer/entity data, but a project converter must give it3D meaning. This is a future architecture, not implemented here.

Current contracts define levels, paths, stairs, bridges and placements. definitions.ts supplies values; world.ts creates boxes/prisms and bridge/stair meshes. walk.ts builds analytical walk regions from the same definitions. Cave polygon outlines are already shared through caveWalkFootprints, but cave walk heights still come separately from definition.levels rather than prism.top. Path elevations are a third consumer. Visual bridge top and reported deck height can differ by the box half-thickness. Those existing issues are recorded, not changed during this material study.

Minimal future source: surfaces{id,footprint,layer,elevation/material/walkability}, transitions{fromSurface,toSurface,stairs/ramp/bridgeProfile}, solids{cliff/ceiling/overhang}, optional decorations with authored proxies. Compile mesh, surface samples and connectivity from the same data. Decoration attachment rules/slots can reduce arbitrary freeXYZ placement; collision is authored from surfaces/solids rather than hand-fitting every visible rock.

Audited files/lines: contracts/index.ts5,14; definitions.ts8,153; cave-geology.ts9,35,222; world.ts238,380,458,518,542,550; walk.ts31,51,83,87,104,116. No editor UI, terrain mesh, walk/collision or character file changed.
