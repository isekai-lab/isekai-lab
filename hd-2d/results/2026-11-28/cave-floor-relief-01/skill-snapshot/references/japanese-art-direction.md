# Japanese art direction: research and transfer

Researched 2026-11-27 JST. User priority: the current map art remains far from the Octopath benchmark; strengthen existing scenes before implementing the queued village. These are freely readable primary creator explanations/interview answers. No paid painting tool, course purchase, source bitmap reuse, or copying of a game's layout is required by the adaptation.

## Sources inspected in this ideation phase

| Query used | Source / creator | Observed method | Our testable adaptation |
| --- | --- | --- | --- |
| `オクトパストラベラー HD-2D CGWORLD ライティング 背景 インタビュー` | [GAME Watch developer interview](https://game.watch.impress.co.jp/docs/interview/1128111.html), 2018, director Keisuke Miyauchi | Developer describes balancing texture resolution between photorealism and conspicuously coarse pixels. | Stop treating nearest filtering or more repeated noise as finished pixel art. Give stone, foliage, and architecture compatible intentional clusters at the final camera size. |
| `背景美術 メイキング 草薙 光 空気感 CGWORLD` | [⑪ / Toichi background coloring, official CELSYS making-of](https://tips.clip-studio.com/ja-jp/articles/1235) | Separates major background groups, handles natural and built forms differently, and adjusts distant contrast/color so depth reads. | Group near framing, walking band, landmark, and distant enclosure. Build natural forms as connected irregular masses rather than rows of identical primitives; keep stairs and the focal approach crisp. |
| `site.tips.clip-studio.com/ja-jp 背景 メイキング lack 遠近` | [lack background coloring, official CELSYS making-of](https://tips.clip-studio.com/ja-jp/articles/1270) | Separates scene layers to paint freely and then integrates patterned forms with the surrounding atmospheric color. | Solve broad layer/palette relationships first. Use restrained cooler/lower-contrast distant planes; add material breakup within those planes rather than covering every surface with equal contrast. |
| `オクトパストラベラー 背景 開発インタビュー ライティング アクワイア` | [Gamer developer interview](https://www.gamer.ne.jp/news/202303160022), 2023, director Keisuke Miyauchi | Explains aiming for continuously composed scenery and adjusting background scale/detail alongside character scale. | Judge the complete scene and adjacent structural relationships, not the number of props or a single attractive crop. Preserve the actor as a scale anchor. |

The searches also returned localized community tutorials, commercial lesson descriptions, and news summaries. These were not used to infer a Japanese creator's identity or an unseen production method. The official [HD-2D development program page](https://www.jp.square-enix.com/presents/info/20230302003533.html) is an entry point; its linked video was not watched in this phase. The text methods above are observations; Babylon-specific geometry/material prescriptions are our own hypotheses.

## Character-art evidence, read-only

Read `docs/character-art-rsi-2026-11.md`, `hd-2d/art-rsi/skills/character-art/SKILL.md`, and loop-04 parent review. The user likes the character-art progress. The project's records support specific candidate preferences in earlier loops, while loop-04 contour candidates were deferred and its evaluator sensitivity remained uncertain. Do not represent all character iterations as measured successes.

| Character procedure | Background equivalent | Evidence to require |
| --- | --- | --- |
| Construction before a finished pose | A composed set of connected large masses before decorative scatter | Near/middle/far structure and an inviting focal destination visible without reading labels |
| Weight-bearing monster silhouette | Rock enclosure, buttress, arch, tree crown, or building group with convincing support and overlapping silhouette | Show contacts and structural continuation; avoid floating shelves and a line of repeated cones |
| Broad quiet color/value masses plus focal accents | Quiet travel band, richer landmark/threshold, grouped lighting | At native/small viewing size, the route and focal form outrank floor noise and water dashes |
| Shared contour, shadow color, and selective highlights | A common shadow/palette language across terrain, roofs, foliage, rocks, and actors | Inspect complete scene PNGs in both aspect ratios; isolated asset polish is insufficient |
| Fixed construction followed by expression | Preserve tested walk surfaces/camera while changing the art meaningfully; test reframing as a new basis when needed | Stable baseline/candidate identities and an explicit basis change if the camera changes |

The character route uses image generation. Its output quality does not establish that procedural geometry will reach the same quality. Transfer principles and the reference-role discipline, then evaluate the new renderer output. Do not mutate its skills, PNGs, or raw judgments from a background interval.

## Ongoing ideation receipt

The first cave pre-review exposed a concrete failure: lowering repeat counts enlarged rectangular paint marks into giant floor slabs. A fresh repair search (`岩 描き方 面 光 亀裂 メイキング`, `岩 描き方 明暗 背景 メイキング アタリ 日本`) inspected [出雲寺ぜんすけ's own rock lesson](https://blankcoin.com/?p=835), [the original いちあっぷ rock tutorial](https://ichi-up.net/2015/044), and [MediBang's official lesson](https://medibangpaint.com/use/2020/06/how-to-draw-rock/). They separate large silhouette/shadow decisions from smaller relief and reflected-light details. Our adaptation keeps volume in supported geometry, uses restrained irregular geological marks, and checks physical mapping on floor and vertical faces. These sources do not specify our UV formula. The failed image and research receipt live in `hd-2d/results/2026-11-27/cycle-03-art/`.

For each later idea phase, save a small `research.json` with timestamp, Japanese query strings, pages actually inspected, novel findings or `none`, candidate hypotheses, selected hypothesis, rejected alternatives, and links to the current screenshot defect. Cite a fresh source or explain that the search added no new evidence. Preserve the fixed Octopath anchors and ordinal rubric during candidate comparison. Absence of a new idea should prompt a different source or an explicit unresolved question, not fake evidence.
