-- Add every karigar of the KARIGAR tab of Bene Master to the Karigar list.
-- New lines start with no amount and are not ticked. A name that is in the list stays as it is.
INSERT INTO "payee" ("kind", "position", "software_name", "account_name", "reference", "amount_paise", "enabled")
SELECT 'karigar',
	(SELECT COALESCE(MAX("position"), -1) FROM "payee" WHERE "kind" = 'karigar') + 1 + v.ord,
	v.software_name, v.account_name, '', 0, false
FROM (VALUES
	(0, 'AJAY', 'SUMIT KUMAR KANNAUJIYA'),
	(1, 'ALLAUDDIN', 'ALAUDIN AND SHUSHAVUN'),
	(2, 'AMANULLAH', 'AMANAULLAH ANSARI'),
	(3, 'ANIL K M KARIGAR', 'ANIL KUMAR MAURYA'),
	(4, 'BABLU', 'MANOJ KANOJIYA'),
	(5, 'HAIDER', 'HAIDAR RAIN'),
	(6, 'JILANI', 'JILANI ANSARI'),
	(7, 'JITENDAR', 'JITENDAR KUMAR'),
	(8, 'KAMLAUDDIN', 'KAMALUDDIN'),
	(9, 'KAMLESH', 'KAMLESH'),
	(10, 'KANHIYALAL', 'KANHAIYALAL MADHARI DEVI'),
	(11, 'MUNNA', 'MUNNA RAM KANOUJIA'),
	(12, 'NASEEM', 'MOHD NASEEM'),
	(13, 'RAMCHANDRA', 'RAMCHANDAR'),
	(14, 'RAMCHARN', 'RAM CHARAN & BINDA'),
	(15, 'REHMAN', 'SHAIKH ABDUL REHMAN'),
	(16, 'SACHIN', 'SACHINKUMAR INDRAJEET PRAJAPATI'),
	(17, 'SANTU', 'SANTU VIJAY KUMAR'),
	(18, 'SHARIF', 'MD SHARIF HUSAIN'),
	(19, 'SURESH', 'SHRI SURESH RAJVANSHI'),
	(20, 'TANJEEM', 'MOHAMMAD TANJEEM'),
	(21, 'VIJAY PRESS', 'VIJAY KANNOJIYA'),
	(22, 'VIKAS', 'PRABHU VIKAS BABLA'),
	(23, 'ARIF', 'MOHMMED ARIF MANSURI'),
	(24, 'ARMAN', 'AFRIN RANO'),
	(25, 'SHUBHAM', 'SHUBHAM'),
	(26, 'MO ASIF', 'MOHAMMAD ASIF')
) AS v(ord, software_name, account_name)
WHERE NOT EXISTS (SELECT 1 FROM "payee" p WHERE p."kind" = 'karigar' AND p."software_name" = v.software_name);
--> statement-breakpoint
-- All karigars start not ticked and with no invoice no. The person ticks the ones to pay.
UPDATE "payee" SET "enabled" = false, "reference" = '' WHERE "kind" = 'karigar';
