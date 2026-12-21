-- Fix: the append-only trigger raised SQLSTATE 23001 (restrict_violation).
-- Prisma translates that code into a generic "foreign key constraint violated"
-- error and discards our message, which would mislead anyone debugging and
-- would make the API's error handler answer "in use" for what is really a bug.
--
-- Raising with the default code (P0001, raise_exception) keeps our message
-- visible. The init migration is never edited once applied; this replaces the
-- function in a new migration instead.
CREATE OR REPLACE FUNCTION "prevent_stock_movement_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only: % is not allowed', TG_OP;
END;
$$;
