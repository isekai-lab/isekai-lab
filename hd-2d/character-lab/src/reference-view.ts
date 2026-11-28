import heroArtUrl from "../../art-rsi/runs/loop-03/candidate/hero.png";

/** Representation-neutral art target. This is explicitly a still, not an animated asset. */
export function showArtReference(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#character-canvas");
  const controls = document.querySelector<HTMLElement>("#controls");
  if (!canvas || !controls) throw new Error("character reference markup is missing");
  const view = document.createElement("section");
  view.id = "art-reference";
  view.style.cssText = "min-height:0;overflow:auto;display:grid;place-items:center;padding:20px;box-sizing:border-box;background:#131b28";
  const figure = document.createElement("figure");
  figure.style.cssText = "margin:0;text-align:center;max-width:100%";
  const image = document.createElement("img");
  image.src = heroArtUrl;
  image.alt = "美術基準の勇者元絵";
  image.style.cssText = "display:block;max-width:100%;max-height:70vh;width:auto;margin:auto;object-fit:contain";
  const caption = document.createElement("figcaption");
  caption.textContent = "この元絵の魅力を保つことを共通の評価基準にする";
  caption.style.cssText = "padding-top:12px;line-height:1.5";
  figure.append(image, caption); view.append(figure); canvas.replaceWith(view);
  const fit = () => { image.style.maxHeight = `${Math.max(120, view.clientHeight - 100)}px`; };
  requestAnimationFrame(fit);
  window.addEventListener("resize", fit);
  controls.innerHTML = `<h2>共通の美術基準</h2>
    <p>元絵を直接基準にし、2Dパーツ、3D、ガウシアンなどの表現を比較します。</p>
    <p>ここは静止画の確認です。分割・アニメ化・ガウシアン変換の成立を示すものではありません。</p>
    <p>ローポリ候補の共通化は保留しています。</p>
    <p><a href="?sharedModel=v2" style="color:#a6d9ff">今回のローポリ実験を見る</a></p>
    <p><a href="?sharedModel=v1" style="color:#a6d9ff">旧技術素体を見る</a></p>`;
  Object.assign(window, { __characterLab: {
    ready: true,
    snapshot: () => ({ route: "shared", sourceId: "hero-art-loop03", modelVersion: "reference", representation: "static-art-reference", animationVerified: false }),
  } });
}
