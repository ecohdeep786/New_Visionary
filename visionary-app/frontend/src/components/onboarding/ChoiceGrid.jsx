import { Check } from "lucide-react";

export default function ChoiceGrid({ options, value, onChange, columns = 2, dense = false, list = false }) {
  const gridClass =
    columns === 1
      ? "grid-cols-1"
      : columns === 3
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
      : columns >= 4
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
      : "grid-cols-1 sm:grid-cols-2";

  const padding = dense ? "p-3" : "p-5";
  const gapClass = dense ? "gap-2" : "gap-3";
  const innerGap = dense ? "gap-2" : "gap-4";

  return (
    <div className={list ? "setup-choices" : `grid ${gridClass} ${gapClass} w-full`}>
      {options.map((opt) => {
        const selected = value === opt.id;
        const Icon = opt.icon;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(opt.id)}
            className={list ? "setup-choice" : `relative flex min-w-0 items-start ${innerGap} ${padding} rounded-2xl border-2 transition-colors text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066cc] ${
              selected
                ? "border-[#1d1d1f] bg-[#f5f5f7]"
                : "border-[#d2d2d7] hover:border-[#86868b]"
            }`}
          >
            {Icon && (
              <Icon
                aria-hidden="true" className="w-5 h-5 shrink-0"
                style={{ color: selected ? "#1d1d1f" : "#6e6e73" }}
              />
            )}
            <div className="flex-1 min-w-0">
              <p className={list ? "font-medium" : `break-words font-medium leading-6 text-[#1d1d1f] ${dense ? "text-xs" : "text-sm"}`}>{opt.label}</p>
              {opt.desc && <p className="mt-1 text-xs leading-5 text-[#6e6e73]">{opt.desc}</p>}
            </div>
            {selected && (
              <div aria-hidden="true" className={list ? "setup-check" : "w-5 h-5 rounded-full bg-[#1d1d1f] flex items-center justify-center shrink-0"}>
                <Check className={list ? "w-5 h-5" : "w-3 h-3 text-white"} />
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
