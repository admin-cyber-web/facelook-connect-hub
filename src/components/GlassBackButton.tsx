import type { CSSProperties } from "react";
import { ArrowLeft } from "lucide-react";

interface Props {
  onClick: () => void;
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Modern glassmorphic circular back button.
 * Dark glass keeps the white arrow readable on both light and dark headers.
 */
export default function GlassBackButton({
  onClick,
  label = "Go back",
  className = "",
  style,
}: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      style={style}
      className={`group relative z-50 pointer-events-auto flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full border border-white/25 bg-slate-900/50 text-white shadow-lg shadow-black/20 backdrop-blur-xl transition-all duration-200 hover:border-white/45 hover:bg-slate-900/65 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${className}`}
    >
      <ArrowLeft
        size={19}
        strokeWidth={2.4}
        className="transition-transform duration-200 group-hover:-translate-x-0.5"
      />
    </button>
  );
}
