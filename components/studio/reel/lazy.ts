// Um único entrypoint dinâmico para preview e render: sem isso o Turbopack emitia o mediabunny
// em dois chunk groups e o singleton da biblioteca acusava "loaded twice".
export { default as ReelPreview } from "./reel-preview";
export { reelRenderSupport, renderReelMp4, uploadReel } from "./render-reel";
