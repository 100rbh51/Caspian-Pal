// The tab bar's own icons, drawn on the same 24px grid as lucide with a 1.75px stroke. The open tab
// shows the filled (or, for Search, bolder) version in the accent colour; the others are outlines.
// Chats uses MessagesIcon (and Reels, inside Feed, uses ReelsIcon), which have the same `filled` prop.

const svgProps = (size, strokeWidth, className, rest) => ({
  xmlns: 'http://www.w3.org/2000/svg',
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
  focusable: 'false',
  className,
  ...rest
});

// A house with its door cut out, so the filled version still reads as a home.
const HOUSE = 'M4 10.4 12 4l8 6.4V19a2 2 0 0 1-2 2h-3.5v-5.25h-5V21H6a2 2 0 0 1-2-2z';

export function HomeIcon({ size = 24, strokeWidth = 1.75, filled = false, className = '', ...rest }) {
  return (
    <svg {...svgProps(size, strokeWidth, className, rest)} data-nav-icon={filled ? 'filled' : 'outline'}>
      <path d={HOUSE} fill={filled ? 'currentColor' : 'none'} />
    </svg>
  );
}

export function SearchIcon({ size = 24, strokeWidth = 1.75, filled = false, className = '', ...rest }) {
  return (
    <svg {...svgProps(size, filled ? 2.6 : strokeWidth, className, rest)} data-nav-icon={filled ? 'filled' : 'outline'}>
      <circle cx="10.75" cy="10.75" r="6.75" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  );
}

// A compass: the filled version is a solid disc with the needle cut out of it.
const DISC = 'M12 2.1a9.9 9.9 0 1 0 0 19.8 9.9 9.9 0 1 0 0-19.8z';
const NEEDLE = 'M15.9 8.1 13.6 13.6 8.1 15.9 10.4 10.4z';

export function ExploreIcon({ size = 24, strokeWidth = 1.75, filled = false, className = '', ...rest }) {
  return (
    <svg {...svgProps(size, strokeWidth, className, rest)} data-nav-icon={filled ? 'filled' : 'outline'}>
      {filled
        ? <path d={`${DISC}${NEEDLE}`} fill="currentColor" fillRule="evenodd" stroke="none" />
        : <><circle cx="12" cy="12" r="9" /><path d={NEEDLE} /></>}
    </svg>
  );
}

// A head and shoulders. The filled version is solid; the outline keeps the shoulders open.
export function ProfileIcon({ size = 24, strokeWidth = 1.75, filled = false, className = '', ...rest }) {
  return (
    <svg {...svgProps(size, strokeWidth, className, rest)} data-nav-icon={filled ? 'filled' : 'outline'}>
      <circle cx="12" cy="8" r="4" fill={filled ? 'currentColor' : 'none'} />
      <path d={filled ? 'M4.5 20.5a7.5 6.5 0 0 1 15 0z' : 'M4.5 20.5a7.5 6.5 0 0 1 15 0'} fill={filled ? 'currentColor' : 'none'} />
    </svg>
  );
}
