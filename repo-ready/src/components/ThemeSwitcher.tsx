import { CloudSun, Leaf, Moon, Sun, type LucideIcon } from "lucide-react";
import { setWorkspaceTheme, useWorkspaceTheme, type WorkspaceTheme } from "../lib/workspace-theme";

const OPTIONS: Array<{ value: WorkspaceTheme; label: string; Icon: LucideIcon }> = [
  { value: "midnight", label: "Dark navy", Icon: Moon },
  { value: "dusk", label: "Blue-grey", Icon: CloudSun },
  { value: "day", label: "Light", Icon: Sun },
  { value: "original", label: "Original green", Icon: Leaf },
];

/** Compact look picker: moon, cloud, sun and the original green palette. */
export function ThemeSwitcher({ className = "" }: { className?: string }) {
  const theme = useWorkspaceTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Workspace look"
      className={`flex shrink-0 items-center gap-0.5 rounded-full border border-ws-line-strong bg-ws-surface p-1 ${className}`}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const selected = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            onClick={() => setWorkspaceTheme(value)}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-gold ${
              selected
                ? "bg-ws-gold text-ws-gold-ink"
                : "text-ws-muted hover:bg-ws-raised hover:text-ws-text"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
