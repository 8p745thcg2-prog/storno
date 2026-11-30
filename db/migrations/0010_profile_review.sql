-- Migracija 0010: Buhalterių profilių tvirtinimo būsenos (draft -> pending_review -> published / rejected).
ALTER TABLE partners ADD COLUMN profile_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE partners ADD COLUMN review_submitted_at TEXT;
ALTER TABLE partners ADD COLUMN reviewed_at TEXT;
ALTER TABLE partners ADD COLUMN review_note TEXT;

-- Esami aktyvūs profiliai laikomi paskelbtais.
UPDATE partners SET profile_status = 'published' WHERE active = 1;
