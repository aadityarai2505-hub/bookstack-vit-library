ALTER TABLE loans ADD COLUMN returned_by TEXT REFERENCES members(id);
