// The Messages icon everywhere (bottom bar, Message buttons, chat rows and settings): a rounded
// square speech bubble with its tail at the bottom right, on the same 24px grid and stroke as the
// lucide icons (lucide's message-square, mirrored). `filled` paints it in the current colour (the
// open Messages tab); otherwise it is an outline.
const BUBBLE = 'M2 17a2 2 0 0 0 2 2h13.172a2 2 0 0 1 1.414.586l2.202 2.202A.71.71 0 0 0 22 21.286V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z';

export default function MessagesIcon({ size = 24, strokeWidth = 2, filled = false, className = '', ...rest }) {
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
      {...rest}
    >
      <path d={BUBBLE} fill={filled ? 'currentColor' : 'none'} />
    </svg>
  );
}
