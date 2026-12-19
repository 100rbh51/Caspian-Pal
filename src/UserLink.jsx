// src/UserLink.jsx
// Drop-in clickable avatar and @username. Use everywhere a user is shown.
//   <UserLink user={profile} onOpenProfile={openProfile} />            avatar + @username
//   <UserLink user={profile} onOpenProfile={openProfile} part="avatar" size={40} />
//   <UserLink user={profile} onOpenProfile={openProfile} part="name" />
export default function UserLink({ user, onOpenProfile, part = 'both', size = 36, className = '' }) {
  if (!user) return null;
  const open = (e) => {
    e.stopPropagation();
    onOpenProfile?.(user.id);
  };
  const initial = (user.username || user.full_name || '?').charAt(0).toUpperCase();

  const avatar = (
    <button
      type="button"
      onClick={open}
      aria-label={`Open @${user.username}`}
      className="shrink-0 rounded-full overflow-hidden bg-gray-200 flex items-center justify-center font-semibold text-gray-600"
      style={{ width: size, height: size }}
    >
      {user.avatar_url ? (
        <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
      ) : (
        initial
      )}
    </button>
  );

  const name = (
    <button type="button" onClick={open} className="font-semibold text-sm hover:underline text-left">
      @{user.username}
    </button>
  );

  if (part === 'avatar') return avatar;
  if (part === 'name') return name;
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {avatar}
      {name}
    </div>
  );
}
