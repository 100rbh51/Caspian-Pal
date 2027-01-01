-- Messages from the website's contact form. Visitors are signed out, so they reach the table only
-- through one function that checks and rate limits them. Nobody reads the table through the API:
-- the team reads it in the database dashboard.

create table if not exists public.website_messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  topic text not null,
  message text not null,
  handled boolean not null default false
);
alter table public.website_messages enable row level security;
revoke all on public.website_messages from anon, authenticated;
create index if not exists website_messages_recent on public.website_messages (created_at desc);

create or replace function public.caspian_website_message(p_name text, p_email text, p_topic text, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_message text := btrim(coalesce(p_message, ''));
begin
  if char_length(v_name) not between 1 and 80
     or char_length(v_email) > 160 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or p_topic is null or p_topic not in ('Trip & Booking Help', 'ID Verification', 'Safety Concern', 'Feedback')
     or char_length(v_message) not between 1 and 1500 then
    raise exception 'Check your name, email, topic and message.' using errcode = '22023';
  end if;
  -- One sender: 3 an hour. Everyone together: 60 an hour, so a script cannot fill the table.
  if (select count(*) from public.website_messages m where m.email = v_email and m.created_at > now() - interval '1 hour') >= 3
     or (select count(*) from public.website_messages m where m.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Too many messages just now. Please email us instead.' using errcode = '22023';
  end if;
  insert into public.website_messages (name, email, topic, message) values (v_name, v_email, p_topic, v_message);
end;
$$;

revoke all on function public.caspian_website_message(text, text, text, text) from public;
grant execute on function public.caspian_website_message(text, text, text, text) to anon, authenticated;
