-- Months that were marked final right after they ended may miss their last games (Chess.com's
-- API serves cached copies). Fetch those once more: final only if fetched 3+ days after the end.
UPDATE "chesscom_archives"
SET "complete" = false
WHERE "complete"
  AND "url" ~ '/[0-9]{4}/[0-9]{2}$'
  AND "fetched_at" < to_date(right("url", 7), 'YYYY/MM') + interval '1 month' + interval '3 days';
