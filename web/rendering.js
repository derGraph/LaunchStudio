// Background transparency is independent of the layer's content opacity.
export function fillOverlayBackground(ctx, layer) {
  const opacity=layer.backgroundOpacity??1;
  if(opacity<=0)return;
  ctx.save();
  ctx.globalAlpha*=Math.min(1,opacity);
  ctx.fillStyle=layer.props.background;
  ctx.fill();
  ctx.restore();
}
