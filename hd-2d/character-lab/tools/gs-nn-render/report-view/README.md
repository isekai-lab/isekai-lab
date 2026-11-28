# NN report newest-first view

This display-only helper keeps the generated NN research index newest-first while an older, already-loaded renderer is still publishing ascending HTML.

- Run once: `node hd-2d/character-lab/tools/gs-nn-render/report-view/order.mjs .`
- Watch: `node hd-2d/character-lab/tools/gs-nn-render/report-view/watch.mjs .`
- Test: `node --test hd-2d/character-lab/tools/gs-nn-render/report-view/order.test.mjs`

The watcher owns only `.local/nn-render-research/view-order/`. It does not acquire the research renderer lock or write controller state. It watches atomic `index.html` rename events, falls back to 500 ms mtime polling if the host watcher limit is exhausted, and rewrites only recognized report-group sections using a read/hash-check/atomic-rename sequence. Its own output is idempotent and therefore does not create a write loop.

At a verified normal stop, the watcher may apply the prepared renderer ordering patch. This requires a safe controller state, absent or confirmed-dead owner and child processes, and the exact recorded source SHA-256. Unknown process identity or source drift defers the patch. A backup and recovery record are written before the watcher exits; it never starts or stops the NN controller.
