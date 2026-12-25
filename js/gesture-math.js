/**
 * Pure hand-landmark math, separated from MediaPipe so it can be unit-tested
 * in Node without downloading the model.
 *
 * Landmark indexes follow MediaPipe Hands:
 * 0 wrist, 4 thumb tip, 8 index tip, 9 middle-finger MCP, 12/16/20 tips.
 */

export function classifyLandmarks(lm, thresholds) {
  if (!lm || lm.length < 21) return { valid: false, gesture: null };

  const wrist = lm[0];
  const middleMcp = lm[9];
  const handSize = Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y);
  if (handSize < thresholds.minHandSize) return { valid: false, gesture: null };

  const tips = [lm[8], lm[12], lm[16], lm[20]];
  let avgTipDist = 0;
  for (const tip of tips) avgTipDist += Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
  avgTipDist /= tips.length;

  const extensionRatio = avgTipDist / handSize;
  const pinchRatio = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / handSize;

  let gesture = null;
  if (extensionRatio < thresholds.fistExtensionRatio) gesture = 'fist';
  else if (pinchRatio < thresholds.pinchRatio) gesture = 'pinch';
  else if (extensionRatio > thresholds.openExtensionRatio) gesture = 'open';

  return {
    valid: true,
    handSize,
    extensionRatio,
    pinchRatio,
    gesture,
    // mirror x so the tree turns in the same direction as the mirrored preview
    x: -(middleMcp.x - 0.5) * 2,
    y: (middleMcp.y - 0.5) * 2,
  };
}
