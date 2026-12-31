-- Invite codes become a capital M and six digits, like M482915. Every user who already has a code gets a new one:
-- numbers are drawn at random without repeats, and none of them is a code someone holds now, so each stays unique.
-- Invitations already made point to the person, not the code, and are not affected.
WITH pool AS (
  SELECT 'M' || lpad(n::text, 6, '0') AS code, row_number() OVER (ORDER BY random()) AS k
  FROM generate_series(0, 999999) AS n
  WHERE 'M' || lpad(n::text, 6, '0') NOT IN (SELECT code FROM "InviteCode")
),
holders AS (
  SELECT "userId", row_number() OVER (ORDER BY random()) AS k FROM "InviteCode" WHERE code !~ '^M[0-9]{6}$'
)
UPDATE "InviteCode" AS c
SET code = pool.code
FROM holders JOIN pool USING (k)
WHERE c."userId" = holders."userId";
