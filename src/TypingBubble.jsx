// Someone is typing: three dots rising in turn, in an incoming bubble at the end of the chat.
export default function TypingBubble({ label }) {
  return (
    <div data-typing-bubble="" role="status" aria-label={label} className="cp-fade-in flex justify-start">
      <span className="flex items-center gap-1 rounded-[20px] rounded-bl-md bg-zinc-800 px-3.5 py-3 text-zinc-300">
        <i className="cp-typing-dot" />
        <i className="cp-typing-dot" />
        <i className="cp-typing-dot" />
      </span>
    </div>
  );
}
