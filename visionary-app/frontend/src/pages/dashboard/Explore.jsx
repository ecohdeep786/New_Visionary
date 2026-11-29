import { useWorkspace } from '@/hooks/useWorkspace';
import { legacyLearningCopy } from '@/lib/legacyLearningCopy';
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, RotateCcw, BookmarkPlus } from "lucide-react";
import { roomCopy } from "@/lib/roomCopy";
export default function Explore() {
  const {
    data: workspaceData
  } = useWorkspace();
  const locale = workspaceData?.preferences.interfaceLocale || 'en';
  const copy = legacyLearningCopy(locale);
  const [side, setSide] = useState(3);
  const [rotation, setRotation] = useState(35);
  const size = 60 + side * 12;
  const faces = ["translateZ", "back", "left", "right", "top", "bottom"];
  const transforms = [`translateZ(${size / 2}px)`, `rotateY(180deg) translateZ(${size / 2}px)`, `rotateY(-90deg) translateZ(${size / 2}px)`, `rotateY(90deg) translateZ(${size / 2}px)`, `rotateX(90deg) translateZ(${size / 2}px)`, `rotateX(-90deg) translateZ(${size / 2}px)`];
  return <div className="mx-auto max-w-[1100px] space-y-6 p-5 sm:p-8" lang={locale}><Link to="/dashboard/learn?legacy=1&subject=Geometry" className="inline-flex items-center gap-2 text-sm text-[#6e6e73]"><ArrowLeft className="h-4 w-4" />{copy("Back to previous topics")}</Link><header><p className="text-xs font-medium uppercase tracking-wider text-[#0071e3]">{copy("Previous interactive lab \xB7 Geometry")}</p><h1 className="mt-2 text-2xl font-medium">{copy("Small change. Another dimension.")}</h1><p className="mt-2 text-sm leading-6 text-[#6e6e73]">{copy("If you double a cube\u2019s side, does its volume double too? Move the slider and discover why.")}</p></header>
    <div className="grid overflow-hidden rounded-2xl border border-[#d2d2d7] lg:grid-cols-[1.3fr_1fr]"><div className="flex min-h-[330px] items-center justify-center overflow-hidden bg-[#ffffff] p-10" style={{
        perspective: "800px"
      }} role="img" aria-label={copy('A cube with side {side} units and volume {volume} cubic units, rotated {rotation} degrees.',{side,volume:side**3,rotation})}>
      <div aria-hidden="true" style={{
          width: size,
          height: size,
          transformStyle: "preserve-3d",
          transform: `rotateX(-22deg) rotateY(${rotation}deg)`,
          transition: "transform var(--motion-duration-fast) var(--ease-out-apple)"
        }}>{faces.map((f, i) => <div key={f} style={{
            position: "absolute",
            width: size,
            height: size,
            transform: transforms[i],
            border: "1px solid #0071e3",
            background: i % 2 ? "rgba(109,158,230,.65)" : "rgba(176,204,247,.78)",
            backfaceVisibility: "hidden",
            display: "grid",
            placeItems: "center",
            color: "#0071e3",
            fontSize: 24
          }}>{side}</div>)}</div>
    </div><div className="space-y-6 p-6 sm:p-8"><label className="block text-sm font-medium">{copy("Side length")} <span className="float-right text-[#0071e3]">{copy("{side} units",{side})}</span><input type="range" min="1" max="8" step="1" value={side} onChange={e => setSide(Number(e.target.value))} className="mt-4 w-full accent-[#0071e3]" /></label><label className="block text-sm font-medium">{copy("Rotate the cube")} <span className="float-right text-[#6e6e73]">{rotation}°</span><input type="range" min="0" max="360" value={rotation} onChange={e => setRotation(Number(e.target.value))} className="mt-4 w-full accent-[#0071e3]" /></label><div className="rounded-xl bg-[#ffffff] p-5" aria-live="polite"><p className="text-xs text-[#6e6e73]">{copy("Volume = side \xD7 side \xD7 side")}</p><p className="mt-2 text-xl font-medium">{side} × {side} × {side} = {side ** 3}</p><p className="mt-1 text-xs text-[#6e6e73]">{copy("cubic units")}</p></div><p className="text-sm leading-6 text-[#6e6e73]">{copy("A cube grows in three directions. Doubling the side makes the volume 2 \xD7 2 \xD7 2 = 8 times larger.")}</p><button onClick={() => {
          setSide(3);
          setRotation(35);
        }} className="inline-flex items-center gap-2 text-sm text-[#0071e3]"><RotateCcw className="h-4 w-4" />{copy("Reset view")}</button></div></div>
    <div className="flex flex-wrap items-center gap-3"><button disabled aria-describedby="explore-save-status" className="inline-flex items-center gap-2 rounded-full bg-[#0071e3] px-5 py-2.5 text-sm text-white disabled:opacity-50"><BookmarkPlus className="h-4 w-4" />{copy("Add to my learning")}</button><Link to="/dashboard/ask?subject=Geometry&topic=Understanding%20cube%20volume" className="rounded-full border border-[#d2d2d7] px-5 py-2.5 text-sm text-[#0071e3]">{copy("Ask about this idea")}</Link><Link to="/dashboard/build?subject=Geometry&topic=Understanding%20cube%20volume" className="rounded-full border border-[#d2d2d7] px-5 py-2.5 text-sm text-[#0071e3]">{copy("Build with this idea")}</Link></div><p id="explore-save-status" className="v-muted">{roomCopy(locale).unavailable}</p>
  </div>;
}
