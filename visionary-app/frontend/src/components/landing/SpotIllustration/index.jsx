/**
 * Visionary spot illustrations — original scalable vector scenes.
 *
 * Reference basis: Apple HIG Images and Icons — one recognizable metaphor,
 * consistent optical weight and perspective, logical paper/depth layers, safe
 * crops, and decorative or explicitly titled alternatives; nothing copied.
 * Shared tokens keep light, dark, increased-contrast, forced-color, and print
 * treatments related. Essential notation inherits the surrounding product font.
 */

import "./spot-illustration.css";
import scenesPrimary from "./scenes-primary.jsx";
import scenesAcademic from "./scenes-academic.jsx";
import scenesPortraits from "./scenes-portraits.jsx";
import scenesWide from "./scenes-wide.jsx";

/* the one subject map, gathered from the per-group scene modules */
const S = {
  ...scenesPrimary,
  ...scenesAcademic,
  ...scenesPortraits,
  ...scenesWide,
};

export default function SpotIllustration({ subject, className = "", title }) {
  const scene = S[subject] ?? S.compass;
  return (
    <svg viewBox={scene.vb} role={title ? "img" : "presentation"} aria-hidden={title ? undefined : true}
      className={`v-spot-illustration${className ? ` ${className}` : ''}`} focusable="false" preserveAspectRatio="xMidYMid slice">
      {title ? <title>{title}</title> : null}
      {scene.el}
    </svg>
  );
}
