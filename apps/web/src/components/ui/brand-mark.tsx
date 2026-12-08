export function BrandMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="1.5"
        y="1.5"
        width="25"
        height="25"
        rx="6"
        fill="var(--hm-surface)"
        stroke="var(--hm-ink)"
        strokeWidth="1.5"
      />
      <path
        d="M8.5 8.5L14 14M19.5 8.5L14 14M14 14V20.5"
        stroke="var(--hm-accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="8.5" cy="8.5" r="2.25" fill="var(--hm-ink)" />
      <circle cx="19.5" cy="8.5" r="2.25" fill="var(--hm-ink)" />
      <circle cx="14" cy="14" r="2.5" fill="var(--hm-accent)" />
      <circle cx="14" cy="20.5" r="2.25" fill="var(--hm-cobalt)" />
    </svg>
  );
}
