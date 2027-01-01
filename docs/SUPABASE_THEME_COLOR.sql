-- Admin-chosen store theme colour.
--
-- One hex value on the public settings row. The app derives the whole brand
-- palette from it (src/data/theme.ts) and writes it to :root, so every
-- token-based rule (buttons, headings, chips, tints) follows the choice.
--
-- Until this column exists the app still works: saveSettings falls back to
-- saving the rest and keeps the chosen colour on that device.

alter table public.store_settings
  add column if not exists theme_color text not null default '#7c1d4f';

-- Keep the existing row on the current brand colour explicitly.
update public.store_settings
   set theme_color = coalesce(nullif(theme_color, ''), '#7c1d4f')
 where id = 1;
