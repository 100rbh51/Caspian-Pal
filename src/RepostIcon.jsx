// The repost symbol everywhere: a rounded square badge with two curved arrows chasing each other
// inside, on the same 24px grid and stroke as the lucide icons. `active` (you reposted it) fills the
// badge in the current colour and turns the arrows white.
const ARROWS = [
  'M7.05 12a4.95 4.95 0 0 1 4.95-4.95 5.36 5.36 0 0 1 3.71 1.51L16.95 9.8',
  'M16.95 7.05V9.8H14.2',
  'M16.95 12a4.95 4.95 0 0 1-4.95 4.95 5.36 5.36 0 0 1-3.71-1.51L7.05 14.2',
  'M9.8 14.2H7.05v2.75'
];

export default function RepostIcon({ size = 24, strokeWidth = 2, active = false, className = '', ...rest }) {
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
      data-repost-icon={active ? 'active' : 'idle'}
      className={className}
      {...rest}
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill={active ? 'currentColor' : 'none'} />
      <g stroke={active ? '#fff' : 'currentColor'}>
        {ARROWS.map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  );
}
