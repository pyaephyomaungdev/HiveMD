import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type ColorSchemeOverride = "light" | "dark" | null;

const STORAGE_KEY = "color-scheme";

function getSystemIsDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readStoredScheme(): ColorSchemeOverride {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === "light" || val === "dark") return val;
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function applyMetaColorScheme(override: ColorSchemeOverride): void {
  if (typeof document === "undefined") return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }
  meta.content = override ?? "light dark";
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [override, setOverride] = useState<ColorSchemeOverride>(() =>
    typeof window === "undefined" ? null : readStoredScheme()
  );
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemIsDark());

  useEffect(() => {
    applyMetaColorScheme(override);
  }, [override]);

  useEffect(() => {
    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    const handleMediaChange = (e: MediaQueryListEvent) => {
      setSystemDark(e.matches);
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next =
          e.newValue === "light" || e.newValue === "dark" ? e.newValue : null;
        setOverride(next);
      }
    };

    mq?.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      mq?.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const isDark = override ? override === "dark" : systemDark;
  const label = isDark ? "Switch to light mode" : "Switch to dark mode";

  const handleToggle = () => {
    const target: "light" | "dark" = isDark ? "light" : "dark";
    const matchesSystem =
      (target === "dark" && systemDark) || (target === "light" && !systemDark);

    const nextOverride: ColorSchemeOverride = matchesSystem ? null : target;
    try {
      if (nextOverride) {
        window.localStorage.setItem(STORAGE_KEY, nextOverride);
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors; still apply for current session
    }
    setOverride(nextOverride);
    applyMetaColorScheme(nextOverride);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-hm-border bg-hm-surface text-hm-ink-muted transition-colors hover:border-hm-border-strong hover:bg-hm-subtle hover:text-hm-ink active:translate-y-px cursor-pointer ${className}`}
    >
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
