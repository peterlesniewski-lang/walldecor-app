-- NULL keeps existing accounts on the employee's HR cost center.
ALTER TABLE "User" ADD COLUMN "salonAccess" TEXT CHECK ("salonAccess" IN ('PUL','JAG','BOTH'));
