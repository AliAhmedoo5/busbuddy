interface LedEtaBadgeProps {
  text: string;
  isUrgent?: boolean;
  label?: string;
}

export function LedEtaBadge({ text, isUrgent = false, label }: LedEtaBadgeProps) {
  return (
    <div
      className="hardware-led font-mono-tabular inline-flex shrink-0 flex-col items-center justify-center rounded-md px-2.5 py-1 text-center"
      style={{
        colorScheme: 'only dark',
        minInlineSize: '4.75rem',
        borderColor: isUrgent ? '#F59E0B' : '#272214',
      }}
      data-testid="led-eta-badge"
      aria-label={label ?? `Estimated arrival ${text}`}
    >
      <span
        className="text-sm font-bold leading-tight tracking-wider sm:text-base"
        style={{ color: '#FBBF24' }}
      >
        {text}
      </span>
    </div>
  );
}
