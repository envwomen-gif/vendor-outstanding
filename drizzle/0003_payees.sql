CREATE TABLE "payee" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"position" integer NOT NULL,
	"software_name" text NOT NULL,
	"account_name" text DEFAULT '' NOT NULL,
	"bank_key" text,
	"reference" text DEFAULT '' NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "payee_kind_position_idx" ON "payee" USING btree ("kind","position");
--> statement-breakpoint
-- Starting lists. The person can change them in the app.
INSERT INTO "payee" ("kind", "position", "software_name", "account_name", "reference", "amount_paise") VALUES
	('personal', 0, 'MANOJ P KHERIA', 'MANOJ P KHERIA', 'RENT NOV 26', 44280000),
	('personal', 1, 'SHREE BALAJI INVESTMENTS', 'SHREE BALAJI INVESTMENTS', 'RENT NOV 26', 7452000),
	('personal', 2, 'SUDHIR GUPTA HUF', 'SUDHIR GUPTA HUF', 'RENT OCT 26', 8280000),
	('personal', 3, 'MANOJ P KHERIA', 'MANOJ P KHERIA', 'REMN OCT-26', 45000000),
	('personal', 4, 'POOJA M KHERIA', 'POOJA M KHERIA', 'REMN OCT-26', 45000000),
	('personal', 5, 'PREMCHAND HANUMANDAS KHERIA', 'PREMCHAND HANUMANDAS KHERIA', 'cnslt OCT 26', 6750000),
	('personal', 6, 'SANNI SINGH', 'SANNI SINGH', 'NOV 26', 1000000),
	('personal', 7, 'UPENDRA SINGH AMARNATH SINGH (JOINT)', 'UPENDRA SINGH AMARNATH SINGH', 'NOV 26', 4900000),
	('personal', 8, 'UPENDRA SINGH AMARNATH SINGH (JOINT)', 'UPENDRA SINGH AMARNATH SINGH', 'NOV 26 VIKAS', 2156000);
--> statement-breakpoint
INSERT INTO "payee" ("kind", "position", "software_name", "account_name", "reference", "amount_paise") VALUES
	('karigar', 0, 'ALLAUDDIN', 'ALAUDIN AND SHUSHAVUN', 'ADVANCE', 506200),
	('karigar', 1, 'AMANULLAH', 'AMANAULLAH ANSARI', 'ADVANCE', 506200),
	('karigar', 2, 'RAMCHARN', 'RAM CHARAN & BINDA', 'ADVANCE', 245900),
	('karigar', 3, 'REHMAN', 'SHAIKH ABDUL REHMAN', 'ADVANCE', 867800),
	('karigar', 4, 'TANJEEM', 'MOHAMMAD TANJEEM', 'ADVANCE', 366100),
	('karigar', 5, 'VIJAY PRESS', 'VIJAY KANNOJIYA', 'ADVANCE', 433900),
	('karigar', 6, 'ARIF', 'MOHMMED ARIF MANSURI', 'ADVANCE', 351100);
