/**
 * Visionary brand logo — SVG matching the brand spec:
 * Dark "V" formed by two thick strokes meeting at a white circle, followed by
 * "isionary" in a lighter tone. The wordmark shares the V's baseline and cap
 * height, uses semibold tracking so it reads as one lockup, and derives both
 * tones from the surface ink token (legible in light and dark).
 * The wordmark follows the current surface's --font-brand alias.
 */
export default function VisionaryLogo({ className = "", showText = true }) {
  return (
    <svg
      viewBox={showText ? "0 0 134 40" : "0 0 28 40"}
      className={`h-7 w-auto ${className}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Visionary"
    >
      {/* V — final company mark (exact asset path, cropped to visual bounds).
          The mark follows the surface's text token so the brand stays legible
          in the dark workspace theme. */}
      <svg x="0" y="10.6" width="28" height="21" viewBox="1.5 6 60 44">
        <g transform="translate(0,64) scale(0.1,-0.1)" style={{ fill: "var(--v-text, #1d1d1f)" }} stroke="none">
          <path d="M49 551 c-16 -16 -29 -40 -29 -53 0 -14 42 -98 93 -187 l92 -163 6 38 c13 76 99 118 159 77 33 -22 44 -41 50 -83 5 -33 9 -28 98 128 60 105 92 172 92 192 0 34 -28 67 -66 76 -41 10 -72 -22 -149 -154 -38 -66 -72 -123 -75 -126 -4 -3 -41 55 -83 128 -95 164 -128 186 -188 127z" />
        </g>
      </svg>

      {/* "isionary" — shares the V baseline and cap height (30 units ≈ 21-unit
          V stroke block); lighter tone is an ink-token mix, never a fixed grey. */}
      {showText && (
        <text
          x="27.2"
          y="31.2"
          style={{ fontFamily: "var(--font-brand)" }}
          fontSize="30"
          fontWeight="600"
          letterSpacing="-0.6"
          fill="var(--v-text, #1d1d1f)"
          fillOpacity="0.74"
        >
          <tspan fill="none">V</tspan><tspan x="27.2" textLength="102" lengthAdjust="spacingAndGlyphs">isionary</tspan>
        </text>
      )}
    </svg>
  );
}
