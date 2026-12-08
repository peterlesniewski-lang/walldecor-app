-- Launch in both existing salons. Subsequent restarts respect the administrator's switch.
INSERT OR IGNORE INTO "DisplaySalon" ("centerId","enabled") VALUES ('PUL',1),('JAG',1);
