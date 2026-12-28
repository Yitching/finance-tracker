-- Categories you made yourself, on top of the built-in ones, e.g.
-- [{"name": "Christmas gifts", "emoji": "🎁", "colour": "rose"}]. Expenses and pots refer to
-- them by name, like the built-in ones.
alter table public.user_settings
  add column custom_categories jsonb not null default '[]'::jsonb;
