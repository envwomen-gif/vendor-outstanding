-- The PAYMENT MASTER SHEET (MASTER RENT) now pays the two "MANOJ P KHERIA" lines to the
-- "PRSNL KOTAK -MK" account. Change only the lines that still have the old starting values,
-- so a line that the person already changed in the app stays as it is.
UPDATE "payee"
SET "software_name" = 'PRSNL KOTAK -MK',
	"account_name" = 'MANOJKUMAR PREMCHAND KHERIA',
	"bank_key" = NULL,
	"updated_at" = now()
WHERE "kind" = 'personal'
	AND "software_name" = 'MANOJ P KHERIA'
	AND "account_name" = 'MANOJ P KHERIA';
