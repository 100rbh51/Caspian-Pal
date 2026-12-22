// The Messages tab icon: a round speech bubble with three dots inside, drawn on the same 24px grid
// and stroke as the other tab icons (lucide). Open tab: the bubble is filled in the tab colour and the
// dots turn white. Other tabs: an outline with dots in the muted tab colour.
const DOTS = [8, 12, 16];

export default function MessagesNavIcon({ size = 24, strokeWidth = 2, filled = false, className = '' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-messages-icon={filled ? 'filled' : 'outline'}
      className={className}
    >
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" fill={filled ? 'currentColor' : 'none'} />
      <g fill={filled ? '#fff' : 'currentColor'} stroke="none">
        {DOTS.map((x) => <circle key={x} cx={x} cy="12" r={filled ? 1.35 : 1.2} />)}
      </g>
    </svg>
  );
}
